import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DependencySummary } from './analysis/deps.ts';
import type { TestSummary } from './analysis/flake.ts';
import { redact } from './security/redact.ts';
import { atomicWrite } from './storage.ts';

interface Item { name: string; evidence: string; versionGap?: { current: string; latest: string } }
interface Answer { likelyCause?: string; nextStep?: string }
export interface Explanation extends Answer { name: string }

export function itemsFor(tests: TestSummary[], packages: DependencySummary['packages']) {
  const items: Item[] = [];
  for (const row of tests) {
    if (row.classification !== 'flaky' && row.classification !== 'consistently failing') continue;
    const test = redact(row.name).slice(0, 200);
    const message = redact(row.firstFailure?.message ?? '').slice(0, 200);
    items.push({ name: `Test: ${test}`, evidence: JSON.stringify({ test, fails: row.fails,
      runs: row.passes + row.fails, message, line: row.firstFailure?.line ?? null }) });
  }
  for (const { name, current, latest, severity, score } of packages) {
    if (!score) continue;
    const pkg = redact(name).slice(0, 200);
    const versionGap = current && latest && current !== latest
      ? { current: redact(current), latest: redact(latest) } : undefined;
    items.push({ name: `Package: ${pkg}`, versionGap, evidence: JSON.stringify({ package: pkg,
      current: current ? redact(current) : null, latest: latest ? redact(latest) : null, severity }) });
  }
  return items;
}

function cachePath(dir: string, item: Item) {
  return join(dir, createHash('sha256').update(item.evidence).digest('hex') + '.json');
}

export async function explain(dir: string, items: Item[], ask: (text: string) => Promise<Answer | null>, stop?: AbortSignal) {
  mkdirSync(dir, { recursive: true });
  for (const item of items) {
    if (stop?.aborted) break;
    const path = cachePath(dir, item);
    if (existsSync(path)) continue;
    const answer = await ask(item.evidence);
    if (answer) atomicWrite(path, JSON.stringify(answer));
  }
}

function claimsCurrent(text = '') {
  const plain = text.toLowerCase().replace(/[*_`]/g, '').replace(/[-‐‑–]/g, ' ').replace(/\s+/g, ' ').trim();
  // Match assertions, not references such as “the current version” or “upgrade to the latest”.
  return /^(?:current|latest|up to date)(?:[.!;,]|$)/.test(plain)
    || /\b(?:is|are|already|remains|appears to be|reached|running|using|on|at|has|matches) (?:(?:now|currently|still|running|using|on|at|the|its) ){0,4}(?:current|latest|up to date)\b/.test(plain);
}

export function answers(dir: string, items: Item[]): Explanation[] {
  return items.map(item => {
    const path = cachePath(dir, item);
    const answer: Answer = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
    // Validate on read so previous runs' cached replies cannot bypass the guard.
    if (item.versionGap && (claimsCurrent(answer.likelyCause) || claimsCurrent(answer.nextStep))) {
      const { current, latest } = item.versionGap;
      return { name: item.name, nextStep: `Review the update from installed version ${current} to latest version ${latest}.` };
    }
    return { name: item.name, ...answer };
  });
}
