import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import test, { type TestContext } from 'node:test';
import { parseConfig } from '../src/config.ts';
import { runCommand, allowedCommands } from '../src/run-command.ts';

function target(t: TestContext, script: string, timeout = '5') {
  const dir = mkdtempSync('state/target-');
  t.after(() => rmSync(dir, { recursive: true }));
  writeFileSync(`${dir}/test.cjs`, script);
  return parseConfig({ TARGET_REPO_PATH: dir, TEST_COMMAND: 'node test.cjs', TEST_TIMEOUT_SECONDS: timeout });
}

test('only exact configured commands run, in the target with minimal env', async t => {
  const config = target(t, 'console.log(JSON.stringify([process.cwd(), Object.keys(process.env)]))');
  assert.deepEqual(allowedCommands(parseConfig()), ['npm test', 'npm outdated --json', 'npm audit --json']);
  for (const cmd of ['npm test', 'node test.cjs; env', 'npm audit fix', 'npm outdated']) {
    await assert.rejects(runCommand(config, cmd), /not allowed/);
  }
  const result = await runCommand(config, config.TEST_COMMAND);
  assert.equal(result.code, 0);
  const [cwd, keys] = JSON.parse(result.stdout);
  assert.equal(cwd, config.TARGET_REPO_PATH);
  // macOS adds this encoding marker during process startup.
  if (process.platform === 'darwin' && keys.includes('__CF_USER_TEXT_ENCODING')) {
    keys.splice(keys.indexOf('__CF_USER_TEXT_ENCODING'), 1);
  }
  assert.deepEqual(keys.sort(), ['HOME', 'NODE_ENV', 'PATH']);
});

test('combined output bounded while draining both streams and retaining counts', async t => {
  const config = target(t, `process.stdout.write('x'.repeat(800000));
    process.stderr.write('y'.repeat(800000)); process.exitCode = 1;`);
  const result = await runCommand(config, config.TEST_COMMAND);
  assert.equal(result.code, 1);
  assert.equal(result.stdoutBytes + result.stderrBytes, 1600000);
  assert.equal(Buffer.byteLength(result.stdout + result.stderr), 1000000);
  assert.equal(result.truncated, true);
});

test('timeout kills grandchildren holding output pipes', { timeout: 5000 }, async t => {
  const config = target(t, `require('node:child_process').spawn(process.execPath,
    ['-e', 'setTimeout(()=>console.log("survived"), 3000)'], {stdio:'inherit'});
    console.log('started');`, '1');
  const result = await runCommand(config, config.TEST_COMMAND);
  assert.equal(result.timedOut, true);
  assert.equal(result.stdout.trim(), 'started');
});
