# Uvibe Frontend — Agent Instructions

## Scope and ownership

- Work in the dedicated frontend workspace. Before editing, verify the repository, branch, working tree, and applicable instructions. Preserve existing user changes.
- The owner approves scope, architecture changes, and residual risks. The orchestration agent defines the task and acceptance criteria and reviews the evidence. The execution agent implements the approved scope, runs verification, and reports results and blockers.
- Verify the target and impact before any destructive action. Obtain explicit owner approval before proceeding. Keep pushes, deployments, and live provider tests within explicitly authorized scope.

## Implementation

- Use the repository toolchain and lockfile. Prefer project-local dependencies and scripts. Add a dependency only for a concrete need that the existing stack does not meet.
- Keep Next.js route composition in `src/app` and feature-specific logic, contracts, and adapters in `src/features`. Extract to `shared` when multiple features have a demonstrated need. Avoid speculative abstractions and unused layers.
- Integrate with the backend through its verified HTTP contract. Validate responses at the adapter boundary. Keep provider-specific behavior in the backend. Verify the available authentication and ownership controls before relying on them or exposing conversion endpoints.
- Keep credentials, source URLs, and idempotency keys out of logs. When changing asynchronous flows, handle relevant failure, duplicate submission, retry, and cleanup cases. If a missing prerequisite blocks a check, report the blocker and continue independent in-scope work.

## Verification and handoff

- Run the applicable lint, typecheck, build, and tests. Verify changed behavior through its normal entry point and cover the failure cases introduced or affected by the change.
- Report the exact commands, outcomes, changed paths, and material gaps. Label simulated HTTP checks as controlled verification and distinguish them from live integration evidence.

## Documentation

- Maintain this file as the sole agent operating guide. Keep routine rationale, test evidence, and handoffs in the task conversation or existing checks.
- Prohibit redundant explanatory Markdown, theory guides, extensive diagrams, and filler summaries. Any additional persistent documentation requires a demonstrated need and explicit owner approval.
