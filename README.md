# Repo Night Shift

An overnight repository health monitor for the WeMakeDevs Night Shift hackathon. Repeated tests reveal intermittent failures a single CI run can miss. The planned morning report combines that evidence with hourly dependency checks.

## Development

Use Node.js 22.18+ and npm. Run `npm ci`, `npm run lint`, `npm run typecheck`, `npm test` and `npm run test:coverage`. Coverage goes to `coverage/lcov.info`. Tests use an offline Omega provider; no Ollama server or API key is needed.

## Trusted sample target

Run `cd fixtures/sample-app`, `npm ci`, then `npm test` for TAP output. Each of three simulated faults independently triggers with probability `FLAKE_RATE` (default `0.3`). Use `FLAKE_RATE=0 npm test` for all passes or `FLAKE_RATE=1 npm test` to see all failure messages. The sample intentionally pins vulnerable packages for `npm outdated` and `npm audit`; do not use them in production.

The night loop is not implemented yet. The planned live model is local Ollama `llama3.1:8b`. See `.env.example` for defaults.

## CI setup

Set the GitHub Actions secret `SONAR_TOKEN`. CI reads the organization and project key from `sonar-project.properties`. Keep Automatic Analysis off. Pushes to main and same-repository PRs targeting main wait for the Cloud gate. Fork PRs run local checks without exposing credentials.

## Design

See [architecture](docs/ARCHITECTURE.md), [security](docs/SECURITY.md) and [rules](docs/RULES.md). Overnight and recovery instructions will follow the implementation.

Built with Tirion as the main coding tool, agents on Omega, and SonarQube Cloud analysis configured in CI.

Future work: safe upgrades on a separate branch and a payment API change watcher.
