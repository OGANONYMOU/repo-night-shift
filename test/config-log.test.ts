import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { loadConfig, parseConfig } from '../src/config.ts';
import { createLogger } from '../src/logger.ts';
import { redact } from '../src/security/redact.ts';

test('missing settings use defaults; file is overridden by environment', t => {
  const dir = mkdtempSync('state/config-');
  t.after(() => rmSync(dir, { recursive: true }));
  assert.equal(loadConfig(`${dir}/missing`, {}).RUN_DURATION_HOURS, 6.5);
  writeFileSync(`${dir}/settings`, 'TEST_TIMEOUT_SECONDS=8\nLOG_LEVEL=debug');
  const config = loadConfig(`${dir}/settings`, { LOG_LEVEL: 'warn' });
  assert.equal(config.TEST_TIMEOUT_SECONDS, 8);
  assert.equal(config.LOG_LEVEL, 'warn');
  assert.equal(config.TEST_COMMAND, 'npm test');
});

test('invalid and empty settings name only the offending field', () => {
  for (const [key, value] of Object.entries({ MODEL_NAME: '', MODEL_PROVIDER: 'remote',
    MODEL_API_KEY: 'private', TARGET_REPO_PATH: 'missing-folder', TEST_COMMAND: 'npm test; env',
    RUN_DURATION_HOURS: '0', BATCH_INTERVAL_SECONDS: 'NaN', DEP_CHECK_INTERVAL_MINUTES: '-1',
    TEST_TIMEOUT_SECONDS: '999999999', LOG_LEVEL: 'verbose' })) {
    assert.throws(() => parseConfig({ [key]: value }), (error: Error) =>
      error.message.includes(key) && (!value || !error.message.includes(value)));
  }
});

test('redaction covers credentials, environment literals and emails in both sinks', t => {
  const dir = mkdtempSync('runs/log-');
  t.after(() => rmSync(dir, { recursive: true }));
  const lines: string[] = [];
  const logger = createLogger('abc', dir, line => lines.push(line), { OTHER_KEY: 's.*x', X_TOKEN: 'abc123' });
  logger.log('info', 'ok s.*x abc123 Bearer hidden a@example.com api_key=private token: unknown\nnext');
  const raw = readFileSync(logger.path, 'utf8');
  assert.equal(raw.trim().split('\n').length, 1);
  assert.match(logger.path, /T.*Z-abc\.log$/);
  assert.ok(lines[0]?.includes(JSON.parse(raw).message));
  assert.doesNotMatch(raw + lines[0], /s\.\*x|abc123|hidden|example|private|unknown/);
  assert.equal(redact('ghp_abcdefghijk sk-secretkey'), '[REDACTED] [REDACTED]');
  truncateSync(logger.path, 50_000_000 - 1);
  logger.log('warn', 'overflow');
  assert.equal(statSync(logger.path).size, 49_999_999);
  assert.equal(lines.length, 2);
  assert.throws(() => createLogger('../bad', dir));
});
