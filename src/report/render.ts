import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { TestSummary } from '../analysis/flake.ts';
import type { DependencySummary } from '../analysis/deps.ts';
import type { Explanation } from '../triage.ts';
import { atomicWrite } from '../storage.ts';
import { redact } from '../security/redact.ts';

export interface MorningReport {
  runId: string;
  startedAt: string;
  hours: number;
  batches: number;
  resumes: number;
  status: string;
  tests: TestSummary[];
  dependencies: DependencySummary;
  changes?: string;
  explanations?: Explanation[];
  nextSteps: string[];
}

function escapeText(value: string) {
  return redact(value).replace(/\s+/g, ' ').trim()
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replace(/[\\`*_{}[\]()#+!|~]/g, '\\$&');
}

function evidence(test: TestSummary) {
  const failure = test.firstFailure;
  const location = failure?.file ? ` (${failure.file}:${failure.line})` : '';
  return escapeText((failure?.message ?? 'Message unavailable') + location);
}

function flakyRow(test: TestSummary) {
  const { name, passes, fails, rate, cause } = test;
  const percent = rate === null ? '—' : `${Number((rate * 100).toFixed(1))}%`;
  return `| ${escapeText(name)} | ${passes + fails} | ${fails} | ${percent} | ${cause} | ${evidence(test)} |`;
}

function testList(tests: TestSummary[]) {
  if (!tests.length) return ['None.'];
  return tests.map(test => `- ${escapeText(test.name)}: ${test.fails} failed out of ${test.passes + test.fails} runs`);
}

function dependencyRow(row: DependencySummary['packages'][number]) {
  const { name, current, latest, severity, score, priority } = row;
  let action = 'Review and test the update';
  if (severity === 'unavailable') action = 'Retry the audit before deciding';
  else if (severity !== 'none') action = 'Review the advisory and test a patched version';
  return `| ${escapeText(name)} | ${escapeText(current ?? '—')} | ${escapeText(latest ?? '—')} | ${severity} | ${score} (${priority}) | ${action} |`;
}

function summary(report: MorningReport, flaky: number, failing: number) {
  const { batches, tests, dependencies } = report;
  const first = `Across ${batches} batches, ${tests.length} tests were tracked: ${flaky} flaky tests and ${failing} consistently failing tests.`;
  const second = `The dependency check listed ${dependencies.packages.length} packages for review.`;
  const warning = dependencies.audit === 'unavailable' ? ' Audit unavailable: scores reflect version gaps only.' : '';
  return `${first} ${second}${warning}`;
}

export function renderReport(report: MorningReport) {
  const { runId, startedAt, hours, batches, resumes, status, tests, dependencies, changes, nextSteps } = report;
  const flaky = tests.filter(test => test.classification === 'flaky');
  const failing = tests.filter(test => test.classification === 'consistently failing');
  const insufficient = tests.filter(test => test.classification === 'insufficient data');
  return [
    '# Morning report', '',
    `- Run ID: ${escapeText(runId)}`, `- Start time (UTC): ${new Date(startedAt).toISOString()}`,
    `- Hours run: ${hours}`, `- Batches done: ${batches}`, `- Resume count: ${resumes}`, `- Status: ${escapeText(status)}`, '',
    '## Summary', '', summary(report, flaky.length, failing.length), '',
    '## Flaky tests', '',
    '| Test | Runs | Fails | Flake rate | Likely cause | First failure evidence |',
    '| --- | ---: | ---: | ---: | --- | --- |', ...flaky.map(flakyRow), '',
    '### Consistently failing', '', ...testList(failing), '',
    '### Insufficient data', '', ...testList(insufficient), '',
    '## Dependencies', '',
    '| Package | Current | Latest | Severity | Risk score | Suggested action |',
    '| --- | --- | --- | --- | ---: | --- |', ...dependencies.packages.map(dependencyRow), '',
    ...(report.explanations?.length ? ['## Item triage', ''] : []),
    ...(report.explanations ?? []).flatMap(item => [
      `### ${escapeText(item.name)}`, '',
      ...(item.likelyCause ? [`- Likely cause (model): ${escapeText(item.likelyCause)}`] : []),
      ...(item.nextStep ? [`- Next: ${escapeText(item.nextStep)}`] : []),
      ...(!item.likelyCause && !item.nextStep ? ['Model text missing.'] : []), '',
    ]),
    '## What changed since last night', '', escapeText(changes || 'First night for this target'), '',
    '## Next steps', '', ...nextSteps.slice(0, 3).map(step => `- ${escapeText(step)}`), '',
  ].join('\n');
}

export function writeReport(report: MorningReport, directory = 'reports') {
  mkdirSync(directory, { recursive: true });
  atomicWrite(join(directory, 'morning-report.md'), renderReport(report));
}
