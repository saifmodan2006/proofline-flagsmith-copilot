#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';

const apiRoot = 'api/v1/environments';
const SAFE_KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/;
const SAFE_NAME = /^[a-z][a-z0-9_]{1,59}$/;
const SAFE_EVENT = /^[A-Za-z][A-Za-z0-9_.-]{0,79}$/;
const cli = 'flagsmith';

function redact(text = '') {
  return text
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/(FLAGSMITH_API_KEY(?:_[A-Za-z0-9_]+)?\s*[=:]\s*)[^\s]+/gi, '$1[REDACTED]')
    .replace(/("?(?:api_key|token|authorization|password)"?\s*:\s*")[^"]+("?)/gi, '$1[REDACTED]$2');
}

function invoke(args, input) {
  // All command arguments are fixed strings or are validated against narrow
  // allowlists below. JSON bodies travel over stdin, never through the shell.
  const result = spawnSync(cli, args, {
    input,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    windowsHide: true,
    maxBuffer: 2 * 1024 * 1024,
  });
  if (result.error) throw new Error(`Could not run the Flagsmith CLI: ${redact(result.error.message)}`);
  if (result.status !== 0) {
    const detail = redact((result.stderr || result.stdout || '').trim());
    throw new Error(`Flagsmith CLI exited with code ${result.status}.${detail ? `\n${detail}` : ''}`);
  }
  return (result.stdout || '').trim();
}

function parseJson(output, label) {
  const startObject = output.indexOf('{');
  const startArray = output.indexOf('[');
  const starts = [startObject, startArray].filter(index => index >= 0);
  if (!starts.length) throw new Error(`${label} did not return JSON. Stop and inspect the CLI response; no follow-up write was attempted.`);
  try {
    return JSON.parse(output.slice(Math.min(...starts)));
  } catch {
    throw new Error(`${label} returned invalid JSON. Stop and inspect the CLI response; no follow-up write was attempted.`);
  }
}

function findByName(value, name, seen = new Set()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return null;
  seen.add(value);
  if (!Array.isArray(value) && value.name === name && value.id != null) return value;
  for (const child of Object.values(value)) {
    const found = findByName(child, name, seen);
    if (found) return found;
  }
  return null;
}

function findVariation(value, key, seen = new Set()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return null;
  seen.add(value);
  if (!Array.isArray(value)) {
    const matchesKey = value.key === key || value.multivariate_feature_option_key === key;
    const matchesValue = value.string_value === key || value.value === key;
    if ((matchesKey || matchesValue) && value.id != null) return value;
  }
  for (const child of Object.values(value)) {
    const found = findVariation(child, key, seen);
    if (found) return found;
  }
  return null;
}

function getId(value, label) {
  if (value && typeof value === 'object' && value.id != null) return value.id;
  throw new Error(`${label} response did not include an id. Stop before the next operation and inspect the Flagsmith dashboard.`);
}

function selectedEnvironmentKey() {
  let binding;
  try {
    binding = JSON.parse(readFileSync('flagsmith.json', 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new Error('No flagsmith.json found in this repository. Run `flagsmith init` for the intended project/environment, then retry.');
    }
    throw new Error(`Could not read flagsmith.json: ${redact(error.message)}`);
  }
  if (!binding || typeof binding.environment !== 'string' || !binding.environment) {
    throw new Error('flagsmith.json has no selected environment. Run `flagsmith init` and choose the intended project/environment.');
  }
  if (binding.environment.startsWith('ser.')) {
    throw new Error('flagsmith.json contains a server-side key. Move that key out of the file and configure the CLI securely before retrying.');
  }
  const environmentOverrides = Object.keys(process.env).filter(name => /^FLAGSMITH_ENVIRONMENT_KEY(?:_|$)/i.test(name));
  if (environmentOverrides.length) {
    throw new Error('A Flagsmith environment-key override is set. Remove the override and bind the intended environment in flagsmith.json before continuing.');
  }
  if (!SAFE_KEY.test(binding.environment)) {
    throw new Error('The resolved Flagsmith environment key is invalid or server-side. No API call was made.');
  }
  return binding.environment;
}

async function ask(rl, label, fallback = '') {
  const suffix = fallback ? ` [${fallback}]` : '';
  const answer = (await rl.question(`${label}${suffix}: `)).trim();
  return answer || fallback;
}

async function main() {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log('Proofline experiment setup — create a reviewed Flagsmith experiment draft.');
    console.log('Run from a repository where Flagsmith CLI v2+ is authenticated and selected.');
    console.log('The script never starts an experiment or sends traffic.');
    process.exit(0);
  }

  const rl = createInterface({ input: stdin, output: stdout });
  try {
    const version = invoke(['--version']);
    const major = Number(version.match(/(?:v)?(\d+)/)?.[1]);
    if (!Number.isFinite(major) || major < 2) throw new Error(`Flagsmith CLI v2+ is required; found: ${redact(version)}`);
    invoke(['auth', 'status']);
    console.log(`\nFlagsmith CLI ${redact(version)} · authenticated session available.`);
    console.log('The Admin API credential stays inside the Flagsmith CLI and is never requested or printed.');

    const question = await ask(rl, '\nWhat do you want to test?', 'Will clearer value proposition copy increase completed demo bookings?');
    const eventName = await ask(rl, 'Exact success event name (case-sensitive)', 'demo_booking_completed');
    const environmentKey = selectedEnvironmentKey();
    if (!SAFE_EVENT.test(eventName)) throw new Error('Use a simple event name containing letters, numbers, dots, underscores, or hyphens. Preserve its exact case.');

    const flagName = `proofline_${eventName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 45)}`;
    if (!SAFE_NAME.test(flagName)) throw new Error('The generated flag name is invalid. No API call was made.');
    const experimentName = `Proofline: ${eventName}`;
    const metricName = `${eventName} occurrence`;
    const hypothesis = question.endsWith('.') ? question : `${question}.`;
    const warehousePath = `${apiRoot}/${environmentKey}/warehouse-connections/`;

    console.log('\nRead-only preflight: checking the repository-selected environment warehouse…');
    const warehouse = parseJson(invoke(['api', warehousePath]), 'Warehouse check');
    const connections = Array.isArray(warehouse)
      ? warehouse
      : (Array.isArray(warehouse.results) ? warehouse.results
        : Array.isArray(warehouse.connections) ? warehouse.connections
          : warehouse.id != null ? [warehouse] : []);
    if (!Array.isArray(connections) || connections.length === 0) {
      console.log('No warehouse connection was found. Stop here; Flagsmith Experimentation needs a connected warehouse.');
      console.log('Setup guide: https://docs.flagsmith.com/experimentation/connect-a-warehouse');
      return;
    }

    console.log(`Warehouse check passed (${connections.length} connection${connections.length === 1 ? '' : 's'}).`);
    console.log('\nREVIEW PLAN');
    console.log(`  Flag: ${flagName} (control + outcome_led, 50/50)`);
    console.log(`  Metric: ${metricName} (occurrence of ${eventName}, direction up)`);
    console.log(`  Experiment: ${experimentName}`);
    console.log('  Rollout: configured for 100%; experiment remains unstarted.');
    console.log('  Writes: create flag, add keyed variant, create metric, create experiment draft.');
    console.log('  Not included: app source edits, rollout start, synthetic traffic, or publishing.');
    const approval = await rl.question('\nType CREATE DRAFT to apply these Flagsmith changes, or press Enter to stop: ');
    if (approval.trim() !== 'CREATE DRAFT') {
      console.log('No Flagsmith changes made.');
      return;
    }

    const completed = [];
    try {
      console.log('\nCreating the feature flag…');
      invoke(['feature', 'create', flagName, '--value', 'control', '--enabled']);
      completed.push(`flag ${flagName}`);

      console.log('Adding the keyed outcome_led variation…');
      invoke(['feature', 'variant', 'add', flagName, '--value', 'outcome_led', '--key', 'outcome_led', '--weight', '0']);
      completed.push('keyed variation outcome_led');

      console.log('Reading back the flag and variation IDs…');
      const featureData = parseJson(invoke(['feature', 'get', flagName, '--json']), 'Feature read-back');
      const feature = findByName(featureData, flagName) || (featureData.id != null ? featureData : null);
      const featureId = getId(feature, 'Feature');
      const option = findVariation(feature, 'outcome_led');
      const variationId = getId(option, 'Keyed variation');

      const metricPayload = {
        name: metricName,
        aggregation: 'occurrence',
        direction: 'up',
        definition: { version: 1, event: eventName },
      };
      const metricPath = `${apiRoot}/${environmentKey}/experiment-metrics/`;
      console.log('Creating the conversion metric…');
      const metricData = parseJson(invoke(['api', metricPath, '--input', '-'], JSON.stringify(metricPayload)), 'Metric creation');
      const metricId = getId(metricData, 'Metric');
      completed.push(`metric ${metricName}`);

      const experimentPayload = {
        feature: featureId,
        name: experimentName,
        hypothesis,
        metrics: [{ metric: metricId, expected_direction: 'increase' }],
        experiment_rollout: {
          enabled: true,
          rollout_percentage: 100,
          feature_state_value: { type: 'string', value: 'control' },
          multivariate_feature_state_values: [
            { multivariate_feature_option: variationId, percentage_allocation: 50 },
          ],
        },
      };
      const experimentPath = `${apiRoot}/${environmentKey}/experiments/`;
      console.log('Creating the experiment draft…');
      const experimentData = parseJson(invoke(['api', experimentPath, '--input', '-'], JSON.stringify(experimentPayload)), 'Experiment creation');
      const experimentId = getId(experimentData, 'Experiment');
      completed.push(`experiment ${experimentName} (id ${experimentId})`);

      console.log('\nExperiment draft created successfully.');
      console.log(`Completed: ${completed.join('; ')}.`);
      console.log('The experiment was not started. Review the draft in Flagsmith and integrate SDK exposure/conversion events before any rollout.');
      console.log('Flagsmith setup guide: https://docs.flagsmith.com/experimentation/set-up-with-a-coding-agent');
    } catch (error) {
      console.error(`\nStopped after ${completed.length ? completed.join('; ') : 'no completed writes'}.`);
      throw error;
    }
  } finally {
    rl.close();
  }
}

main().catch(error => {
  console.error(`\nProofline stopped: ${redact(error.message)}`);
  process.exitCode = 1;
});
