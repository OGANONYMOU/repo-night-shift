# Security boundaries

The default target is the trusted sample at `fixtures/sample-app`. There is **no sandbox**. `npm test` can run arbitrary code in any target, including lifecycle hooks that write files or access the network. Only point this tool at repositories and test commands you trust.

The agents must not edit, install, commit or push in a target. Allow only the configured test command, `npm outdated --json` and `npm audit --json`. Use no shell in the wrapper, restrict the child environment and bound time and output. npm checks send dependency information to the configured registry.

Send only short sanitised excerpts to local Ollama. Never log credentials or full environments. Keep local secrets in ignored `.env`; Ollama requires no key. Pin direct dependencies and review lockfile changes. Report security problems privately to the maintainer, without including secrets.
