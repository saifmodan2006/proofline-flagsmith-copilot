import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {apply, demoAdapter, inspect, planFromBrief} from './proofline.mjs';

const brief = {version:1,question:'Will a clearer value proposition increase completed demo bookings?',event:'demo_booking_completed',stack:'React'};
const scope = {origin:'https://fixture.invalid',project:17,key:'fixture-test-key'};
const plan = planFromBrief(brief);
function run(...args) {return spawnSync(process.execPath,['proofline.mjs',...args],{encoding:'utf8',timeout:10000});}
function wrap(scenario) {
  const calls=[], records=[];
  const mock=demoAdapter(scope,scenario);
  const adapter=(args,body)=>{calls.push({args,body}); return mock(args,body);};
  return {calls, records, adapter, record:record=>records.push(record)};
}
const writes = calls=>calls.filter(({args})=>args.includes('POST') || args[0]==='feature' && ['create','variant'].includes(args[1]));

test('exact event survives browser-format brief and disambiguates the generated flag', ()=>{
  const a=planFromBrief({...brief,event:'DemoBooking.Completed'});
  const b=planFromBrief({...brief,event:'demobooking_completed'});
  assert.equal(a.event,'DemoBooking.Completed');
  assert.notEqual(a.flag,b.flag);
  assert.equal(a.draft.rolloutPercentage,0);
  assert.equal(a.draft.rolloutEnabled,false);
});

test('rejects additional keys and events that cannot round-trip', ()=>{
  for (const input of [{...brief,extra:true},{...brief,event:'e vent'},{...brief,event:' Demo'},{...brief,stack:'unknown'},
    {...brief,question:'line\nbreak'},{...brief,question:' '},{...brief,version:2}]) {
    assert.throws(()=>planFromBrief(input),/Invalid plan/);
  }
});

test('preview is deterministic and sends no writes', ()=>{
  const st=wrap();
  const first=inspect(scope,plan,st.adapter);
  const second=inspect(scope,plan,st.adapter);
  assert.equal(first.approvalId,second.approvalId);
  assert.equal(writes(st.calls).length,0);
  assert.match(run('--demo','--preview').stdout,/Read-only preview. Zero writes attempted/);
});

for (const [mode,error] of [
  ['missing-warehouse',/No warehouse in connected state/],
  ['duplicate',/already exists/],
  ['production',/non-production environment/],
]) {
  test(mode+' fails closed before writes', ()=>{
    const st=wrap(mode);
    assert.throws(()=>inspect(scope,plan,st.adapter),error);
    assert.equal(writes(st.calls).length,0);
  });
}

test('wrong approval or different preflight target sends no writes', ()=>{
  const st=wrap();
  const reviewed=inspect(scope,plan,st.adapter);
  const options={scope,plan,reviewed,run:st.adapter,record:st.record};
  assert.throws(()=>apply({...options,approval:'CREATE bad'}),/Approval did not match/);
  const altered=(args,body)=> {
    const data=st.adapter(args,body);
    return args[1]?.includes('warehouse-connections')?[{id:202,status:'connected'}]:data;
  };
  assert.throws(()=>apply({...options,run:altered,approval:'CREATE '+reviewed.approvalId}),/preflight changed/);
  assert.equal(writes(st.calls).length,0);
});

