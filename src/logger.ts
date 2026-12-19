import { appendFileSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { levels, type Level } from './config.ts';
import { redact } from './security/redact.ts';

export function createLogger(runId: string, directory = 'runs', print = console.log,
  env = process.env, minimum: Level = 'info', startedAt = new Date()) {
  if (!/^[\w-]+$/.test(runId)) throw new Error('Invalid run ID');
  mkdirSync(directory, { recursive: true });
  const path = join(directory, `${startedAt.toISOString()}-${runId}.log`);
  function log(level: Level, text: string) {
    if (levels.indexOf(level) < levels.indexOf(minimum)) return;
    const timestamp = new Date().toISOString();
    const message = redact(text, env).replace(/[\r\n]+/g, ' ');
    const line = JSON.stringify({ timestamp, level, runId, message }) + '\n';
    const size = statSync(path, { throwIfNoEntry: false })?.size ?? 0;
    if (size + Buffer.byteLength(line) <= 50_000_000) appendFileSync(path, line, { mode: 0o600 });
    print(`${timestamp} [${level}] ${message}`);
  }
  return { path, log };
}
