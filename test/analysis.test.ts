import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseTap, type Outcome } from '../src/analysis/test-results.ts';
import { analyzeFlakes, causeHint } from '../src/analysis/flake.ts';

const pass = readFileSync('test/fixtures/pass.tap', 'utf8');
const fail = readFileSync('test/fixtures/fail.tap', 'utf8');
function outcomes(text: string): Outcome[] {
  const result = parseTap(text);
  assert.notEqual(result, 'unsupported');
  assert.ok(Array.isArray(result));
  return result;
}

test('real Node TAP: read first error line and reported test location, not stack frames', () => {
  const failures = outcomes(fail);
  assert.deepEqual(failures.map(row => row.message), ['timed out waiting for session refresh',
    'expected empty cart', 'unexpected generated value']);
  assert.deepEqual(failures.map(row => row.line), [9, 15, 20]);
  assert.match(failures[0]!.file!, /app.test.js$/);
  assert.deepEqual(outcomes(pass).map(row => row.name), failures.map(row => row.name));
  assert.equal(outcomes('TAP version 13\r\nok 1 - slow # SKIP offline\r\n1..1')[0]?.status, 'skip');
});

test('reject partial, misleading, inconsistent and unknown output', () => {
  for (const text of ['', 'ok 1 - fake', 'TAP version 13\nnoise\n1..1', fail.split('1..3')[0]!,
    pass.replace('ok 2', 'ok 3'), pass.replace('1..3', '1..4'), pass.replace('# pass 3', '# pass 0'),
    fail.replace('  ...', 'missing'), pass + 'Bail out!']) assert.equal(parseTap(text), 'unsupported');
});

test('only executed cases count toward five runs; preserve first evidence', () => {
  const good = outcomes(pass);
  const bad = outcomes(fail);
  const skip: Outcome = { name: good[0]!.name, status: 'skip' };
  const rows = analyzeFlakes([good, bad, good, good, good, [skip]]);
  assert.deepEqual(rows.map(row => row.cause), ['timing', 'shared state', 'randomness']);
  assert.equal(rows[0]?.rate, 0.2);
  assert.equal(rows[0]?.classification, 'flaky');
  assert.equal(analyzeFlakes([bad, bad, good, good, [skip]])[0]?.classification, 'insufficient data');
  assert.equal(analyzeFlakes(Array(5).fill(bad))[0]?.classification, 'consistently failing');
  assert.equal(analyzeFlakes(Array(5).fill(good))[0]?.classification, 'stable');
  assert.equal(analyzeFlakes([[skip]])[0]?.rate, null);
});

test('cause hints use failure evidence only', () => {
  for (const code of ['ECONNRESET', 'ENOTFOUND', 'ECONNREFUSED']) assert.equal(causeHint(code), 'network');
  assert.equal(causeHint('deadline exceeded'), 'timing');
  assert.equal(causeHint('unexpected leftover value'), 'shared state');
  assert.equal(causeHint('seed 123'), 'randomness');
  assert.equal(causeHint('assertion failed'), 'unknown');
});
