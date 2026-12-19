import { loadConfig } from '../src/config.ts';
import { runNight } from '../src/night-loop.ts';

const controller = new AbortController();
const shutdown = () => controller.abort();
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
try {
  await runNight({ config: loadConfig(), signal: controller.signal });
} finally {
  process.off('SIGINT', shutdown);
  process.off('SIGTERM', shutdown);
}
