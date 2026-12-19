import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import test from 'node:test';
import { analyzeDependencies } from '../src/analysis/deps.ts';
import { analyzeFlakes } from '../src/analysis/flake.ts';
import { parseTap } from '../src/analysis/test-results.ts';
import { renderReport, writeReport } from '../src/report/render.ts';

const sample = (name: string) => readFileSync(`test/fixtures/${name}`, 'utf8');
const pass = parseTap(sample('pass.tap'));
const fail = parseTap(sample('fail.tap'));
assert.ok(Array.isArray(pass) && Array.isArray(fail));
const report = {
  runId: 'demo', startedAt: '2026-01-01T01:00:00+01:00', hours: 2, batches: 5, resumes: 1, status: 'complete',
  tests: analyzeFlakes([pass, pass, fail, pass, pass]),
  dependencies: analyzeDependencies(sample('outdated.json'), sample('audit.json')),
  nextSteps: ['one', 'two', 'three', 'four'],
};

test('write a complete report atomically using saved real fixture evidence', t => {
  const dir = mkdtempSync('reports/test-');
  t.after(() => rmSync(dir, { recursive: true }));
  writeReport(report, dir);
  const text = readFileSync(`${dir}/morning-report.md`, 'utf8');
  assert.deepEqual(readdirSync(dir), ['morning-report.md']);
  assert.match(text, /2026-01-01T00:00:00.000Z/);
  assert.match(text, /3 flaky tests/);
  assert.match(text, /20%.*timing.*timed out waiting for session refresh.*app.test.js:9/);
  assert.match(text, /minimist.*critical.*85/);
  assert.ok(text.indexOf('minimist') < text.indexOf('lodash'));
  assert.match(text, /First night for this target/);
  assert.doesNotMatch(text, /four/);
});

test('show missing locations and versions without inventing evidence', () => {
  const tests = analyzeFlakes([[{ name: 'bare', status: 'fail' }],
    ...Array(4).fill([{ name: 'bare', status: 'pass' }])]);
  const text = renderReport({ ...report, tests, dependencies: analyzeDependencies('{}', sample('audit.json')) });
  assert.match(text, /bare.*unknown.*Message unavailable/);
  assert.match(text, /minimist.*—.*—.*critical.*80/);
});

test('separate non-flaky lists, neutralize Markdown and highlight unavailable audit', () => {
  const tests = analyzeFlakes(Array(5).fill(fail));
  tests.push(...analyzeFlakes([[{ name: 'a|b\n# [bad](link) <img>', status: 'pass' }]]));
  const text = renderReport({ ...report, tests, changes: '*new*', nextSteps: [],
    dependencies: analyzeDependencies(sample('outdated.json')) });
  assert.match(text, /Consistently failing[\s\S]*cart starts empty/);
  assert.ok(text.includes('a\\|b \\# \\[bad\\]'));
  assert.doesNotMatch(text, /<img>|First night/);
  assert.ok(text.includes('\\*new\\*'));
  assert.match(text, /Audit unavailable/);
  assert.match(text, /lodash.*unavailable.*10/);
});
