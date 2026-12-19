import { loadConfig } from '../src/config.ts';
import { runBatch } from '../src/workflow.ts';

const result = await runBatch({ config: loadConfig() });
console.log(`Run ${result.runId}: ${result.status}. See reports/morning-report.md`);
if (!result.modelText) {
  console.error('Missing model text. Check local Ollama and MODEL_NAME.');
  process.exitCode = 1;
}
