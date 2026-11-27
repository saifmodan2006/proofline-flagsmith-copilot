#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, closeSync, openSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { formatReceiptReview, reviewReceiptFile } from './proofline-review.mjs';

const DEMO_BRIEF = Object.freeze({
  version: 1,
  question: 'Will a clearer value proposition increase completed demo bookings?',
  event: 'demo_booking_completed',
  stack: 'React',
});
const EVENT = /^[A-Za-z][A-Za-z0-9_.-]{0,79}$/;
const ENV_KEY = /^(?!ser\.)[A-Za-z0-9][A-Za-z0-9_-]{5,119}$/i;
const STAGES = /(?:^|[^a-z])(?:dev(?:elopment)?|test(?:ing)?|staging|sandbox|demo|qa|preview)(?:$|[^a-z])/i;
const PROD = /(?:prod|live)/i;
const STACKS = new Set(['React','JavaScript','Node.js','Python','Java','Go','Flutter']);
const hash = value => createHash('sha256').update(value).digest('hex');
const id = (value, label) => {
  if (!Number.isSafeInteger(value?.id) || value.id <= 0) throw new Error(label + ' did not return a valid ID.');
  return value.id;
};
const clean = value => typeof value === 'string' && !/[\p{Cc}\p{Cf}]/u.test(value);
const exactKeys = (value, keys) => !!value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).sort().join(',') === keys.slice().sort().join(',');

export function planFromBrief(brief) {
  if (!exactKeys(brief, ['version','question','event','stack']) || brief.version !== 1 ||
      !clean(brief.question) || !brief.question.trim() || brief.question.length > 180 ||
      typeof brief.event !== 'string' || !EVENT.test(brief.event) || !STACKS.has(brief.stack)) {
    throw new Error('Invalid plan. Export a version 1 Proofline brief with a question (1–180 characters), exact case-sensitive event, and supported stack.');
  }
  const stem = brief.event.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/_+$/, '').slice(0, 36);
  return {
    question: brief.question.trim(), event: brief.event, stack: brief.stack,
    flag: 'proofline_' + stem + '_' + hash(brief.event).slice(0, 8),
    metric: 'Proofline: ' + brief.event + ' occurrence',
    experiment: 'Proofline: ' + brief.event,
    allocation: { control: 50, outcome_led: 50 },
    draft: { featureEnabled: false, defaultTreatmentWeight: 0, rolloutEnabled: false, rolloutPercentage: 0 },
  };
}

function binding() {
  const file = resolve('flagsmith.json');
  let config;
  try { config = JSON.parse(readFileSync(file, 'utf8')); }
  catch { throw new Error('Run flagsmith init from the target repository and bind its test project and environment.'); }
  const project = Number(config?.project);
  const key = config?.environment;
  if (!/^\d+$/.test(String(config?.project)) || !Number.isSafeInteger(project) || project < 1 ||
      typeof key !== 'string' || !ENV_KEY.test(key)) {
    throw new Error('Bind a numeric project ID and a client-side environment key in flagsmith.json. Never put a server key here.');
  }
  let api;
  try { api = new URL(config?.apiUrl || 'https://api.flagsmith.com'); }
  catch { throw new Error('The binding contains an invalid Flagsmith API origin.'); }
  if ((api.protocol !== 'https:' && !(api.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(api.hostname))) ||
      api.username || api.password || api.pathname !== '/' || api.search || api.hash) {
    throw new Error('Use a HTTPS Flagsmith API origin, or HTTP only for loopback development; no credentials, path or query.');
  }
  return { file, project, key, origin: api.origin };
}

