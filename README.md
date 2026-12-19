# Repo Night Shift

Repo Night Shift repeats a trusted repository’s tests overnight, checks npm dependencies hourly, and writes a Markdown report for the morning. It runs locally and does not apply fixes, commit, or push.

## Evidence

Run `0f7ec29a` completed **184 batches** on December 19, 2026, from **12:06:47 to 18:36:47 UTC**. The [morning report](evidence/morning-report.md) shows the results for all three flaky tests and both dependencies. The [full JSON Lines log](evidence/night-run-0f7ec29a.log) records one Triage error and a retry on batch 6, with no `STEP_FAILED` or `RESUMED` events.

The separate six-minute **plug test passed all eight checks**. After SIGKILL at 90 seconds, it resumed once with the same run ID, log and deadline, counted 19 batches without duplicates and produced a valid report.

The run’s report preserves the unedited output of a local 3B model, apart from local path redactions. The package contradiction guard was added after this run.

## Why a team keeps it running

A green CI run tells you a test passed once. It cannot tell you that the same test failed three times in the next ten runs. Repeating tests against an unchanged checkout gives the team a failure rate, the first error and its location. The morning handoff separates intermittent failures from tests that fail every time and ranks dependency issues for review.

TypeScript computes the numbers. Two Omega agents collect and triage the evidence. Local Ollama suggests a cause and next step for each issue. If the model is unavailable, the measurements still appear.

## Setup

Use Node.js **22.18+**, npm and a POSIX host (macOS or Linux). Allow at least **500 MB free** to start a run. Dependency checks need npm registry access. Model text needs local Ollama, not a cloud API key.

From the project root, with no monitor running:

```sh
npm ci --ignore-scripts
npm --prefix fixtures/sample-app ci --ignore-scripts
ollama pull llama3.2:3b
```

If Ollama is not already running, start `ollama serve` in another terminal before pulling the model. The trusted sample at `fixtures/sample-app` intentionally has three intermittent tests and two vulnerable dependencies. A failing fixture test is expected; the monitor’s own tests are separate.

For a quick check, run `npm run smoke`. It runs one batch, both npm checks and Triage, then writes `reports/morning-report.md`. One batch is insufficient to classify a test as flaky. Missing requested model text gives the smoke command a nonzero exit even if the report was written.

## Run overnight

```sh
npm run night
```

The default run lasts **6.5 hours**, with a two-minute pause after each batch. Dependency checks run after the first test batch and at the first eligible batch at least an hour after the previous check. On macOS, `caffeinate -i` prevents idle sleep, not lid-close sleep. Keep the checkout unchanged and run only one monitor at a time.

- **Follow progress:** `runs/<ISO-timestamp>-<run-id>.log` contains JSON Lines, including a heartbeat every five minutes. The report updates after each completed workflow.
- **Stop:** press Ctrl-C or send SIGTERM. Let the current step drain and wait for `SHUTDOWN` before restarting.
- **Resume:** rerun `npm run night` with the same target, command and settings. The loop reuses the run ID, log and **original deadline**. Downtime counts toward the night. Look for `RESUMED` in the log.
- **After completion:** `state/run.json` moves to `state/runs/<run-id>/run.json`. The next night starts fresh. Save the report before another night or smoke run if you want to keep it.

## Test crash recovery

Run `npm run plug-test` separately from a real night. The drill monitors the trusted sample for six minutes with ten-second pauses. It sends SIGKILL to its child after 90 seconds, restarts it and prints pass/fail checks for the run ID, deadline, log, resume count, unique batches and report. Its working directory is printed at startup and retained under `state/plug-*`.

## Sample morning report

This excerpt shows the summary and one item from a completed recovery drill. Model suggestions are hypotheses, not verified fixes.

> Across 19 batches, 3 tests were tracked: 3 flaky tests and 0 consistently failing tests. The dependency check listed 2 packages for review.
>
> **Test: shared state: cart starts empty**
>
> **Likely cause (model):** The test is failing due to a non-empty cart in the shared state, which is unexpected.
>
> **Next:** Inspect the code where the cart is initialized and updated to verify that it is being set to an empty state.

The full report includes run metadata, test evidence, dependency scores and up to three next steps. A test needs five non-skipped observations before classification. Its failure rate is `fails / (passes + fails)`. **Audit unavailable** means the score uses only the version gap, not that the package is safe. See [scoring and report rules](docs/PLAN.md).

## Configuration

Defaults work without `.env`. To override them, copy `.env.example` to `.env` in the project root and edit it. Exported shell variables take precedence. Start commands from the project root so relative paths resolve correctly.

| Variable | Default | Meaning |
| --- | --- | --- |
| `MODEL_PROVIDER` | `ollama` | Only local Ollama is supported. |
| `MODEL_NAME` | `llama3.2:3b` | Installed Ollama model tag. |
| `MODEL_API_KEY` | Empty | Must remain empty. |
| `TARGET_REPO_PATH` | `./fixtures/sample-app` | Existing, trusted target directory. |
| `TEST_COMMAND` | `npm test` | Executable and plain arguments; no shell quoting, pipes or redirects. Must emit flat Node TAP 13. |
| `RUN_DURATION_HOURS` | `6.5` | Duration of a new night, not an extension on resume. |
| `BATCH_INTERVAL_SECONDS` | `120` | Pause after a batch, not start-to-start cadence. |
| `DEP_CHECK_INTERVAL_MINUTES` | `60` | Minimum interval between dependency checks. |
| `TEST_TIMEOUT_SECONDS` | `300` | Timeout per test or npm command. |
| `LOG_LEVEL` | `info` | Workflow verbosity: `debug`, `info`, `warn` or `error`. Night lifecycle events use `info`. |

The active state stores the deadline, next batch time and last dependency check time, **not** the two interval settings. Keep the same environment when resuming.

For direct fixture experiments only, `FLAKE_RATE=0 npm test` inside `fixtures/sample-app` forces passes; `FLAKE_RATE=1 npm test` forces failures. The default is `0.3` per test. The monitor does not forward this variable to target commands.

## Security limits

**There is no sandbox.** Test scripts can execute arbitrary code with your account’s permissions. Review the target and its npm scripts first. The wrapper restricts commands, environment, runtime and saved output, but cannot make untrusted code safe. npm sends dependency information to the configured registry. Treat local evidence, logs and reports as private. Read [security boundaries](docs/SECURITY.md) before changing targets.

## Development and quality checks

When no monitor is active, run `npm run lint`, `npm run typecheck`, `npm test` and `npm run test:coverage`. Coverage goes to `coverage/lcov.info`. Automated tests use offline providers and saved samples. CI uses the `SONAR_TOKEN` GitHub secret and project settings in `sonar-project.properties`; keep Automatic Analysis off when scanning from CI.

Built with Tirion as the main coding tool, agents on Omega, quality checked by SonarQube Cloud

See the [architecture and recovery diagram](docs/ARCHITECTURE.md) and [contribution rules](docs/RULES.md).

## Next steps

- Compare successive nights for the same target. The current “First night for this target” fallback does not establish that there was no earlier run.
- Add a concurrent-run lock and stale temporary-file cleanup.
- Support additional test output formats without guessing at unrecognized results.
