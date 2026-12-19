# Repo Night Shift

An overnight repository health monitor for the WeMakeDevs Night Shift hackathon. Repeated tests reveal intermittent failures a single CI run can miss. The morning report combines that evidence with hourly dependency checks.

## Development

Use Node.js 22.18+ and npm. Run `npm ci`, `npm run lint`, `npm run typecheck`, `npm test` and `npm run test:coverage`. Coverage goes to `coverage/lcov.info`. Tests use an offline Omega provider; no Ollama server or API key is needed.

## Trusted sample target

Run `cd fixtures/sample-app`, `npm ci`, then `npm test` for TAP output. Each of three simulated faults independently triggers with probability `FLAKE_RATE` (default `0.3`). Use `FLAKE_RATE=0 npm test` for all passes or `FLAKE_RATE=1 npm test` to see all failure messages. The sample intentionally pins vulnerable packages for `npm outdated` and `npm audit`; do not use them in production.

## Single-batch smoke test

With the trusted fixture installed, start local Ollama with `llama3.2:3b` available, then run `npm run smoke` from the project root. Node loads `.env` when present; shell variables take precedence. See `.env.example` for defaults. This manual command runs the configured test command once, then `npm outdated --json` and `npm audit --json` (registry access required). It uses Ollama's local `/api/chat` endpoint without a key. Automated tests inject an offline provider and saved command results instead.

Evidence and Omega checkpoints live in `state/runs/<run-id>/`, logs in `runs/`, and the report in `reports/morning-report.md`. After an interruption, rerun the same command with the same target and configuration to resume. A completed run clears the active pointer, so the next invocation starts fresh. Do not start concurrent runs. If Triage cannot obtain valid short model text, the report still contains the measured results and labels the missing text; the smoke command exits nonzero. One batch is insufficient to classify a test as flaky.

## Overnight run and recovery

Run `npm run night` from the project root. The defaults are 6.5 hours, a 120-second pause between batches and hourly dependency checks. On macOS the launcher uses `caffeinate -i` to prevent idle sleep. It does not prevent lid-close sleep. Allow at least 500 MB free space. Do not run two monitors at once.

The loop saves its original deadline and hourly check time in `state/run.json`. SIGINT or SIGTERM drains the current step and logs `SHUTDOWN`. Run the same command again to resume with the original target, log and deadline. A completed night moves its state to `state/runs/<run-id>/run.json`. Each numbered batch has its own Omega checkpoint. Failed steps retry after 1, 2 and 4 seconds. A dependency command interrupted after it was claimed but before its results were saved is marked unavailable rather than run twice.

The report updates after each batch. Only flaky or consistently failing tests and packages with positive risk scores get model requests. Each request contains one item's evidence; unchanged answers are reused from the run's `answers/` directory. Summary numbers are always computed locally.

`npm run plug-test` runs a six-minute recovery drill against the installed trusted fixture and local Ollama. It kills the child after 90 seconds, restarts it, and checks the log, saved batches and report. Its separate `state/plug-*` working directory is printed at startup and retained for inspection.

## CI setup

Set the GitHub Actions secret `SONAR_TOKEN`. CI reads the organization and project key from `sonar-project.properties`. Keep Automatic Analysis off. Pushes to main and same-repository PRs targeting main wait for the Cloud gate. Fork PRs run local checks without exposing credentials.

## Design

See [architecture](docs/ARCHITECTURE.md), [security](docs/SECURITY.md) and [rules](docs/RULES.md). See [the plan](docs/PLAN.md) for scoring and reporting rules.

Built with Tirion as the main coding tool, agents on Omega, and SonarQube Cloud analysis configured in CI.

Future work: safe upgrades on a separate branch and a payment API change watcher.
