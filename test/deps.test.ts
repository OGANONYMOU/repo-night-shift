import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { analyzeDependencies, priority, joinDependencies } from '../src/analysis/deps.ts';

const outdated = readFileSync('test/fixtures/outdated.json', 'utf8');
const audit = readFileSync('test/fixtures/audit.json', 'utf8');

test('join npm findings by package including audit-only entries', () => {
  const result = joinDependencies(outdated, audit);
  assert.equal(result.audit, 'available');
  assert.deepEqual(result.packages.map(row => [row.name, row.current, row.latest, row.severity]), [
    ['lodash', '4.17.20', '4.18.1', 'high'], ['minimist', '1.2.5', '1.2.8', 'critical'],
  ]);
  assert.equal(joinDependencies('{}', audit).packages.length, 2);
});

test('missing, incomplete or failed audits never imply safety', () => {
  for (const raw of [undefined, '', 'bad json', '{}', '{"error":"offline"}',
    '{"vulnerabilities":{"lodash":{"severity":"invalid"}}}', '{"vulnerabilities":[]}']) {
    const result = joinDependencies(outdated, raw);
    assert.equal(result.audit, 'unavailable');
    assert.ok(result.packages.every(row => row.severity === 'unavailable'));
  }
  assert.equal(joinDependencies(outdated, '{"vulnerabilities":{}}').packages[0]?.severity, 'none');
  assert.throws(() => joinDependencies('{"error":{}}', audit), /outdated/);
  assert.throws(() => joinDependencies('{"lodash":{}}', audit), /outdated/);
  const command = { stdout: audit, code: 1, timedOut: false, truncated: false };
  assert.equal(analyzeDependencies(outdated, command).audit, 'available');
  for (const failure of [{ timedOut: true }, { truncated: true }, { code: null }, { code: 2 }]) {
    assert.equal(analyzeDependencies(outdated, { ...command, ...failure }).audit, 'unavailable');
  }
});

test('rank real findings and distinguish gap-only scores', () => {
  const rows = analyzeDependencies(outdated, audit).packages;
  assert.deepEqual(rows.map(row => [row.name, row.score, row.priority]), [
    ['minimist', 85, 'critical'], ['lodash', 70, 'high'],
  ]);
  assert.deepEqual(analyzeDependencies(outdated).packages.map(row => row.score), [10, 5]);
  assert.deepEqual([0, 1, 39, 40, 59, 60, 79, 80, 100].map(priority),
    ['none', 'low', 'low', 'medium', 'medium', 'high', 'high', 'critical', 'critical']);
});

test('major, current, ties and audit-only findings', () => {
  const current = { current: '1.0.0', latest: '1.0.0' };
  const versions = JSON.stringify({ z: current, a: current, minimist: { ...current, latest: '2.0.0' } });
  const rows = analyzeDependencies(versions, audit).packages;
  assert.deepEqual(rows.map(row => [row.name, row.score]), [['minimist', 100], ['lodash', 60], ['a', 0], ['z', 0]]);
});
