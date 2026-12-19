# Security boundaries

## Only monitor trusted repositories

The default target is the trusted sample at `fixtures/sample-app`. **There is no sandbox.** The monitor does not install, edit, commit or push in a target, but `npm test` can execute arbitrary code, including lifecycle hooks. A test can change files, open network connections, spawn processes or access anything readable by your account. `npm ci --ignore-scripts` during setup does not disable later test scripts.

Before changing `TARGET_REPO_PATH` or `TEST_COMMAND`, review the checkout, scripts, dependencies and configuration. Do not point the monitor at an unreviewed pull request. Use a low-privilege account and avoid production credentials or sensitive data. The sample’s pinned lodash and minimist versions are intentionally vulnerable; do not reuse them in production.

## What the wrapper enforces

- Only the configured test command (default `npm test`), `npm outdated --json` and `npm audit --json` are accepted. The workflow chooses fixed operations; a model cannot supply an executable, arguments or a working directory.
- The wrapper resolves the target directory and invokes `spawn` with `shell: false`. A trusted `PATH` is still essential. npm can invoke a shell internally for package scripts.
- Only `PATH`, `HOME` and `NODE_ENV` are forwarded to commands. This limits inherited secrets but does **not** hide files under `HOME`, Git credentials, npm configuration, or the target’s own environment files.
- The command timeout defaults to 300 seconds. The wrapper kills the POSIX process group on timeout. A separately detached process may survive. Output caps limit storage, not the CPU, memory or network use of a test.

## Data leaving the process

| Destination | Data and controls |
| --- | --- |
| Configured npm registry | Outdated and audit checks send dependency information. Confirm registry policy before monitoring private packages. Missing audit evidence means unavailable, not safe. |
| Local Ollama | The native endpoint at `http://localhost:11434/api/chat` receives one redacted item at a time, not the entire log or raw TAP stream. Use a trusted local server and leave `MODEL_API_KEY` empty. |
| SonarQube Cloud | CI scans project sources and tests and imports LCOV. Keep `SONAR_TOKEN` in GitHub Actions secrets, not `.env` or source files. Fork PRs skip the scan step. |

Treat test names, error text, package metadata and generated prose as untrusted input. Triage has no command tools. Model output is advisory and Markdown-escaped, not executed. Review every proposed action independently.

## Local evidence and retention

Keep `.env` private. The logger masks known credential patterns, Bearer values, email addresses and values of environment variables ending in `_KEY` or `_TOKEN`. A model parse failure can log up to 200 redacted characters. Pattern matching is not a guarantee: **saved command stdout can contain unredacted data**. Checkpoints, evidence, cached answers, temporary files, logs and reports are not encrypted by the monitor.

| Guard | Behavior |
| --- | --- |
| Less than 500 MB free | Refuse to start a new run. This does not reserve space for the rest of the night. |
| 1 MB per command | Combined saved stdout and stderr limit. Truncated evidence is not treated as a complete result. |
| 50 MB per run log | Stop appending records that would exceed the cap; console output continues. |
| 200 MB of state | Omit full command output when saving it would exceed the threshold. Counts and metadata can still grow. |

Keep generated files out of Git and review any excerpt before sharing it. Do not edit, move or clean up `state/`, `runs/` or `reports/` while a monitor is active. Once it has finished, retain only what your team needs. Do not discard active state if you intend to resume. A plug test retains its own evidence under `state/plug-*`.

## Reporting a security problem

Contact the maintainer privately with the affected revision, a minimal reproduction using synthetic data, the observed impact and any mitigation. Do not post credentials, unfiltered evidence, private package names or entire logs in a public issue. If a secret was exposed, revoke or rotate it before sharing a sanitized example.
