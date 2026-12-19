# Architecture and recovery

The TypeScript loop owns scheduling. Omega runs one ordered graph per batch. TypeScript also owns parsing, scoring and report rendering; the model supplies only item-level prose. The monitor does not use an Omega worker or CLI.

```mermaid
flowchart TD
  Main["scripts/night.ts: config and signals"] --> Loop["night-loop.ts: start or resume"]
  State[("state/run.json")] <--> Loop
  Loop --> Runner["AgentWorkflowRunner.run or resume"]
  Runner <-->|"workflow.checkpointed / restore"| Checkpoint[("Batch checkpoint")]
  subgraph Graph["Omega workflow"]
    Input["inputStep: run ID"] --> Test["toolStep: test batch"]
    Test --> Npm["toolSteps: outdated and audit"]
    Npm --> Collector["Collector agentStep: evidence references"]
    Collector --> Triage["Triage agentStep: no command tools"]
    Triage --> Output["outputStep"]
  end
  Runner --> Input
  Test --> Evidence[("Saved command evidence")]
  Npm -->|"collect if due, otherwise reuse"| Evidence
  Evidence --> Analysis["TAP, flake and dependency analysis"]
  Analysis -->|"eligible items"| Triage
  Triage <-->|"one item per cache miss"| Ollama["Local Ollama"]
  Triage --> Cache[("Answers keyed by evidence")]
  Output --> Render["Markdown renderer"]
  Analysis -->|"measured facts"| Render
  Cache --> Render
  Render --> Report["reports/morning-report.md"]
  Render -->|"save progress, wait until next batch or deadline"| Loop
  Loop --> Log["JSON Lines and console"]
  Runner --> Log
```

## What happens in a batch

1. `src/workflow.ts` builds an `OmegaRuntime` with a `ToolRegistry` and `ProviderRegistry`. `src/agents.ts` defines the graph with `defineWorkflow`. The input identifies the run, not a command from a model.
2. `src/evidence.ts` maps the three tool names to fixed commands. `src/run-command.ts` executes them in the configured target. A saved result can be reused if the process died after the evidence write but before the checkpoint. The Collector returns a deterministic manifest; it needs no Ollama request.
3. Triage validates that manifest against the expected references. `src/analysis/` reads the current and earlier numbered batches, accepts complete flat Node TAP 13, and joins npm results by package. Unsupported TAP does not count as a pass. Five executed observations are required before assigning a stable, flaky or consistently failing classification. Skips do not enter the denominator. See [the scoring table](PLAN.md#dependency-ranking).
4. `src/triage.ts` selects flaky tests, consistently failing tests and packages with a positive score. A test prompt contains its name, failures, runs, first failure message and line. A package prompt contains its name, current and latest versions, and severity. The SHA-256 of this evidence identifies an answer within the run. Changing a count changes the key. No eligible item means no model call.
5. `OllamaChatProvider` uses the native local `/api/chat` endpoint. The adapter accepts short `CAUSE:` and `NEXT:` lines, partial answers and the earlier JSON format. A missing or unusable answer is logged and labelled in the report; it cannot change the counts. The renderer escapes Markdown and atomically replaces the report after each successful workflow.

## Two levels of recovery

| Location | Purpose |
| --- | --- |
| `state/run.json` | Active night: run ID, start time, schema version, schedule, claims and counters. |
| `state/runs/<id>/target.sha256` | Fingerprint of the resolved target path and test command. A mismatch prevents mixing evidence. It does not check the Git revision. |
| `state/runs/<id>/batches/<n>/checkpoint.json` | Omega execution snapshot for one numbered batch. |
| `state/runs/<id>/batches/<n>/{batch,outdated,audit}/run.json` | Saved command evidence. Dependency results live under the batch that collected them. |
| `state/runs/<id>/answers/` | Successful per-item answers, reused across batches and restarts. |
| `runs/<start-ISO>-<id>.log` | One JSON Lines log across restarts. |
| `state/runs/<id>/run.json` | Archived state after normal completion. |

**Night schedule.** `counts.deadline`, `counts.nextAt` and `counts.lastRunAt` are Unix milliseconds. `nextAt` is calculated after work finishes. The first dependency check is due immediately after the first test batch. Later batches check elapsed time against `DEP_CHECK_INTERVAL_MINUTES`. The interval settings themselves come from configuration, not the snapshot. The scheduler persists the due decision and claims each npm command before launch. If a claim survives without evidence, recovery reports that result as unavailable rather than launching the same check again.

**Workflow progress.** Following [Omega cookbook 39](https://github.com/future-agi/omega/blob/v1.0.1/examples/cookbook/39-crash-safe-workflow/index.mjs), the runner listens for `workflow.checkpointed`. `src/storage.ts` writes a same-directory temporary file, calls `fsync`, closes it and renames it. On restart, `runner.resume` continues from the checkpoint. A test interrupted before its evidence write may run again; aggregation counts a numbered batch at most once. This is not an exactly-once guarantee for arbitrary test side effects.

## Lifecycle and failure modes

- SIGINT and SIGTERM interrupt sleep and request a drain. The loop saves progress, logs `SHUTDOWN` and leaves the active state for a restart. SIGKILL cannot run cleanup. The deadline never moves to repay downtime.
- During a night, crashed commands and workflow failures get up to three retries after 1, 2 and 4 seconds. Exhaustion logs `STEP_FAILED`. A valid test failure or npm finding is evidence, not a crash. Heartbeats run every five minutes.
- `scripts/smoke.ts` runs a single workflow using `state/active-batch/` and a checkpoint directly under the run directory. `scripts/plug-test.ts` launches the real night entry point in a separate working directory and verifies recovery after SIGKILL.
- There is no concurrent-run lock or automated comparison with previous nights. See [operational limits](SECURITY.md) and [run instructions](../README.md#run-overnight).
