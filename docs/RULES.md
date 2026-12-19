# Contribution rules

- Node 22.18+, npm, strict erasable TypeScript and ES modules. Pin exact versions and commit the lockfile.
- Use only approved `@future-agi` Omega packages. Never install `@omega/*`. Verify public APIs against the upstream cookbooks; stop on missing exports.
- Keep agents read-only toward trusted targets. Never give the model command authority.
- Calculate facts and scores in TypeScript. Limit generated prose to likely causes and next steps.
- Write deterministic tests first. Use small functions, no `any`, no empty catches and no embedded secrets.
- Require lint, type checks, tests and the SonarQube Cloud gate: at least 80% new-code coverage, no new bugs, vulnerabilities, hotspots, smells or duplicate blocks.
- Commit each checked step locally as `type: concise functional change`. Do not push. Wait for `next` between steps.