function cliAdapter(scope) {
  return (args, body) => {
    const [operation] = args;
    const options = operation === '--version' ? [] : ['--no-input','--config-path',scope.file,'--api-url',scope.origin,
      '--project',String(scope.project),'--environment',scope.key];
    const result = spawnSync('flagsmith', [...args,...options], { input: body && JSON.stringify(body), encoding: 'utf8',
      shell: false, windowsHide: true, timeout: 45_000, maxBuffer: 2 * 1024 * 1024 });
    if (result.error || result.status !== 0) {
      // Never include stderr/stdout or argv from a tool that owns credentials.
      const kind = result.error?.code === 'ENOENT' ? 'CLI not installed' :
        result.error?.code === 'ETIMEDOUT' ? 'timed out' : 'request failed';
      throw new Error('Flagsmith ' + operation + ': ' + kind + '. Inspect this operation in the intended Flagsmith dashboard before retrying.');
    }
    if (operation === '--version') return result.stdout.trim();
    if (operation === 'auth' || (operation === 'feature' && args[1] === 'variant')) return null;
    try { return JSON.parse(result.stdout); }
    catch { throw new Error('Flagsmith ' + operation + ' returned unrecognized JSON. No further write was sent.'); }
  };
}

export function demoAdapter(scope, scenario) {
  let feature, metric, experiment;
  const api = 'api/v1/environments/' + scope.key + '/';
  return (args, body) => {
    const key = args.slice(0, 2).join(' ');
    if (key === '--version') return 'flagsmith version 2.0.0';
    if (key === 'auth status') return null;
    if (key === 'api ' + api) return { project: scope.project, api_key: scope.key, name: scenario === 'production' ? 'Production' : 'Demo Sandbox' };
    if (key === 'api ' + api + 'warehouse-connections/') return scenario === 'missing-warehouse' ? [] : [{id: 101, warehouse_type: 'flagsmith', status: 'connected'}];
    if (key === 'feature list') return scenario === 'duplicate' ? [{name: 'proofline_demo_booking_completed_' + hash(DEMO_BRIEF.event).slice(0,8)}] : feature ? [feature] : [];
    if (key === 'feature create') {
      feature = {id: 201, name: args[2], enabled: args.includes('--enabled=false') ? false : true,
        default_value: args[args.indexOf('--value')+1], variants: []};
      return feature;
    }
    if (key === 'feature variant') {
      feature.variants.push({id: 301, key: args[args.indexOf('--key')+1], value: args[args.indexOf('--value')+1], weight: Number(args[args.indexOf('--weight')+1])});
      return null;
    }
    if (key === 'feature get') return feature;
    if (key === 'api ' + api + 'experiment-metrics/' && body) {
      if (scenario === 'metric-failure') throw new Error('Simulated Flagsmith metric rejection.');
      metric = {id: 401, ...body};
      return metric;
    }
    if (key === 'api ' + api + 'experiments/' && body) {
      experiment = { id: 501, ...body, feature: { id: body.feature }, status: 'created', started_at: null };
      return { id: experiment.id, status: experiment.status };
    }
    if (key.startsWith('api ' + api + 'experiment-metrics/?')) return { next: null, results: metric ? [metric] : [] };
    if (key.startsWith('api ' + api + 'experiments/?')) return { next: null, results: experiment ? [experiment] : [] };
    if (key === 'api ' + api + 'experiment-metrics/401/') return metric;
    if (key === 'api ' + api + 'experiments/501/') return scenario === 'unsafe-readback'
      ? {...experiment, experiment_rollout: {...experiment.experiment_rollout, enabled: true}} : experiment;
    throw new Error('Unexpected adapter operation.');
  };
}

const callApi = (run, path, body) => run(['api', path, '--method', body ? 'POST' : 'GET',
  ...(body ? ['--input', '-'] : [])], body);
const list = (value, label) => {
  if (Array.isArray(value)) return value;
  if (value && Array.isArray(value.results) && !value.next) return value.results;
  throw new Error(label + ' could not be verified completely. No duplicate was created.');
};

