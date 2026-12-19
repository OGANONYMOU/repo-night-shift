# Repo Night Shift

An overnight repository health monitor for the WeMakeDevs Night Shift hackathon. Repeated tests reveal intermittent failures a single CI run can miss. The planned morning report combines that evidence with hourly dependency checks.

## Development (Step 2)

Use Node.js 22.18+ and npm. Run `npm ci`, `npm run lint`, `npm run typecheck`, `npm test` and `npm run test:coverage`. Coverage goes to `coverage/lcov.info`. Tests use an offline Omega provider; no Ollama server or API key is needed.

The sample target and runtime commands are not implemented yet. The planned live model is local Ollama `llama3.1:8b`. See `.env.example` for defaults.

## CI setup

Set GitHub repository variables `SONAR_ORGANIZATION` and `SONAR_PROJECT_KEY` and secret `SONAR_TOKEN`. Pushes to main and same-repository PRs targeting main wait for the Cloud gate. Fork PRs run local checks without exposing credentials.

## Design

See [architecture](docs/ARCHITECTURE.md), [security](docs/SECURITY.md) and [rules](docs/RULES.md). Overnight and recovery instructions will follow the implementation.

Built with Tirion as the main coding tool, agents on Omega, quality checked by SonarQube Cloud (remote gate pending setup).

Future work: safe upgrades on a separate branch and a payment API change watcher.