test('matching approval creates only four bounded resources and verifies read-back', ()=>{
  const st=wrap();
  const reviewed=inspect(scope,plan,st.adapter);
  const receipt=apply({scope,plan,reviewed,run:st.adapter,record:st.record,approval:'CREATE '+reviewed.approvalId});
  const sent=writes(st.calls);
  assert.equal(sent.length,4);
  assert.ok(sent[0].args.includes('--enabled=false'));
  assert.equal(sent[1].args.at(-1),'0');
  assert.equal(sent[2].body.definition.event,brief.event);
  assert.deepEqual(sent[3].body.experiment_rollout,{
    enabled:false,rollout_percentage:0,feature_state_value:{type:'string',value:'control'},
    multivariate_feature_state_values:[{multivariate_feature_option:301,percentage_allocation:50}]
  });
  assert.equal(st.calls.some(x=>x.args.join(' ').match(/\/(start|rollout|events)\//)),false);
  assert.equal(receipt.status,'created');
  assert.equal(receipt.startedAt,null);
  assert.equal(receipt.rolloutEnabled,false);
  assert.equal(receipt.rolloutPercentage,0);
  assert.equal(st.records.filter(x=>x.state==='verified').length,3);
  assert.throws(()=>inspect(scope,plan,st.adapter),/already exists/);
});

test('metric rejection journals partial progress and sends no experiment request', ()=>{
  const st=wrap('metric-failure');
  const reviewed=inspect(scope,plan,st.adapter);
  assert.throws(()=>apply({scope,plan,reviewed,run:st.adapter,record:st.record,approval:'CREATE '+reviewed.approvalId}),/metric rejection/);
  assert.equal(writes(st.calls).length,3);
  assert.equal(st.records.filter(x=>x.state==='accepted').length,2);
  assert.equal(st.records.at(-1).operation,'create_occurrence_metric');
  assert.equal(st.records.at(-1).state,'attempted');
});

test('unexpected enabled draft is not reported as verified and is not modified', ()=>{
  const st=wrap('unsafe-readback');
  const reviewed=inspect(scope,plan,st.adapter);
  assert.throws(()=>apply({scope,plan,reviewed,run:st.adapter,record:st.record,approval:'CREATE '+reviewed.approvalId}),/did not prove/);
  assert.equal(writes(st.calls).length,4);
  assert.equal(st.records.some(x=>x.operation==='experiment_readback'),false);
});

test('entry point saves minimal simulation receipt and will not overwrite it', ()=>{
  const tmp=mkdtempSync(join(tmpdir(),'proofline-test-'));
  try {
    const path=join(tmp,'audit.jsonl');
    const preview=run('--demo','--preview');
    const phrase=preview.stdout.match(/Approval phrase: (CREATE [a-f0-9]{12})/)[1];
    const apply=run('--demo','--approval',phrase,'--receipt',path);
    assert.equal(apply.status,0,apply.stderr);
    assert.match(apply.stdout,/VERIFIED SIMULATED DRAFT #501/);
    const data=readFileSync(path,'utf8');
    const entries=data.trim().split('\n').map(JSON.parse);
    assert.equal(entries.length,11);
    assert.equal(entries.at(-1).rolloutPercentage,0);
    assert.equal(entries.at(-1).mode,'SIMULATED');
    assert.doesNotMatch(data,/fixture-test-key|demo_booking_completed/);
    const overwrite=run('--demo','--approval',phrase,'--receipt',path);
    assert.notEqual(overwrite.status,0);
    assert.match(overwrite.stderr,/Could not create a new receipt file/);
    assert.equal(readFileSync(path,'utf8'),data);
  } finally {rmSync(tmp,{recursive:true,force:true});}
});

test('entry point imports genuine version 1 handoff text, refuses scripted live approval', ()=>{
  const tmp=mkdtempSync(join(tmpdir(),'proofline-brief-'));
  try {
    const path=join(tmp,'brief.json');
    writeFileSync(path,JSON.stringify({...brief,event:'Demo.Booked'}));
    const preview=run('--demo','--preview','--plan',path);
    assert.equal(preview.status,0,preview.stderr);
    assert.match(preview.stdout,/Exact event: Demo\.Booked/);
    const live=run('--plan',path,'--approval','CREATE bad');
    assert.notEqual(live.status,0);
    assert.match(live.stderr,/only with --demo/);
  } finally {rmSync(tmp,{recursive:true,force:true});}
});

test('receipt reviewer verifies a real fixture journal without CLI, binding, credentials or writes', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'proofline-review-'));
  try {
    const path = join(tmp, 'complete.jsonl');
    const written = run('--demo', '--approval', 'CREATE b894a89b973c', '--receipt', path);
    assert.equal(written.status, 0, written.stderr);
    const original = readFileSync(path);
    const entry = new URL('./proofline.mjs', import.meta.url);
    const review = spawnSync(process.execPath, [fileURLToPath(entry), '--review-receipt', path], {
      encoding: 'utf8', timeout: 10000, cwd: tmp, env: {PATH: ''},
    });
    assert.equal(review.status, 0, review.stderr);
    assert.match(review.stdout, /VERIFIED ZERO-TRAFFIC SIMULATED RECEIPT/);
    assert.match(review.stdout, /4 attempted · 4 accepted · 0 unconfirmed · 3\/3 read-backs/);
    assert.match(review.stdout, /experiment #501/);
    assert.match(review.stdout, /rollout disabled · 0% enrolled/);
    assert.match(review.stdout, /Not signed or a fresh check/);
    assert.doesNotMatch(review.stdout, /fixture-test-key|demo_booking_completed|fixture\.invalid/);
    assert.deepEqual(readFileSync(path), original);
    const mixed = run('--review-receipt', path, '--demo', '--preview');
    assert.equal(mixed.status, 1);
    assert.match(mixed.stderr, /Use --review-receipt alone/);
    assert.doesNotMatch(mixed.stdout, /PREFLIGHT/);
  } finally { rmSync(tmp, {recursive:true, force:true}); }
});

test('receipt reviewer distinguishes a stopped write, failed read-back and interrupted receipt', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'proofline-review-'));
  try {
    const rejected = join(tmp, 'metric-failure.jsonl');
    const unsafe = join(tmp, 'unsafe-readback.jsonl');
    for (const [scenario, path] of [['metric-failure', rejected], ['unsafe-readback', unsafe]]) {
      const applied = run('--demo', '--scenario', scenario, '--approval', 'CREATE b894a89b973c', '--receipt', path);
      assert.equal(applied.status, 1);
    }
    for (const [path, summary] of [[rejected, /3 attempted · 2 accepted · 1 unconfirmed · 1\/3/],
      [unsafe, /4 attempted · 4 accepted · 0 unconfirmed · 2\/3/]]) {
      const review = run('--review-receipt', path);
      assert.equal(review.status, 2, review.stderr);
      assert.match(review.stdout, /INCOMPLETE PROOFLINE RECEIPT/);
      assert.match(review.stdout, summary);
      assert.match(review.stdout, /Writer recorded a stop/);
      assert.match(review.stdout, /Zero traffic is not verified/);
    }
    const interrupted = join(tmp, 'interrupted.jsonl');
    writeFileSync(interrupted, readFileSync(rejected, 'utf8').trimEnd().split('\n').slice(0,-1).join('\n') + '\n');
    const review = run('--review-receipt', interrupted);
    assert.equal(review.status, 2);
    assert.match(review.stdout, /Journal ended without final verification/);
    assert.match(review.stdout, /An unconfirmed write may have reached Flagsmith/);
    const empty = join(tmp, 'empty.jsonl');
    writeFileSync(empty, '');
    const reviewEmpty = run('--review-receipt', empty);
    assert.equal(reviewEmpty.status, 2);
    assert.match(reviewEmpty.stdout, /0 attempted · 0 accepted · 0 unconfirmed · 0\/3/);
  } finally { rmSync(tmp, {recursive:true, force:true}); }
});

