import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readState } from '../src/storage.ts';

// A private working directory prevents the crash drill from resuming a real night.
const root = mkdtempSync('state/plug-');
const state = join(root, 'state');
const logs = join(root, 'runs');
const env = { ...process.env, RUN_DURATION_HOURS: '0.1', BATCH_INTERVAL_SECONDS: '10',
  TARGET_REPO_PATH: resolve('fixtures/sample-app'), TEST_COMMAND: 'npm test' };

function check(label: string, ok: boolean) {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`);
  if (!ok) process.exitCode = 1;
}

async function launch(kill: boolean) {
  const child = spawn(process.execPath, [resolve('scripts/night.ts')], {
    cwd: root, env, stdio: ['ignore', 'ignore', 'inherit'], shell: false,
  });
  const timer = kill ? setTimeout(() => child.kill('SIGKILL'), 90_000) : undefined;
  try {
    const [code, signal] = await once(child, 'exit');
    return kill ? signal === 'SIGKILL' : code === 0;
  } finally {
    clearTimeout(timer);
  }
}

async function verify() {
  console.log(`Plug test: ${root} (6 minutes, 10-second interval)`);
  const killed = await launch(true);
  check('SIGKILL after 90 seconds', killed);
  if (!killed) return;
  const before = readState(state);
  if (!before) throw new Error('No active run to resume');
  const { runId, startedAt } = before;
  const log = join(logs, `${startedAt}-${runId}.log`);
  const prefix = readFileSync(log, 'utf8');
  console.log(`Restarting run ${runId}`);
  const exited = await launch(false);
  check('restart exited 0', exited);
  if (!exited) return;
  const archive = join(state, 'runs', runId);
  const final = readState(archive);
  check('same run ID', final?.runId === runId);
  check('original deadline', final?.counts.deadline === before.counts.deadline && Date.now() >= before.counts.deadline!);
  const text = readFileSync(log, 'utf8');
  check('RESUMED in the same log', readdirSync(logs).length === 1 && text.startsWith(prefix)
    && text.slice(prefix.length).includes(`RESUMED run ${runId} at step`));
  check('resume count 1', final?.counts.resumes === 1);
  const ids = Array.from(text.matchAll(/BATCH_DONE (\d+) total (\d+)/g));
  // A deadline may drain the final in-progress batch before a report is committed.
  const folders = readdirSync(join(archive, 'batches')).filter(id => Number(id) < (final?.counts.index ?? 0));
  check(`no batch counted twice (${ids.length} batches)`, ids.length > (before.counts.batches ?? 0)
    && ids.length === final?.counts.batches && ids.length === folders.length
    && ids.every((match, i) => Number(match[1]) === i + 1 && Number(match[2]) === i + 1 && folders.includes(match[1]!)));
  const report = readFileSync(join(root, 'reports/morning-report.md'), 'utf8');
  check('valid morning report', [`Run ID: ${runId}`, 'Resume count: 1', `Batches done: ${ids.length}`,
    '## Summary', '## Flaky tests', '## Dependencies', '## Next steps'].every(field => report.includes(field)));
}

await verify().catch(error => {
  console.error('FAIL plug test:', error.message);
  process.exitCode = 1;
});