export function inspect(scope, plan, run) {
  const root = 'api/v1/environments/' + scope.key + '/';
  const environment = callApi(run, root);
  if (environment?.api_key !== scope.key || environment.project !== scope.project ||
      !clean(environment.name) || environment.name.length > 120 ||
      !STAGES.test(environment.name) || PROD.test(environment.name)) {
    throw new Error('Target must resolve to the bound project and a clearly named non-production environment (Development, Test, Staging, Sandbox or equivalent).');
  }
  const connections = list(callApi(run, root + 'warehouse-connections/'), 'Warehouse check');
  const connected = connections.filter(item => item.status === 'connected').map(item => id(item, 'Connected warehouse')).sort((a,b) => a-b);
  if (!connected.length) throw new Error('No warehouse in connected state. Zero writes attempted. See the Flagsmith warehouse setup guide.');
  const features = list(run(['feature','list','--include-archived','--json']), 'Feature list');
  const metrics = list(callApi(run, root + 'experiment-metrics/?q=' + encodeURIComponent(plan.metric)), 'Metric list');
  const experiments = list(callApi(run, root + 'experiments/?q=' + encodeURIComponent(plan.experiment)), 'Experiment list');
  if (features.some(f => f.name === plan.flag) || metrics.some(m => m.name === plan.metric) ||
      experiments.some(e => e.name === plan.experiment)) {
    throw new Error('A matching flag, metric, or experiment already exists. Stop and inspect it in Flagsmith; Proofline never overwrites or resumes a partial draft.');
  }
  return {
    root, environment: environment.name, warehouseCount: connected.length,
    approvalId: hash(JSON.stringify({scope: {origin:scope.origin, project:scope.project, key:scope.key},
      environment:environment.name, warehouseIDs:connected, plan})).slice(0,12),
  };
}

function verifiedDraft(draft, plan, ids) {
  const rollout = draft?.experiment_rollout;
  return draft?.id === ids.experiment && draft?.name === plan.experiment &&
    draft?.hypothesis === plan.question && (draft?.feature?.id ?? draft?.feature) === ids.flag &&
    draft?.status === 'created' && draft?.started_at === null && rollout?.enabled === false &&
    rollout?.rollout_percentage === 0 && rollout?.feature_state_value?.type === 'string' &&
    rollout?.feature_state_value?.value === 'control' &&
    Array.isArray(rollout.multivariate_feature_state_values) && rollout.multivariate_feature_state_values.length === 1 &&
    rollout.multivariate_feature_state_values[0]?.multivariate_feature_option === ids.variant &&
    rollout.multivariate_feature_state_values[0]?.percentage_allocation === plan.allocation.outcome_led &&
    Array.isArray(draft.metrics) && draft.metrics.length === 1 && draft.metrics[0].metric === ids.metric &&
    draft.metrics[0].expected_direction === 'increase';
}

