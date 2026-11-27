import {closeSync, constants, fstatSync, openSync, readSync} from 'node:fs';

const MAX_RECEIPT = 8_192;
const fields = ['planId', 'mode', 'at', 'state'];
const attempt = operation => ['attempted', operation, []];
const accept = operation => ['accepted', operation, []];
const sequence = [
  attempt('create_flag_disabled'), accept('create_flag_disabled'),
  attempt('add_keyed_variant_zero_default_weight'), accept('add_keyed_variant_zero_default_weight'),
  ['verified', 'flag_readback', ['flagId', 'variantId']],
  attempt('create_occurrence_metric'), accept('create_occurrence_metric'),
  ['verified', 'metric_readback', ['metricId']],
  attempt('create_disabled_experiment_draft'), accept('create_disabled_experiment_draft'),
  ['verified', 'experiment_readback', ['flag', 'variant', 'metric', 'experiment', 'status', 'startedAt',
    'rolloutEnabled', 'rolloutPercentage', 'allocation']],
];
const hasKeys = (obj, keys) => !!obj && typeof obj === 'object' && !Array.isArray(obj) &&
  Object.keys(obj).length === keys.length && keys.every(key => Object.hasOwn(obj, key));
const isID = n => Number.isSafeInteger(n) && n > 0;
const hasTimestamp = s => typeof s === 'string' &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString() === s;

// Expected event shape has at most one nested object. Count source key tokens as well
// as parsed keys, since JSON.parse alone silently accepts duplicate keys.
const keyCount = line => [...line.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?/g)].filter(match => match[1]).length;

export function reviewReceipt(input) {
  const malformed = (line, reason) => ({ outcome: 'malformed', line, reason });
  if (Buffer.byteLength(input) > MAX_RECEIPT) return malformed(null, 'receipt exceeds the size limit');
  if (input.charCodeAt(0) === 0xfeff) return malformed(1, 'unexpected byte order mark');
  const lines = input ? input.replace(/\r?\n$/, '').split(/\r?\n/) : [];
  const summary = { attempted: 0, accepted: 0, readbacks: 0, ids: {}, stopped: false };
  for (let i = 0; i < lines.length; i++) {
    const fail = reason => malformed(i + 1, reason);
    if (summary.stopped || i >= sequence.length) return fail('unexpected record after the receipt ended');
    let row;
    try { row = JSON.parse(lines[i]); }
    catch { return fail('invalid JSON record'); }
    if (!row || typeof row !== 'object' || !Object.hasOwn(row, 'planId') || typeof row.planId !== 'string' ||
        !/^[a-f0-9]{12}$/.test(row.planId) || !['SIMULATED', 'LIVE'].includes(row.mode) || !hasTimestamp(row.at)) {
      return fail('invalid receipt metadata');
    }
    if (i && (row.planId !== summary.planId || row.mode !== summary.mode)) return fail('mixed plan IDs or modes');
    summary.planId = row.planId;
    summary.mode = row.mode;
    if (row.state === 'stopped') {
      const keys = [...fields, 'attempted', 'accepted', 'unconfirmed'];
      if (!hasKeys(row, keys) || keyCount(lines[i]) !== keys.length || row.attempted !== summary.attempted ||
          row.accepted !== summary.accepted || row.unconfirmed !== summary.attempted - summary.accepted) {
        return fail('stop counts do not match the journal');
      }
      summary.stopped = true;
      continue;
    }
    const [state, operation, extra] = sequence[i];
    const keys = [...fields, 'operation', ...extra];
    if (!hasKeys(row, keys) || keyCount(lines[i]) !== keys.length + (operation === 'experiment_readback' ? 2 : 0) ||
        row.state !== state || row.operation !== operation) return fail('unexpected fields or out-of-order operation');
    if (state === 'attempted') summary.attempted++;
    if (state === 'accepted') summary.accepted++;
    if (state === 'verified') summary.readbacks++;
    if (operation === 'flag_readback') {
      if (!isID(row.flagId) || !isID(row.variantId)) return fail('invalid flag or variant ID');
      summary.ids.flag = row.flagId;
      summary.ids.variant = row.variantId;
    }
    if (operation === 'metric_readback') {
      if (!isID(row.metricId)) return fail('invalid metric ID');
      summary.ids.metric = row.metricId;
    }
    if (operation === 'experiment_readback') {
      if (row.flag !== summary.ids.flag || row.variant !== summary.ids.variant || row.metric !== summary.ids.metric ||
          !isID(row.experiment)) return fail('final object IDs do not match earlier read-backs');
      if (row.status !== 'created' || row.startedAt !== null || row.rolloutEnabled !== false || row.rolloutPercentage !== 0 ||
          !hasKeys(row.allocation, ['control', 'outcome_led']) ||
          row.allocation.control !== 50 || row.allocation.outcome_led !== 50) {
        return fail('final record does not attest to the unstarted, zero-traffic draft and 50/50 future split');
      }
      summary.ids.experiment = row.experiment;
    }
  }
  return {
    outcome: summary.ids.experiment ? 'verified' : 'incomplete',
    ...summary, unconfirmed: summary.attempted - summary.accepted,
  };
}

export function reviewReceiptFile(path) {
  let fd;
  try {
    // Open read-only and cap the actual read even if the file changes after fstat.
    fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_RECEIPT) throw new Error();
    const data = Buffer.alloc(MAX_RECEIPT + 1);
    let offset = 0;
    while (offset < data.length) {
      const n = readSync(fd, data, offset, data.length - offset, null);
      if (!n) break;
      offset += n;
    }
    if (offset > MAX_RECEIPT) throw new Error();
    const input = new TextDecoder('utf-8', {fatal:true, ignoreBOM:true}).decode(data.subarray(0, offset));
    return reviewReceipt(input);
  } catch {
    return {outcome:'malformed', line:null, reason:'expected a readable UTF-8 regular file no larger than 8 KiB'};
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export function formatReceiptReview(result) {
  if (result.outcome === 'malformed') return [
    'MALFORMED PROOFLINE RECEIPT' + (result.line ? ' · line ' + result.line : ''),
    '  ' + result.reason + '.',
    '  No verification claim. No Flagsmith access or writes.',
  ].join('\n');
  const verified = result.outcome === 'verified';
  const labels = [
    verified ? 'VERIFIED ZERO-TRAFFIC ' + result.mode + ' RECEIPT' : 'INCOMPLETE PROOFLINE RECEIPT',
    ...(result.planId ? ['  Mode: ' + result.mode + ' · plan ' + result.planId] : []),
    '  Writes recorded: ' + result.attempted + ' attempted · ' + result.accepted + ' accepted · ' +
      result.unconfirmed + ' unconfirmed · ' + result.readbacks + '/3 read-backs',
  ];
  const ids = Object.entries(result.ids).map(([name, value]) => name + ' #' + value);
  if (ids.length) labels.push('  Read-back IDs: ' + ids.join(' · '));
  if (verified) {
    labels.push('  At read-back: created · unstarted · rollout disabled · 0% enrolled.',
      '  50/50 is the future split, not live allocation.');
  } else {
    labels.push('  ' + (result.stopped ? 'Writer recorded a stop.' : 'Journal ended without final verification.'),
      '  Zero traffic is not verified.' + (result.unconfirmed ? ' An unconfirmed write may have reached Flagsmith.' : ''),
      '  Inspect the target dashboard before retrying; review does not change anything.');
  }
  if (result.mode === 'SIMULATED') labels.push('  Simulated fixture, not evidence of a real draft.');
  labels.push('  Local record only. Not signed or a fresh check of Flagsmith. No API access or writes.');
  return labels.join('\n');
}
