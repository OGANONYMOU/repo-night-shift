import type { Outcome } from './test-results.ts';

export function causeHint(message: string) {
  if (/ECONNRESET|ENOTFOUND|ECONNREFUSED/i.test(message)) return 'network';
  if (/timed?\s*out|deadline/i.test(message)) return 'timing';
  if (/leak(?:ed|ing)?|leftover|expected empty cart/i.test(message)) return 'shared state';
  if (/random|seed|unexpected generated value/i.test(message)) return 'randomness';
  return 'unknown';
}

function classify(passes: number, fails: number) {
  if (passes + fails < 5) return 'insufficient data';
  if (!passes) return 'consistently failing';
  return fails ? 'flaky' : 'stable';
}

interface Counts {
  passes: number;
  fails: number;
  skips: number;
  firstFailure?: Outcome;
}

export function analyzeFlakes(runs: readonly Outcome[][]) {
  const counts = new Map<string, Counts>();
  for (const run of runs) {
    for (const row of run) {
      const entry = counts.get(row.name) ?? { passes: 0, fails: 0, skips: 0 };
      if (row.status === 'pass') entry.passes++;
      if (row.status === 'skip') entry.skips++;
      if (row.status === 'fail') {
        entry.fails++;
        entry.firstFailure ??= row;
      }
      counts.set(row.name, entry);
    }
  }
  return Array.from(counts, ([name, entry]) => {
    const { passes, fails, firstFailure } = entry;
    return { name, ...entry, rate: passes + fails ? fails / (passes + fails) : null,
      classification: classify(passes, fails), cause: causeHint(firstFailure?.message ?? '') };
  });
}

export type TestSummary = ReturnType<typeof analyzeFlakes>[number];
