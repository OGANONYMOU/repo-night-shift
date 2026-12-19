import { mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createLogger } from './logger.ts';
import { runCommand, type CommandResult } from './run-command.ts';
import { readState, startRun, writeState } from './storage.ts';
import { runBatch, type BatchOptions } from './workflow.ts';

export interface Clock {
  now: () => number;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  heartbeat: (pulse: () => void) => () => void;
}

const realClock: Clock = {
  now: Date.now,
  async sleep(ms, signal) {
    try {
      await delay(ms, undefined, { signal });
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  },
  heartbeat(pulse) {
    const timer = setInterval(pulse, 300_000);
    return () => clearInterval(timer);
  },
};

interface NightOptions extends Omit<BatchOptions, 'cycle' | 'drain'> {
  signal?: AbortSignal;
  clock?: Clock;
}

const unavailable: CommandResult = { code: null, timedOut: false, truncated: false,
  stdout: '', stderr: '', stdoutBytes: 0, stderrBytes: 0 };

export async function runNight(options: NightOptions) {
  const { root = '.', config, signal = new AbortController().signal, clock = realClock } = options;
  const directory = join(root, 'state');
  const previous = readState(directory);
  const now = clock.now();
  const state = previous ?? startRun(directory, undefined, now, {
    deadline: now + Math.round(config.RUN_DURATION_HOURS * 3600000), nextAt: now,
    index: 1, batches: 0, resumes: 0,
  });
  const { runId, counts } = state;
  const deadline = counts.deadline;
  if (!deadline || !counts.index) throw new Error('Invalid night schedule');
  const save = () => writeState(state, directory);
  const logger = createLogger(runId, join(root, 'runs'), console.log, process.env, 'info', new Date(state.startedAt));
  const info = (message: string) => logger.log('info', message);
  if (previous) {
    counts.resumes = (counts.resumes ?? 0) + 1;
    save();
    info(`RESUMED run ${runId} at step ${counts.index}`);
  } else info(`START run ${runId}`);
  // Do not start another item once the original deadline passes, even during a long Triage step.
  const drain = clock === realClock
    ? AbortSignal.any([signal, AbortSignal.timeout(Math.max(0, deadline - clock.now()))]) : signal;
  const stopped = () => drain.aborted || clock.now() >= deadline;
  const sleep = (ms: number) => clock.sleep(Math.min(ms, Math.max(0, deadline - clock.now())), signal);
  const stopHeartbeat = clock.heartbeat(() => info(`HEARTBEAT run ${runId} batches ${counts.batches}`));

  // Claim the occurrence before the first npm call. A resumed cycle reuses both
  // its dependency directory and its original due decision, even across an hour.
  function dependencyIndex() {
    const index: number = counts.index!;
    if (counts.checkedAtBatch !== index) {
      if (counts.lastRunAt === undefined || clock.now() - counts.lastRunAt >= config.DEP_CHECK_INTERVAL_MINUTES * 60000) {
        counts.lastRunAt = clock.now();
        counts.dependencyBatch = index;
        info(`DEPENDENCIES batch ${index}`);
      }
      counts.checkedAtBatch = index;
      save();
    }
    return counts.dependencyBatch!;
  }

  async function retry<T>(step: string, action: () => Promise<T>) {
    for (const backoff of [0, 1000, 2000, 4000]) {
      if (backoff) await sleep(backoff);
      if (stopped()) return;
      try {
        return await action();
      } catch (error) {
        if (error instanceof Error && error.message === 'Active run configuration changed') throw error;
        if (stopped()) return;
        if (backoff === 4000) logger.log('error', `STEP_FAILED ${step} batch ${counts.index}`);
        else logger.log('warn', `RETRY ${step} batch ${counts.index}`);
      }
    }
  }

  const execute: typeof runCommand = async (settings, command) => {
    const step = command === settings.TEST_COMMAND ? 'batch' : command === 'npm audit --json' ? 'audit' : 'outdated';
    if (step !== 'batch') {
      const key = `${step}Claim`;
      if (counts[key] === counts.dependencyBatch) {
        logger.log('warn', `Interrupted ${step} already claimed; results unavailable`);
        return unavailable;
      }
      counts[key] = counts.dependencyBatch!;
      save();
    }
    const result = await retry(step, async () => {
      const value = await (options.execute ?? runCommand)(settings, command);
      if (value.timedOut || value.code === null || value.code > 1) throw new Error('Command crashed');
      return value;
    });
    return result ?? unavailable;
  };

  try {
    while (!stopped()) {
      const wait = counts.nextAt! - clock.now();
      if (wait > 0) {
        await sleep(wait);
        continue;
      }
      const index: number = counts.index!;
      const cycle = { state, index, now: clock.now, dependencyIndex };
      const result = await retry('workflow', () => runBatch({ ...options, cycle, execute, drain }));
      if (result?.status === 'waiting' || signal.aborted && !result) break;
      if (result?.status === 'succeeded') counts.batches = result.batches;
      counts.index = index + 1;
      counts.nextAt = clock.now() + Math.round(config.BATCH_INTERVAL_SECONDS * 1000);
      save();
      if (result) info(`BATCH_DONE ${index} total ${counts.batches}`);
    }
  } finally {
    stopHeartbeat();
    save();
    if (signal.aborted) info(`SHUTDOWN run ${runId}`);
  }
  if (!signal.aborted) {
    const archive = join(directory, 'runs', runId);
    mkdirSync(archive, { recursive: true });
    renameSync(join(directory, 'run.json'), join(archive, 'run.json'));
    info(`FINISHED run ${runId} batches ${counts.batches}`);
  }
  return { runId, log: logger.path, batches: counts.batches };
}