export function apply({scope, plan, reviewed, run, record, approval}) {
  if (approval !== 'CREATE ' + reviewed.approvalId) throw new Error('Approval did not match this plan. Zero writes attempted.');
  const current = inspect(scope, plan, run);
  if (current.approvalId !== reviewed.approvalId) throw new Error('Target or preflight changed after review. Zero writes attempted.');
  const ids = {};
  const step = (operation, fn) => {
    record({ state: 'attempted', operation });
    const result = fn();
    record({ state: 'accepted', operation });
    return result;
  };
  const root = current.root;
  ids.flag = id(step('create_flag_disabled', () => run(['feature','create',plan.flag,'--value','control','--enabled=false','--json'])), 'Flag');
  step('add_keyed_variant_zero_default_weight', () => run(['feature','variant','add',String(ids.flag),'--value','outcome_led','--key','outcome_led','--weight','0']));
  const flag = run(['feature','get',String(ids.flag),'--json']);
  if (flag?.id !== ids.flag || flag?.name !== plan.flag || flag?.enabled !== false ||
      flag?.default_value !== 'control' || !Array.isArray(flag?.variants) || flag.variants.length !== 1 ||
      flag.variants[0].key !== 'outcome_led' || flag.variants[0].value !== 'outcome_led' || flag.variants[0].weight !== 0) {
    throw new Error('Flag read-back did not verify the disabled control and zero-weight keyed variant.');
  }
  ids.variant = id(flag.variants[0], 'Variant');
  record({ state: 'verified', operation: 'flag_readback', flagId:ids.flag, variantId:ids.variant });

  const metricBody = { name:plan.metric, aggregation:'occurrence', direction:'up', definition:{version:1,event:plan.event} };
  ids.metric = id(step('create_occurrence_metric', () => callApi(run, root + 'experiment-metrics/', metricBody)), 'Metric');
  const metric = callApi(run, root + 'experiment-metrics/' + ids.metric + '/');
  if (metric?.id !== ids.metric || metric.name !== plan.metric || metric.aggregation !== 'occurrence' ||
      metric.direction !== 'up' || metric.definition?.version !== 1 || metric.definition?.event !== plan.event) {
    throw new Error('Metric read-back did not verify the exact event and direction.');
  }
  record({ state: 'verified', operation: 'metric_readback', metricId:ids.metric });

  const experimentBody = { feature:ids.flag, name:plan.experiment, hypothesis:plan.question,
    metrics:[{metric:ids.metric, expected_direction:'increase'}],
    experiment_rollout:{enabled:false, rollout_percentage:0, feature_state_value:{type:'string',value:'control'},
      multivariate_feature_state_values:[{multivariate_feature_option:ids.variant,percentage_allocation:plan.allocation.outcome_led}]} };
  ids.experiment = id(step('create_disabled_experiment_draft', () => callApi(run, root + 'experiments/', experimentBody)), 'Experiment');
  const draft = callApi(run, root + 'experiments/' + ids.experiment + '/');
  if (!verifiedDraft(draft,plan,ids)) {
    throw new Error('Experiment read-back did not prove the exact unstarted and traffic-disabled draft. Inspect the dashboard; no further write was sent.');
  }
  const receipt = { ...ids, status:draft.status, startedAt:draft.started_at, rolloutEnabled:draft.experiment_rollout.enabled,
    rolloutPercentage:draft.experiment_rollout.rollout_percentage, allocation:plan.allocation };
  record({ state:'verified', operation:'experiment_readback', ...receipt });
  return receipt;
}

