# Proofline

[Watch the Toggle Wars demo](https://youtu.be/mRXOqDGOk70) (unlisted, 1:44; local simulation, not a live Flagsmith account).

**From a product question to a Flagsmith draft that cannot enroll traffic.**

Proofline is a local-first experiment copilot for [Toggle Wars](https://www.wemakedevs.org/hackathons/flagsmith), **Track 02: AI Agents and Feature Flags**. Describe one change and its exact success event. Review the experiment plan in the browser, export it, and run a read-only preflight in the local CLI. Only an operator who reviews that exact plan and target can authorize draft creation.

Most setup wizards tell you what they sent. Proofline tells you what Flagsmith actually returned: the flag is disabled, the event matches exactly, and the experiment is unstarted with **rollout disabled and 0% enrollment**. A local receipt distinguishes an attempted write, CLI acceptance, and read-back verification.

## Try it without an account

Requires Node.js 20+ and optionally Python 3 to serve the browser UI. No package installation or credentials needed for the offline fixture.

```sh
python3 -m http.server 4173 --bind 127.0.0.1
```

Open **http://127.0.0.1:4173**. Review the example or change the question, exact event and SDK. Select **Review & stage plan**, then **Export CLI plan**. An edit clears the staged snapshot so an old plan cannot silently be exported. The browser never talks to a Flagsmith account.

In another terminal:

```sh
node proofline.mjs --demo --preview
node proofline.mjs --demo
node proofline.mjs --demo --scenario missing-warehouse --preview
```

For the middle command, copy the displayed **CREATE …** phrase into the prompt. You should see a **VERIFIED SIMULATED DRAFT** receipt, disabled rollout and 0% enrollment. The last command deliberately blocks with zero writes. To try the export, run `node proofline.mjs --demo --plan /path/to/proofline-plan.json --preview` against the downloaded file.

This mode uses an in-memory Flagsmith fixture. Its IDs and outcome are simulated. The same preflight, approval and verification functions are used in live mode.

## Create a real draft in Flagsmith

1. Use a disposable non-production project/environment with [Flagsmith Experimentation](https://docs.flagsmith.com/experimentation/create-an-experiment) and a [connected event warehouse](https://docs.flagsmith.com/experimentation/connect-a-warehouse).
2. Install [Flagsmith CLI v2+](https://github.com/Flagsmith/flagsmith-cli), authenticate with `flagsmith login`, then use `flagsmith init` in the target app repository. Bind its numeric project ID and **client-side** environment key in `flagsmith.json`. Use a clearly named non-production environment such as Development, Test, Staging, or Sandbox. Do not place Admin API or server-side keys in the repository, export or prompt.
3. From the same app repository, pass your downloaded brief to Proofline. Use absolute paths if it is elsewhere:

   ```sh
   node /path/to/proofline.mjs --plan /path/to/proofline-plan.json --preview
   node /path/to/proofline.mjs --plan /path/to/proofline-plan.json
   ```

4. Review the target, question, event and planned effects. Type the exact **CREATE …** phrase when ready. The phrase binds the brief to the API origin, project, environment and connected warehouse; Proofline rechecks before writing. Press Enter instead to stop.
5. Inspect the new draft in Flagsmith. The CLI writes a local `proofline-receipt-<plan-id>.jsonl` by default, with sanitized states and object IDs; it refuses to replace existing receipts. Use `--receipt /path/to/new.jsonl` for an explicit destination.

### What live mode does

| Stage | Flagsmith interaction |
| --- | --- |
| Preflight | Reads the exact environment, checks a connected warehouse and checks resource names for duplicates. |
| After typed approval | Creates a disabled project flag with the value `control`; adds the keyed `outcome_led` variant at **0% default weight**; creates an occurrence metric linked to the case-sensitive SDK event; creates a draft experiment with **0% traffic and rollout disabled**. |
| Verification | Reads the flag, metric and draft back independently. Checks the linked IDs, exact event, unstarted status, disabled rollout and 0% enrollment. The draft stores a 50/50 *future* split, not traffic allocation today. |
| On failure | Stops; does not automatically retry, edit existing resources, start, or roll back. An interrupted write may have reached Flagsmith; inspect the local receipt and dashboard before any next action. |

The APIs can still create persistent project resources even though no rollout is enabled. A non-production environment name is a guardrail, not proof a project is disposable. The local tool cannot prevent a separate operator or automation from changing the draft after verification.

## Verification

```sh
node --test proofline.test.mjs
```

The tests exercise browser-format input, preview, production and duplicate guards, wrong or stale approval, partial write failures, unsafe read-back, and the no-overwrite audit receipt. The demo does **not** claim a remotely verified Flagsmith draft or SDK exposure/conversion tracking. Those depend on an authorized Flagsmith environment, warehouse, and the target app. The optional generated coding-agent prompt helps locate SDK instrumentation, but Proofline never edits source or sends user events.

## Project map

- `index.html`, `app.js`, `styles.css`: responsive local review and export.
- `proofline.mjs`: plan validation, approval, Flagsmith CLI adapter and audit receipt.
- `proofline.test.mjs`: repeatable fixture and CLI entry-point tests.
- [Flagsmith agent setup docs](https://docs.flagsmith.com/experimentation/set-up-with-a-coding-agent): upstream command and experiment API reference.
