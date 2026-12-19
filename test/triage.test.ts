import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import test from 'node:test';
import { analyzeFlakes } from '../src/analysis/flake.ts';
import { answers, explain, itemsFor } from '../src/triage.ts';

const failure = { name: 'refresh', status: 'fail' as const, message: 'deadline exceeded', line: 9, file: '/private/file' };
const good = { name: 'refresh', status: 'pass' as const };

test('Triage isolates evidence, persists answers and invalidates changed evidence only', async t => {
  const dir = mkdtempSync('state/answers-');
  t.after(() => rmSync(dir, { recursive: true }));
  const tests = analyzeFlakes([[failure], [good], [good], [good], [good]]);
  const consistently = analyzeFlakes(Array(5).fill([{ ...failure, name: 'cart' }]));
  const items = itemsFor([...tests, ...consistently, ...analyzeFlakes([[failure]])], []);
  assert.equal(items.length, 2);
  const calls: string[] = [];
  const ask = async (text: string) => {
    calls.push(text);
    return { likelyCause: 'Slow response', nextStep: 'Inspect the server' };
  };
  await explain(dir, items, ask);
  await explain(dir, items, ask);
  assert.equal(calls.length, 2);
  assert.deepEqual(JSON.parse(calls[0]!), { test: 'refresh', fails: 1, runs: 5, message: 'deadline exceeded', line: 9 });
  await explain(dir, itemsFor([{ ...tests[0]!, passes: 5 }, ...consistently], []), ask);
  assert.equal(calls.length, 3);
});

test('package triage rejects false currency claims in either cached field, not upgrade advice', async t => {
  const pkg = { name: 'minimist', current: '1.2.5', latest: '1.2.8', severity: 'critical' as const,
    score: 85, priority: 'critical' as const };
  const items = itemsFor([], [pkg]);
  for (const reply of [
    { likelyCause: 'The package has reached its latest version.', nextStep: 'No action needed.' },
    { likelyCause: 'Minimist is current.' },
    { nextStep: 'Already UP-TO-DATE.' },
    { likelyCause: 'The installed version is the latest.' },
    { nextStep: 'The package is up to date.' },
  ]) {
    const dir = mkdtempSync('state/claim-');
    t.after(() => rmSync(dir, { recursive: true }));
    await explain(dir, items, async () => reply);
    assert.deepEqual(answers(dir, items), [{ name: 'Package: minimist',
      nextStep: 'Review the update from installed version 1.2.5 to latest version 1.2.8.' }]);
  }
  const dir = mkdtempSync('state/advice-');
  t.after(() => rmSync(dir, { recursive: true }));
  const advice = { likelyCause: 'The current version is not up to date.', nextStep: 'Upgrade to the latest version.' };
  await explain(dir, items, async () => advice);
  assert.deepEqual(answers(dir, items), [{ name: 'Package: minimist', ...advice }]);
  const same = itemsFor([], [{ ...pkg, current: pkg.latest }]);
  await explain(dir, same, async () => ({ likelyCause: 'Minimist is current.' }));
  assert.equal(answers(dir, same)[0]?.likelyCause, 'Minimist is current.');
});
