import { randomUUID } from 'node:crypto';
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync,
  renameSync, rmSync, statSync, statfsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CommandResult } from './run-command.ts';

export function atomicWrite(path: string, data: string) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  const fd = openSync(temporary, 'wx', 0o600);
  try {
    try {
      writeFileSync(fd, data);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temporary, path);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

export interface RunState {
  schemaVersion: 1;
  runId: string;
  startedAt: string;
  counts: Record<string, number>;
  output?: Pick<CommandResult, 'stdout' | 'stderr'>;
}

function validState(value: unknown): value is RunState {
  if (!value || typeof value !== 'object') return false;
  const state = value as Partial<RunState>;
  const counts = state.counts;
  return state.schemaVersion === 1 && typeof state.runId === 'string' && /^[\w-]+$/.test(state.runId)
    && typeof state.startedAt === 'string' && Number.isFinite(Date.parse(state.startedAt))
    && !!counts && typeof counts === 'object' && !Array.isArray(counts)
    && Object.values(counts).every(n => Number.isSafeInteger(n) && n >= 0)
    && (state.output === undefined || (typeof state.output?.stdout === 'string' && typeof state.output.stderr === 'string'));
}

export function readState(directory = 'state'): RunState | undefined {
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(join(directory, 'run.json'), 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    if (!(error instanceof SyntaxError)) throw error;
  }
  if (!validState(data)) throw new Error('Invalid run state or unsupported schema version');
  return data;
}

function directoryBytes(directory: string): number {
  let total = 0;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isFile()) total += statSync(path).size;
    if (entry.isDirectory()) total += directoryBytes(path);
  }
  return total;
}

export function writeState(state: RunState, directory = 'state', storageRoot = directory) {
  if (!validState(state)) throw new Error('Invalid run state');
  mkdirSync(directory, { recursive: true });
  const path = join(directory, 'run.json');
  let data = JSON.stringify(state);
  if (state.output) {
    const used = directoryBytes(storageRoot);
    const previous = statSync(path, { throwIfNoEntry: false })?.size ?? 0;
    if (used > 200_000_000 || used - previous + Buffer.byteLength(data) > 200_000_000) {
      data = JSON.stringify({ ...state, output: undefined });
    }
  }
  atomicWrite(path, data);
}

function freeBytes(path: string) {
  const { bavail, bsize } = statfsSync(path);
  return bavail * bsize;
}

export function startRun(directory = 'state', available = freeBytes, now = Date.now(), counts: RunState['counts'] = {}): RunState {
  mkdirSync(directory, { recursive: true });
  if (available(directory) < 500_000_000) throw new Error('At least 500 MB free space required');
  if (readState(directory)) throw new Error('Resume or archive the existing run first');
  const state: RunState = { schemaVersion: 1, runId: randomUUID(), startedAt: new Date(now).toISOString(), counts };
  writeState(state, directory);
  return state;
}
