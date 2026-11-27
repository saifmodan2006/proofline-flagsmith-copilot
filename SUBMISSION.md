# Proofline · Toggle Wars submission

**Title:** Proofline: Approval-first Flagsmith experiments
**Track:** 02 · AI Agents and Feature Flags
**Repository:** https://github.com/saifmodan2006/proofline-flagsmith-copilot
**Demo video (unlisted):** https://youtu.be/mRXOqDGOk70

**Flagsmith parts:** Feature flags, Experimentation, Flagsmith CLI, Flagsmith API

## What did you build, and what problem does it solve?

I built Proofline for product engineers who want an AI coding agent to help set up experiments without giving it permission to launch one. A developer starts with a product question and an exact success event. They review the hypothesis, variants, allocation and metric in the browser, then export a structured plan for the CLI.

The CLI checks the target and warehouse before writing anything. It asks the reviewer for an approval phrase tied to the exact plan, rechecks the environment, and stages a disabled flag and an unstarted experiment at zero percent traffic. It reads the flag, metric and experiment back and leaves an audit receipt. Starting the experiment and instrumenting the app remain separate decisions.

## Track 2: How does your agent work with Flagsmith?

Proofline uses the official Flagsmith CLI for management commands and calls the Flagsmith Experimentation endpoints through the CLI. It turns four manual setup operations into one reviewable command path: create the disabled flag, add a keyed treatment with zero default weight, create the occurrence metric, and create the disabled experiment draft. I have not benchmarked time saved. A human approves the target and exact plan in the terminal before writes are allowed. The walkthrough tests the workflow against a local simulator, not a live Flagsmith organization. It shows the missing-warehouse and wrong-approval stops, followed by a read-back-verified fixture draft with no rollout or traffic.

## Feedback for Flagsmith

I liked that the CLI and Experimentation API make the flag, event-backed metric and rollout configuration explicit. An official non-mutating dry run that returns the exact effect on the selected environment would make these workflows easier to review. I'd also like a first-class draft transaction that can link those resources without any chance of enrolling users and return a structured receipt or partial-failure status.

## Reproduce the working demo

Run from the repository root:

```sh
node proofline.mjs --demo --preview
node proofline.mjs --demo --scenario missing-warehouse --preview
node proofline.mjs --demo --approval 'CREATE invalid'
```

For the successful fixture run, pass the exact phrase printed by the preview via `--approval`. Use `--receipt` with a new destination to save the event log. The local simulator does not contact Flagsmith. The live adapter requires a separately authenticated CLI, a development environment, and a connected warehouse; no live rollout or signup outcome is claimed.

[Organizer rules](https://www.wemakedevs.org/hackathons/flagsmith/rules) · [Submission form](https://www.wemakedevs.org/hackathons/flagsmith/submit)
