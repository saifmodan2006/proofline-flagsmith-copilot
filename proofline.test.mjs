import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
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
