import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { AgentWorkflowRunner, OllamaChatProvider } from '@future-agi/omega-core';
import { commentary, nightWorkflow, type Provider } from './agents.ts';
import type { Config } from './config.ts';
import { evidenceStore } from './evidence.ts';
import { createLogger } from './logger.ts';
import { writeReport } from './report/render.ts';
import type { runCommand } from './run-command.ts';
import { atomicWrite, readState, startRun, writeState } from './storage.ts';

export type { Provider } from './agents.ts';
type Checkpoint = Parameters<AgentWorkflowRunner['resume']>[2]['checkpoint'];

interface BatchOptions {
  config: Config;
  root?: string;
  provider?: Provider;
  execute?: typeof runCommand;
  timeoutMs?: number;
  drain?: AbortSignal;
}

function loadCheckpoint(path: string, runId: string) {
  if (!existsSync(path)) return;
  const saved: Checkpoint = JSON.parse(readFileSync(path, 'utf8'));
  if (saved?.state?.input !== runId || !Number.isInteger(saved.superstep)) {
    throw new Error('Checkpoint does not match active run');
  }
  return saved;
}

function readNotes(output: unknown) {
  if (!output || typeof output !== 'object' || !('content' in output) || typeof output.content !== 'string') return null;
  return commentary(output.content);
}

export async function runBatch(options: BatchOptions) {
  const { root = '.', config, timeoutMs = 60_000 } = options;
  const stateRoot = join(root, 'state');
  const active = join(stateRoot, 'active-batch');
  const state = readState(active) ?? startRun(active);
  const { runId, startedAt } = state;
  const store = evidenceStore(state, stateRoot, config, options.execute);
  mkdirSync(store.directory, { recursive: true });
  const binding = join(store.directory, 'target.sha256');
  const identity = JSON.stringify([config.TARGET_REPO_PATH, config.TEST_COMMAND]);
  const fingerprint = createHash('sha256').update(identity).digest('hex');
  if (!existsSync(binding)) atomicWrite(binding, fingerprint);
  if (readFileSync(binding, 'utf8') !== fingerprint) throw new Error('Active run configuration changed');
  const path = join(store.directory, 'checkpoint.json');
  const checkpoint = loadCheckpoint(path, runId);
  const logger = createLogger(runId, join(root, 'runs'), console.log, process.env, config.LOG_LEVEL, new Date(startedAt));
  if (checkpoint) {
    state.counts.resumes = (state.counts.resumes ?? 0) + 1;
    writeState(state, active);
    const step = checkpoint.phase === 'failed' ? checkpoint.superstep : checkpoint.superstep + 1;
    logger.log('info', `RESUMED run ${runId} at step ${step}`);
  }
  const provider = options.provider ?? new OllamaChatProvider({ model: config.MODEL_NAME, timeoutMs });
  const { runtime, workflow } = nightWorkflow(store, provider, timeoutMs,
    reason => logger.log('error', `Triage model text missing: ${reason}`));
  const runner = new AgentWorkflowRunner({ runtime, journal: false, onEvent(event) {
    if (event.kind === 'workflow.checkpointed' && event.checkpoint) {
      atomicWrite(path, JSON.stringify(event.checkpoint));
    }
    if (event.kind === 'workflow.step.finished') logger.log('info', `Completed ${event.nodeId}`);
  } });
  const input = { input: runId, drain: options.drain };
  const result = checkpoint ? await runner.resume(workflow, input, { checkpoint }) : await runner.run(workflow, input);
  if (result.status === 'failed') {
    const failed = result.steps.find(step => step.status === 'failed');
    logger.log('error', `Workflow failed at ${failed?.nodeId ?? 'unknown step'}`);
    throw new Error('Omega workflow failed; checkpoint retained');
  }
  if (result.status === 'waiting') return { runId, status: result.status };
  const notes = readNotes(result.output);
  const facts = store.analyze();
  writeReport({ ...facts, runId, startedAt, batches: 1, resumes: state.counts.resumes ?? 0,
    hours: (Date.now() - Date.parse(startedAt)) / 3_600_000,
    modelCause: notes ? notes.likelyCause : null, nextSteps: notes?.nextStep ? [notes.nextStep] : [],
  }, join(root, 'reports'));
  renameSync(join(active, 'run.json'), join(store.directory, 'run.json'));
  logger.log(notes ? 'info' : 'warn', notes ? 'Report written' : 'Report written; model text missing');
  return { runId, status: result.status, modelText: !!notes };
}