test('receipt reviewer fails closed on mutated, mixed, injected and unreadable receipts', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'proofline-review-'));
  try {
    const complete = join(tmp, 'complete.jsonl');
    assert.equal(run('--demo', '--approval', 'CREATE b894a89b973c', '--receipt', complete).status, 0);
    const records = readFileSync(complete, 'utf8').trimEnd().split('\n');
    const changed = (i, update) => records.map((row, position) =>
      position === i ? JSON.stringify({...JSON.parse(row), ...update}) : row).join('\n') + '\n';
    const badFiles = [
      [changed(10, {rolloutEnabled:true}), /does not attest/],
      [changed(10, {rolloutPercentage:100}), /does not attest/],
      [changed(10, {flag:999}), /IDs do not match/],
      [changed(5, {mode:'LIVE'}), /mixed plan IDs or modes/],
      [changed(5, {planId:'000000000000'}), /mixed plan IDs or modes/],
      [changed(3, {at:'2027-02-30T12:00:00.000Z'}), /invalid receipt metadata/],
      [changed(1, {privateToken:'should-never-be-echoed'}), /unexpected fields/],
      [changed(1, {state:'stopped',attempted:2,accepted:1,unconfirmed:0}), /stop counts/],
      [records.join('\n').replace('"rolloutEnabled":false', '"rolloutEnabled":true,"rolloutEnabled":false'), /unexpected fields/],
      [records.join('\n').replace('"control":50', '"control":0,"control":50'), /unexpected fields/],
      [[records[1], ...records.slice(1)].join('\n'), /out-of-order operation/],
      [[...records, records[1]].join('\n'), /after the receipt ended/],
      [[...records.slice(0,-1), '{"invalid":'].join('\n'), /invalid JSON/],
      [Buffer.from([0xff]), /readable UTF-8 regular file/],
      ['x'.repeat(8193), /readable UTF-8 regular file/],
    ];
    const path = join(tmp, 'bad.jsonl');
    for (const [data, reason] of badFiles) {
      writeFileSync(path, data);
      const review = run('--review-receipt', path);
      assert.equal(review.status, 1, reason.source);
      assert.match(review.stdout, /MALFORMED PROOFLINE RECEIPT/);
      assert.match(review.stdout, reason);
      assert.doesNotMatch(review.stdout + review.stderr, /should-never-be-echoed|VERIFIED ZERO-TRAFFIC/);
    }
    for (const notFile of [tmp, join(tmp, 'missing.jsonl')]) {
      const review = run('--review-receipt', notFile);
      assert.equal(review.status, 1);
      assert.match(review.stdout, /readable UTF-8 regular file/);
    }
  } finally { rmSync(tmp, {recursive:true, force:true}); }
});
