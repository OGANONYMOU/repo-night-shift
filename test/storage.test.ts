import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import test, { type TestContext } from 'node:test';
import { atomicWrite, readState, startRun, writeState } from '../src/storage.ts';

function folder(t: TestContext) {
  const dir = mkdtempSync('state/run-');
  t.after(() => rmSync(dir, { recursive: true }));
  return dir;
}

test('atomic replacement and cleanup after rename failure', t => {
  const dir = folder(t);
  const file = `${dir}/data`;
  atomicWrite(file, 'old');
  atomicWrite(file, 'new');
  assert.equal(readFileSync(file, 'utf8'), 'new');
  mkdirSync(`${dir}/blocked`);
  assert.throws(() => atomicWrite(`${dir}/blocked`, 'fail'));
  assert.deepEqual(readdirSync(dir).sort(), ['blocked', 'data']);
});

test('preflight refuses low space before writing anything', t => {
  const dir = folder(t);
  assert.throws(() => startRun(dir, () => 499999999), /500 MB/);
  assert.equal(readState(dir), undefined);
  const state = startRun(dir, () => 500000000);
  assert.deepEqual(readState(dir), state);
  assert.equal(state.schemaVersion, 1);
  assert.throws(() => startRun(dir, () => 500000000), /existing/);
});

test('reject corrupt or incompatible state without leaking contents', t => {
  const dir = folder(t);
  for (const bad of ['secret', '{"schemaVersion":2}', '{"schemaVersion":1}']) {
    writeFileSync(`${dir}/run.json`, bad);
    assert.throws(() => readState(dir), /^Error: Invalid run state/);
  }
});

test('nested state usage switches to counts only, preserving run metadata', t => {
  const dir = folder(t);
  const state = startRun(dir, () => 600000000);
  const batch = { ...state, counts: { passed: 5, failed: 1 }, output: { stdout: 'test', stderr: 'failure' } };
  writeState(batch, dir);
  assert.deepEqual(readState(dir), batch);
  mkdirSync(`${dir}/nested`);
  const file = `${dir}/nested/output`;
  writeFileSync(file, '');
  truncateSync(file, 200000001);
  writeState(batch, dir);
  assert.deepEqual(readState(dir), { ...state, counts: batch.counts });
});
