# Planned architecture

```mermaid
flowchart LR
  Loop[TypeScript night loop] --> Collector
  Collector --> State[Saved evidence and checkpoints]
  State --> Triage
  Triage --> Report[Morning report]
  Triage -. optional .-> Memory[Omega Memory]
  Collector --> Logs[JSON Lines]
  Triage --> Logs
```

Use two `agentStep` agents in one `defineWorkflow` with `toolStep` and `AgentWorkflowRunner` from `@future-agi/omega-core`. No SDK, CLI or worker is needed. `OllamaChatProvider` uses the native local `/api/chat` endpoint. Tests use `scriptedModel` from core's testing export.

Follow [cookbook 39](https://github.com/future-agi/omega/blob/v1.0.1/examples/cookbook/39-crash-safe-workflow/index.mjs): save `workflow.checkpointed` events under `state/` by temporary write and rename. Resume the first unfinished test batch, dependency check or triage step without double counting. Apply [cookbook 41](https://github.com/future-agi/omega/blob/v1.0.1/examples/cookbook/41-nightly-scheduled-agent/index.mjs) scheduling ideas in `night-loop.ts`: preserve the deadline, `lastRunAt` and occurrence IDs across restarts.

Prioritise recovery, signals, hourly checks, logs, reporting and the plug test before previous-night comparisons, locking, stale temp cleanup or extra parsers.
