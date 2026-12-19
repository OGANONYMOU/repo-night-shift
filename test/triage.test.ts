import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import test from 'node:test';
import { analyzeFlakes } from '../src/analysis/flake.ts';
import { explain, itemsFor } from '../src/triage.ts';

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
