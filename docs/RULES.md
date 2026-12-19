# Contribution rules

## Protect an active night

- Use a separate checkout for development while monitoring. Do not change the target, install dependencies, launch another monitor, or modify an active run’s state, logs or report. Even the offline tests create temporary directories under `state/`, `runs/` and `reports/` in their working directory.
- Keep the original deadline and run ID on restart. Never infer a successful test or a clean audit from missing, partial or unrecognized output. Preserve compatibility with saved state or explicitly version the schema and test rejection or migration.
- Keep generated evidence, local configuration, coverage and caches out of commits. Only check in intentionally selected, sanitized samples under `test/fixtures/`.

## Implementation

- Use Node.js 22.18+, npm, ES modules and strict erasable TypeScript. Use explicit `.ts` imports. Keep functions small; avoid `any`, empty catches and embedded secrets.
- Get approval before adding dependencies. Pin exact versions and commit the appropriate lockfile. Keep intentionally vulnerable demo dependencies confined to `fixtures/sample-app`.
- Verify public exports against the installed `@future-agi/omega-core` or approved Omega SDK and the relevant cookbook. Never substitute `@omega/*`, internal package paths, the Omega CLI or a worker. Stop and name a required export if it is missing.
- Preserve the [security boundaries](SECURITY.md). Only fixed Collector operations may run target commands. Triage has no command tools. Do not let model output select paths, commands or scores.
- Compute counts, rankings, classifications and summary text in TypeScript. Request only item-specific causes and next steps. Keep the report useful without a model. Update [the plan](PLAN.md) and tests together if scoring or report semantics change.
- Use atomic writes for durable state and reports. Keep scheduling decisions and evidence replayable across a crash. Do not count one numbered batch twice.

## Verification

Write deterministic regression tests first. Use `node:test`, saved TAP/npm samples, a fake provider and an injected clock. Cover malformed input, unavailable evidence, interruption and restart as well as the normal path. Do not make CI depend on Ollama or a live registry audit.

Run these commands from an idle development checkout:

```sh
npm ci --ignore-scripts
npm run lint
npm run typecheck
npm test
npm run test:coverage
```

The root suite is expected to pass. The sample app deliberately fails intermittently and is not a substitute for the suite. Coverage generates `coverage/lcov.info`; the local check enforces at least 80% line coverage across included source files. Aim for at least 80% coverage on new code and no new bugs, vulnerabilities, security hotspots, code smells or duplicate blocks. A local pass is not a SonarQube Cloud gate result.

Use the [manual smoke and recovery checks](../README.md) on the trusted sample when integration behavior changes. Run them separately, never alongside an active night. Report which checks ran and any that remain unverified.

## CI and commits

- Pin GitHub Actions to full verified commit SHAs, record release versions in comments and use `npm ci --ignore-scripts`. Keep workflow permissions minimal and the Sonar token scoped to the scan step. Do not bypass checks or expose secrets to fork PRs.
- Keep changes scoped to one checked step. Review staged paths and whitespace, then commit locally as `type: concise functional change`. Do not push without explicit instruction. In the staged project workflow, wait for `next` between steps.
