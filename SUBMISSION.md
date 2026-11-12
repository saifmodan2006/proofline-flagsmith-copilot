# Submission draft — Proofline

## Track

AI Agents and Feature Flags (Track 02, as listed on the hackathon page).

## One-line pitch

Proofline turns a product hunch into a reviewable Flagsmith experiment plan, with the warehouse, event, identity, and rollout checks that keep a fast experiment trustworthy.

## Project description

Teams often jump from “let’s A/B test this” straight into code and flag configuration. Proofline gives developers a deliberate checkpoint in between. Describe the change and what success means; Proofline drafts the hypothesis, event-backed metric, keyed variations, traffic split, and repository-aware coding-agent prompt. It highlights the checks that matter for valid results—SDK event support, consistent user identity, a connected warehouse, and an exact event name—before the developer applies changes.

Approval stages the plan for review. It does not start the experiment. The eventual local CLI adapter will use the official Flagsmith CLI, show proposed API and source changes, and keep credentials outside the repository. Starting a rollout remains a separate human action because it locks the flag and exposes the change to users.

## What is demonstrable today

The included local prototype demonstrates brief-to-hypothesis planning, variation and metric review, the pre-flight checklist, a human approval gate, and generation of the guarded agent prompt. It is intentionally a demo: it does not yet connect to Flagsmith, inspect a repository, write code, or start an experiment. Do not describe those integrations as completed in the submission.

A separate `proofline.mjs` CLI companion has been added for the live Flagsmith draft workflow. It has not been run against a real account/environment yet; demonstrate that only after an authenticated CLI session and a non-production environment with a warehouse are available.

## Demo video outline (about 90 seconds)

1. **Problem (0:00–0:12):** A team wants to improve demo bookings but risks testing vague copy or measuring the wrong thing.
2. **Brief (0:12–0:28):** Enter the experiment question and the exact `demo_booking_completed` success event; show the React stack selection.
3. **Plan (0:28–0:48):** Review the control and keyed treatment, 50/50 allocation, and occurrence metric.
4. **Guardrails (0:48–1:05):** Explain identity consistency, SDK event support, and warehouse availability. Be clear that account checks are simulated in this prototype.
5. **Approval (1:05–1:20):** Stage and copy the agent prompt. Point out that no flag is started and no user traffic is changed.
6. **Close (1:20–1:30):** Describe the next step: a local CLI adapter that inspects the real repo and Flagsmith environment, presents exact diffs, and applies only what a human approves.

## Before claiming real integration

- Implement and demonstrate the local Flagsmith CLI/API adapter.
- Connect a real development environment with experimentation and an eligible warehouse.
- Show one real SDK exposure and conversion event using the same stable identity.
- Verify an experiment draft in the Flagsmith dashboard; keep start/rollout separate.
- Capture an honest demo video and add the public repository/deployment links required by the organizers.

## Organizer details to confirm

The signed-in WeMakeDevs account was verified in Chrome. On 12 Nov 2026, the Flagsmith event's **Submit your project** link opened `/hackathons/flagsmith/submit`, which displayed **“No submissions for this one.”** The project cannot be submitted through the portal yet.

The overview currently displays Nov 26–29, 2026, but treat those dates as provisional until the organizers confirm them. Confirm the final schedule and submission deadline before planning around them.
