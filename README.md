# Proofline

**An experiment copilot that turns product hunches into reviewable Flagsmith plans.**

Proofline is a local-first experiment copilot prototype for the Toggle Wars **AI Agents and Feature Flags** track. It helps a developer frame one test question, name the success event, review a two-variant hypothesis, and prepare a guarded prompt for a coding agent to continue from the app repository. A companion CLI can create the Flagsmith flag, metric, and unstarted experiment draft after a read-only preflight and an explicit typed approval.

## Why this project

Flagsmith's official experimentation setup already has a capable coding-agent workflow. Proofline makes that workflow legible before the developer enters a repository-writing agent: a clear hypothesis, exact event name, keyed variations, allocation, pre-flight reminders, and an explicit review gate. The guardrail is central: creating an experiment draft is distinct from starting it, because starting locks the flag and rolls it out.

## Run the prototype

No build step or dependencies are needed. Open `index.html` in a browser, or serve the folder with any static file server. For example:

```powershell
python -m http.server 4173
```

Then open `http://localhost:4173`.

Try editing the question or success event, changing the stack, and selecting **Approve & stage plan**. This reveals a tailored, copyable agent prompt with explicit Flagsmith setup steps and safety checks.

## What works in this prototype

- Responsive experiment brief and variation review UI.
- Editable question, event name, and stack, reflected in the proposed plan.
- Draft approval gate before the copyable agent prompt is generated.
- Prompt guardrails for checking event tracking, identity consistency, SDK support, CLI version, warehouse availability, and staged versus running state.
- No API keys, admin tokens, project identifiers, or personal data are requested or stored.

## Create a real Flagsmith draft

The companion `proofline.mjs` uses the official Flagsmith CLI. It does not handle or print an Admin API key. Before running it:

1. Install the [Flagsmith CLI](https://github.com/Flagsmith/flagsmith-cli) v2 or newer.
2. Authenticate with `flagsmith login` and bind this repository to the intended project and environment with `flagsmith init`.
3. Run `node proofline.mjs`, answer the experiment questions, and enter the selected environment key.
4. Review the operations. Type `CREATE DRAFT` only when you want Proofline to create the flag, keyed variation, metric, and experiment draft.

The CLI checks for a warehouse before writing and stops on errors. It never starts the experiment or sends traffic. It does not edit the app's SDK code; use the generated agent prompt to propose those source changes separately, then review the diff.

## Scope and current limits

The browser preview is a front-end demo. The Flagsmith connection is deliberately labeled **not connected**. Its pre-flight indicators illustrate checks; they do not query a Flagsmith account. Approving the demo only generates a prompt locally. The separate CLI companion provides the real account workflow when run in an authenticated, bound repository. It does not modify app code, start rollout, or send traffic.

The next product step is to connect the browser preview to the CLI companion, inspect SDK event support from the target repo, and show the exact generated source diff alongside the remote setup plan. Experiment start and synthetic traffic should remain separate, explicit actions.

## Product demo narrative

1. Start with a real product question: will clearer value proposition copy improve demo bookings?
2. Show how that maps to the exact `demo_booking_completed` event and two keyed variations.
3. Point out the identity-matching and warehouse checks: without those, experiment results are not trustworthy.
4. Approve the plan and copy the repository-aware agent prompt.
5. Show that approval stages setup only; the experiment is still not running.

## Hackathon information

Prepared for WeMakeDevs' Flagsmith experimentation hackathon. Its page currently presents Track 02 as **AI Agents and Feature Flags**. Treat the schedule and submission details as tentative until the organizers confirm them.

## References

- [Hackathon brief](https://www.wemakedevs.org/hackathons/flagsmith)
- [Flagsmith: Set up an experiment with a coding agent](https://docs.flagsmith.com/experimentation/set-up-with-a-coding-agent)
- [Flagsmith: Run an experiment](https://docs.flagsmith.com/experimentation/run-an-experiment)
