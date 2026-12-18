# Sentinel contributor guidance

## Project

Sentinel is a ChainShift hackathon project for AI-assisted purchasing. Agents propose payments. A smart account enforces the user’s mandate, including allowed payees, per-payment caps, payment counts, and expiry. Treat the web experience as a production product and keep payment enforcement at the contract boundary.

## Repository and stack

- [`README.md`](README.md) is the repository entry point.
- [`docs/README.md`](docs/README.md) explains the project and links to the pitch deck at `docs/Ash_Sentinel.pdf`. Read it before changing the project scope or payment model.
- [`apps/web`](apps/web) is the Next.js App Router application. It uses TypeScript and React. The Workflow SDK is configured in `next.config.ts`.
- [`packages/engine`](packages/engine) is the workspace package for agent, workflow, and Slack dependencies. Use its manifest for the Vercel AI SDK, Workflow SDK, and Chat SDK with the Slack adapter.
- Use npm from the repository root. Follow the [local development instructions](README.md#local-development) for the app and environment setup.

## Working agreement

1. **Understand the task before editing.** Read the relevant files and callers. State assumptions that affect behavior. When plausible interpretations would lead to materially different results, explain the tradeoff and ask if the repository cannot settle it. Use judgment for trivial, reversible choices.
2. **Use the smallest complete solution.** Follow the Ponytail approach. Reuse an existing project pattern first, then a platform or standard-library feature, then an installed dependency. Add abstractions, settings, and dependencies only when the current task needs them. Preserve readability, validation, accessibility, and error handling that prevents data loss.
3. **Keep the diff scoped.** Match surrounding conventions, preserve existing callers and data, and remove unused code introduced by your change. Leave unrelated cleanup for a separate task. For a shared bug, inspect its callers and fix the shared cause.
4. **Define and verify success.** For multi-step work, pair each step with a concrete check. Exercise the normal entry point and any changed failure path. Reproduce a bug with a focused regression test when existing coverage misses it. For refactors, compare behavior before and after. Report what passed and what remains unverified.

## Production standards

- Make recurring mistakes hard to repeat. First consider whether a clearer API, type, or module boundary can prevent the invalid state. If the rule is still mechanical, enforce it with an existing lint, type, test, or CI check and give a clear failure message. Use prose for decisions that need judgment. Comments should explain intent the code cannot express.
- For user-facing changes, verify the affected flow at desktop and mobile widths. Check keyboard access and any loading, empty, error, or success states the flow exposes. Describe the observed behavior when reporting verification.
- For payment changes, verify that disallowed payees, exceeded caps or counts, and expired mandates are rejected by the contract even if the UI or agent approves the request. Keep credentials and signing keys out of source control.

## Commits

Write each commit message as one short, imperative line, such as `Add contributor guidance`.
