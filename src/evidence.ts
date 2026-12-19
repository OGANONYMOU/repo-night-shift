import { join } from 'node:path';
import { analyzeDependencies } from './analysis/deps.ts';
import { analyzeFlakes } from './analysis/flake.ts';
import { parseTap } from './analysis/test-results.ts';
import type { Config } from './config.ts';
import { runCommand } from './run-command.ts';
import { redact } from './security/redact.ts';
import { readState, writeState, type RunState } from './storage.ts';

export const operations = ['batch', 'outdated', 'audit'] as const;
type Operation = typeof operations[number];

export function evidenceStore(state: RunState, root: string, config: Config, execute = runCommand) {
  const directory = join(root, 'runs', state.runId);
  const commands = { batch: config.TEST_COMMAND, outdated: 'npm outdated --json', audit: 'npm audit --json' };
  const refs = operations.map(name => `${name}/run.json`);

  async function collect(name: Operation) {
    const folder = join(directory, name);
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
    const saved = readState(join(directory, name));
    if (saved?.runId !== state.runId) throw new Error(`Missing evidence: ${name}`);
    return saved.output?.stdout;
  }

  function analyze() {
    const tap = parseTap(read('batch') ?? '');
    const tests = analyzeFlakes(tap === 'unsupported' ? [] : [tap]);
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
    return { tests, dependencies, status: issues.length ? issues.join('; ') : 'complete' };
  }

  function brief(manifest: unknown) {
    // Only resolve this run's fixed references, never paths supplied by a model.
    if (!Array.isArray(manifest) || manifest.length !== refs.length || !refs.every(ref => manifest.includes(ref))) {
      throw new Error('Invalid Collector references');
    }
    const { tests, dependencies, status } = analyze();
    const failures = tests.filter(row => row.fails).slice(0, 5).map(row => ({
      hint: row.cause, message: redact(row.firstFailure?.message ?? '').slice(0, 160),
    }));
    return JSON.stringify({ status, failures, audit: dependencies.audit,
      priorities: dependencies.packages.slice(0, 3).map(row => row.priority) });
  }
  return { directory, collect, refs, analyze, brief };
}

export type EvidenceStore = ReturnType<typeof evidenceStore>;