async function main() {
  const {values} = parseArgs({options:{
    demo:{type:'boolean'}, scenario:{type:'string'}, plan:{type:'string'},
    preview:{type:'boolean'}, approval:{type:'string'}, receipt:{type:'string'}, 'review-receipt':{type:'string'}, help:{type:'boolean',short:'h'}
  }});
  if (values.help) {
    console.log('Proofline | Reviewed Flagsmith draft creation\n'+
      '  node proofline.mjs --demo [--preview] [--scenario missing-warehouse]\n'+
      '  node proofline.mjs --plan proofline-plan.json [--preview] [--receipt FILE]\n'+
      '  node proofline.mjs --review-receipt proofline-receipt.jsonl\n'+
      'The live workflow requires typed approval in a terminal. It never starts an experiment.');
    return;
  }
  if (Object.hasOwn(values,'review-receipt')) {
    if (Object.keys(values).length !== 1) throw new Error('Use --review-receipt alone. It does not run the Flagsmith workflow.');
    const result = reviewReceiptFile(values['review-receipt']);
    console.log(formatReceiptReview(result));
    process.exitCode = {verified:0, incomplete:2, malformed:1}[result.outcome];
    return;
  }
  if ((!values.demo && (values.scenario || values.approval)) ||
      (values.scenario && !['missing-warehouse','duplicate','metric-failure','unsafe-readback','production'].includes(values.scenario))) {
    throw new Error('Use a supported fixture scenario and use --approval only with --demo.');
  }
  let brief = DEMO_BRIEF;
  if (values.plan) {
    try { const stat = statSync(values.plan); if (!stat.isFile() || stat.size > 16_384) throw new Error(); brief=JSON.parse(readFileSync(values.plan,'utf8')); }
    catch { throw new Error('The plan file could not be read as a small JSON Proofline brief.'); }
  } else if (!values.demo) {
    throw new Error('Export the brief from Proofline, then provide its path with --plan. Use --demo for a fixture.');
  }
  const plan = planFromBrief(brief);
  const scope = values.demo ? {origin:'https://fixture.invalid',project:17,key:'fixture-test-key'} : binding();
  const run = values.demo ? demoAdapter(scope,values.scenario) : cliAdapter(scope);
  const mode = values.demo ? 'SIMULATED' : 'LIVE';
  console.log('PROOFLINE | ' + (values.demo ? 'OFFLINE SIMULATION · no Flagsmith account contacted' : 'LIVE FLAGSMITH · read-only until approved'));
  const version = run(['--version']);
  if (Number(version.match(/\bv?(\d+)\.\d+\.\d+\b/)?.[1]) < 2 || !/\bv?\d+\.\d+\.\d+\b/.test(version)) {
    throw new Error('Flagsmith CLI v2+ is required.');
  }
  run(['auth','status']);
  const reviewed = inspect(scope, plan, run);
  console.log([
    'READ-ONLY PREFLIGHT PASSED',
    '  Target: project #' + scope.project + ' / ' + reviewed.environment + ' · ' + scope.origin,
    '  Connected warehouses: ' + reviewed.warehouseCount + ' · no name collisions',
    'REVIEW PLAN ' + reviewed.approvalId,
    '  Question: ' + plan.question,
    '  App stack: ' + plan.stack + ' (instrumentation still requires review)',
    '  Flag: ' + plan.flag + ' · disabled',
    '  Exact event: ' + plan.event + ' · occurrence, increase',
    '  Draft: control 50 / outcome_led 50 · rollout disabled · 0% enrolled',
    '  Four planned writes; no start, traffic, app edits, or publication.',
    '  Approval phrase: CREATE ' + reviewed.approvalId
  ].join('\n'));
  if (values.preview) {
    console.log('Read-only preview. Zero writes attempted.');
    return;
  }
  let approval = values.approval;
  if (!approval && !process.stdin.isTTY) throw new Error('Use a terminal for typed approval, or --preview for read-only mode. Zero writes attempted.');
  if (!approval) {
    const rl = createInterface({input:process.stdin,output:process.stdout});
    try { approval = (await rl.question('Type the exact approval phrase, or press Enter to stop: ')).trim(); }
    finally { rl.close(); }
  }
  if (approval !== 'CREATE ' + reviewed.approvalId) throw new Error('Approval not granted for this plan. Zero writes attempted.');
  const receiptFile = values.receipt ?? (values.demo ? null : 'proofline-receipt-' + reviewed.approvalId + '.jsonl');
  let receiptFd;
  if (receiptFile) {
    try { receiptFd = openSync(receiptFile,'wx',0o600); }
    catch { throw new Error('Could not create a new receipt file. Choose a new path. Zero writes attempted.'); }
  }
  let attempted = 0;
  let accepted = 0;
  function record(event) {
    if (receiptFd !== undefined) appendFileSync(receiptFd,JSON.stringify({planId:reviewed.approvalId,mode,at:new Date().toISOString(),...event})+'\n');
    if (event.state === 'attempted') attempted++;
    if (event.state === 'accepted') accepted++;
    console.log('  ' + event.state.toUpperCase() + ' · ' + event.operation);
  }
  try {
    const receipt = apply({scope, plan, reviewed, run, record, approval});
    console.log('VERIFIED ' + mode + ' DRAFT #' + receipt.experiment);
    console.log('  Status: created · startedAt: null · rollout: disabled · traffic: 0%');
    console.log('  Four accepted writes; flag, metric and draft independently read back.');
    if (receiptFile) console.log('Audit receipt saved.');
  } catch (error) {
    if (receiptFd !== undefined) {
      try { appendFileSync(receiptFd,JSON.stringify({planId:reviewed.approvalId,mode,at:new Date().toISOString(),state:'stopped',
        attempted,accepted,unconfirmed:attempted-accepted})+'\n'); } catch {}
    }
    if (attempted) console.error('Stopped after ' + attempted + ' attempted and ' + accepted + ' accepted writes. An unconfirmed operation may have succeeded; inspect the dashboard. No automatic retry or rollback.');
    throw error;
  } finally {
    if (receiptFd !== undefined) closeSync(receiptFd);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error('Proofline stopped: ' + error.message); process.exitCode = 1; });
}
