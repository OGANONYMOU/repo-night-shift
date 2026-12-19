# Repo Night Shift plan

## Scope and sequence

1. Use the trusted sample target and work only inside the project. See [security](SECURITY.md) and [contribution rules](RULES.md).
2. Scaffold strict TypeScript for Node 22.18+, built-in type stripping and `node:test`. Keep CI offline for model calls. Run lint, typecheck and LCOV coverage (at least 80% on new code). Pin CI actions and disable install scripts.
3. Use `fixtures/sample-app` for tunable timing, shared-state and randomness failures. Keep the intentionally vulnerable lodash and minimist dependencies confined to the fixture.
4. Validate configuration, redact JSON Lines and console logs, restrict commands and environment, kill timed-out process groups, and save versioned state atomically. Refuse starts below 500 MB free. Limit output to 1 MB per command, logs to 50 MB per run and switch to counts only above 200 MB of state.
5. Analyze saved evidence and render the report as specified below. Compute all counts, classifications, scores and summary numbers in TypeScript.
6. Connect Collector and Triage as two Omega `agentStep` agents in one workflow with `defineWorkflow`, `toolStep` and `AgentWorkflowRunner`. Use local Ollama (`llama3.1:8b`) and a fake provider in tests. Save checkpoints with same-directory temporary writes, fsync and rename. See [architecture](ARCHITECTURE.md).
7. Complete `night-loop.ts`, hourly dependency checks, signals and a plug test. Preserve the deadline, `lastRunAt` and occurrence IDs across restarts; resume without double counting. No Omega CLI or worker.

Build previous-night comparison with Omega Memory, concurrent-run locking, stale temporary-file cleanup and additional parsers last if time permits.

## Test evidence

Parse the sample's flat Node TAP: name, pass/fail/skip, first failure message and reported file and line where supplied. Return `unsupported` for unparseable output. Never count unsupported output as a successful batch. Saved examples in `test/fixtures` come from the sample app's `npm test` with `FLAKE_RATE=0` and `1`, `npm outdated --json` and `npm audit --json`. Local path prefixes and blank-line whitespace are normalized.

Runs are passes + fails, excluding skips. Flake rate is fails / runs, unavailable at zero runs. Below five runs report **insufficient data**. Otherwise both outcomes mean **flaky**, failures only mean **consistently failing**, and passes only mean **stable**.

Hint from failure evidence: timeout or deadline → timing; leaks, leftovers or expected empty cart → shared state; ECONNRESET, ENOTFOUND or ECONNREFUSED → network; random, seed or unexpected generated value → randomness. Otherwise use unknown.

## Dependency ranking

Join npm outdated and audit JSON by package, including packages present in just one source. Use the package severity, not a sum over advisories.

| Severity | Points |
| --- | ---: |
| critical | 80 |
| high | 60 |
| moderate | 40 |
| low | 20 |
| info | 5 |
| none | 0 |

Add only the largest applicable version gap from current to latest: major 20, minor 10, patch 5, current 0. Cap the total at 100. Rank by descending score, then ascending package name.

Priority: 80–100 critical, 60–79 high, 40–59 medium, 1–39 low, 0 none. A failed or missing audit is **unavailable**, never evidence of safety. Label it in the report and severity column; score only the version gap. npm exit 1 with a valid findings payload is not an audit failure.

## Morning report

Escape dynamic Markdown and write `reports/morning-report.md` atomically in this order:

1. Header: run ID, UTC start time, hours run, batches done, resume count, status.
2. Plain-English summary: two or three fixed-template sentences with computed numbers.
3. Flaky tests table: test, runs, fails, flake rate, likely cause, first failure evidence (message and line). Follow with separate short lists for consistently failing tests and insufficient data.
4. Dependencies table: package, current, latest, severity, risk score, suggested action.
5. What changed since last night, or “First night for this target”.
6. Next steps: at most three bullets.
