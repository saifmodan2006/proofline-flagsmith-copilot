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

## Review a receipt offline

A judge or teammate can review a receipt without a Flagsmith account, the plan brief, or any API credentials. Use a new filename for each recorded run:

```sh
# Generate a simulated receipt (type the printed approval phrase).
node proofline.mjs --demo --receipt proofline-receipt-demo.jsonl
node proofline.mjs --review-receipt proofline-receipt-demo.jsonl
```

Pass a live run’s `proofline-receipt-<plan-id>.jsonl` to the same command. The reviewer checks the event order, plan and mode consistency, write counts, object IDs, and the final rollout state. It reads the file without editing it, invoking Flagsmith, or echoing raw receipt content.

| Result | Exit | What it means |
| --- | --- | --- |
| **Verified zero traffic** | `0` | Four accepted writes and all three read-backs are present; the final record shows an unstarted draft, rollout disabled and 0% enrollment. The 50/50 split is for a future rollout. |
| **Incomplete** | `2` | The journal stopped or ended before the final read-back. An attempted but unconfirmed write may still have reached Flagsmith; inspect the dashboard before retrying. |
| **Malformed** | `1` | The file cannot be read, contains an invalid record, or conflicts with the expected journal. No verification claim. |

A receipt is unsigned, local evidence about the recorded run. It does not authenticate the file, recheck the current remote state, or establish that a simulated run created a real draft.

## Verification

```sh
node --test proofline.test.mjs
```

The tests exercise browser-format input, preview, production and duplicate guards, wrong or stale approval, partial write failures, unsafe read-back, the no-overwrite audit receipt, and offline review of complete, partial, and malformed receipts. The demo does **not** claim a remotely verified Flagsmith draft or SDK exposure/conversion tracking. Those depend on an authorized Flagsmith environment, warehouse, and the target app. The optional generated coding-agent prompt helps locate SDK instrumentation, but Proofline never edits source or sends user events.

## Project map

- `index.html`, `app.js`, `styles.css`: responsive local review and export.
- `proofline.mjs`: plan validation, approval, Flagsmith CLI adapter and audit receipt.
- `proofline-review.mjs`: offline receipt validation and review output.
- `proofline.test.mjs`: repeatable fixture and CLI entry-point tests.
- [Flagsmith agent setup docs](https://docs.flagsmith.com/experimentation/set-up-with-a-coding-agent): upstream command and experiment API reference.
