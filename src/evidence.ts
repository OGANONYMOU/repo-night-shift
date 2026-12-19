import { join } from 'node:path';
import { analyzeDependencies } from './analysis/deps.ts';
import { analyzeFlakes } from './analysis/flake.ts';
import { parseTap } from './analysis/test-results.ts';
import type { Config } from './config.ts';
import { runCommand } from './run-command.ts';
import { itemsFor } from './triage.ts';
import { readState, writeState, type RunState } from './storage.ts';

export const operations = ['batch', 'outdated', 'audit'] as const;
type Operation = typeof operations[number];

export interface Cycle {
  state: RunState;
  index: number;
  now: () => number;
  dependencyIndex: () => number;
}

export function evidenceStore(state: RunState, root: string, config: Config, execute = runCommand, cycle?: Cycle) {
  const runDirectory = join(root, 'runs', state.runId);
  const batchDir = (id: number) => join(runDirectory, 'batches', String(id));
  const directory = cycle ? batchDir(cycle.index) : runDirectory;
  function folderFor(name: Operation) {
    if (!cycle || name === 'batch') return join(directory, name);
    return join(batchDir(cycle.dependencyIndex()), name);
  }
  const commands = { batch: config.TEST_COMMAND, outdated: 'npm outdated --json', audit: 'npm audit --json' };
  const refs = operations.map(name => `${name}/run.json`);

  async function collect(name: Operation) {
    const folder = folderFor(name);
    // A crash may occur after the evidence rename but before Omega checkpoints the node.
    if (!readState(folder)) {
      const result = await execute(config, commands[name]).catch(() => {
        // Omega records tool errors in checkpoints, so never propagate process details.
        throw new Error(`Unable to launch ${name}`);
      });
      const { stdoutBytes, stderrBytes, code, timedOut, truncated } = result;
      const usable = !timedOut && !truncated && (code === 0 || code === 1);
      const counts = { stdoutBytes, stderrBytes, timedOut: Number(timedOut), truncated: Number(truncated),
        commandFailed: Number(!usable) };
      writeState({ ...state, counts, output: usable ? { stdout: result.stdout, stderr: '' } : undefined }, folder, root);
    }
    return { ref: `${name}/run.json` };
  }

  function read(name: Operation) {
    const saved = readState(folderFor(name));
    if (saved?.runId !== state.runId) throw new Error(`Missing evidence: ${name}`);
    return saved.output?.stdout;
  }

  function analyze() {
    const tap = parseTap(read('batch') ?? '');
    const runs = [];
    // Each numbered folder contributes at most once, even after checkpoint replay.
    for (let id = 1; cycle && id < cycle.index; id++) {
      const prior = readState(join(batchDir(id), 'batch'));
      const parsed = parseTap(prior?.output?.stdout ?? '');
      if (parsed !== 'unsupported') runs.push(parsed);
    }
    if (tap !== 'unsupported') runs.push(tap);
    const tests = analyzeFlakes(runs);
    const outdated = read('outdated');
    const audit = read('audit');
    let dependencies;
    let missingVersions = !outdated;
    try {
      dependencies = analyzeDependencies(outdated ?? '{}', audit);
    } catch {
      missingVersions = true;
      dependencies = analyzeDependencies('{}', audit);
    }
    const issues = [];
    if (tap === 'unsupported') issues.push('unsupported test output');
    if (missingVersions) issues.push('outdated unavailable');
    return { tests, dependencies, batches: runs.length, status: issues.length ? issues.join('; ') : 'complete' };
  }

  function brief(manifest: unknown) {
    // Only resolve this run's fixed references, never paths supplied by a model.
    if (!Array.isArray(manifest) || manifest.length !== refs.length || !refs.every(ref => manifest.includes(ref))) {
      throw new Error('Invalid Collector references');
    }
    const { tests, dependencies } = analyze();
    return itemsFor(tests, dependencies.packages);
  }
  const cache = join(root, 'runs', state.runId, 'answers');
  return { directory, runDirectory, collect, refs, analyze, brief, cache };
}

export type EvidenceStore = ReturnType<typeof evidenceStore>;
