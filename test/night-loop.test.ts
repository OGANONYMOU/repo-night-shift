import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { parseConfig } from '../src/config.ts';
import { runNight, type Clock } from '../src/night-loop.ts';
import type { Provider } from '../src/agents.ts';
import { readState, writeState } from '../src/storage.ts';

function setup(t: TestContext) {
  const root = mkdtempSync('state/loop-');
  t.after(() => rmSync(root, { recursive: true }));
  const start = Date.UTC(2026, 0, 1);
  let time = start;
  let pulse: (() => void) | undefined;
  const sleeps: number[] = [];
  const clock: Clock = {
    now: () => time,
    async sleep(ms) {
      sleeps.push(ms);
      const end = time + ms;
      while (time + 300000 <= end) { time += 300000; pulse?.(); }
      time = end;
    },
    heartbeat(fn) { pulse = fn; return () => { pulse = undefined; }; },
  };
  const calls: string[] = [];
  const prompts: string[] = [];
  const provider: Provider = { id: 'fake', supports: ['text'], async generate(request) {
    prompts.push(String(request.messages.at(-1)?.content));
    return { content: 'CAUSE: Evidence noted\nNEXT: Investigate this item' };
  } };
  const config = parseConfig({ RUN_DURATION_HOURS: '1.1', BATCH_INTERVAL_SECONDS: '900' });
  const options = { root, clock, provider, config, async execute(_: typeof config, command: string) {
    calls.push(command);
    const file = command === 'npm test' ? 'fail.tap' : command.split(' ')[1] + '.json';
    const stdout = readFileSync(`test/fixtures/${file}`, 'utf8');
    return { code: 1, stdout, stderr: '', stdoutBytes: stdout.length, stderrBytes: 0, timedOut: false, truncated: false };
  } };
  return { options, calls, prompts, sleeps, start, state: () => readState(join(root, 'state'))!,
    report: () => readFileSync(join(root, 'reports/morning-report.md'), 'utf8') };
}

test('original deadline, hourly checks, heartbeats, aggregate evidence and cached package answers', async t => {
  const f = setup(t);
  const first = new AbortController();
  const { clock } = f.options;
  const interrupted = await runNight({ ...f.options, signal: first.signal, clock: { ...clock, async sleep() { first.abort(); } } });
  assert.equal(f.state().counts.batches, 1);
  assert.equal(f.state().counts.lastRunAt, f.start);
  const result = await runNight({ ...f.options, config: { ...f.options.config, RUN_DURATION_HOURS: 10 } });
  assert.equal(result.runId, interrupted.runId);
  assert.equal(clock.now(), f.start + 3960000);
  assert.equal(f.calls.filter(cmd => cmd === 'npm test').length, 5);
  assert.equal(f.calls.filter(cmd => cmd === 'npm audit --json').length, 2);
  assert.equal(f.prompts.length, 5);
  assert.match(f.report(), /Resume count: 1/);
  assert.match(f.report(), /5 failed out of 5 runs/);
  const log = readFileSync(result.log, 'utf8');
  for (const label of ['HEARTBEAT', 'SHUTDOWN', 'RESUMED']) assert.ok(log.includes(label));
});

test('failed command backs off three times, logs STEP_FAILED and moves on', async t => {
  const f = setup(t);
  let attempts = 0;
  const result = await runNight({ ...f.options, config: { ...f.options.config, RUN_DURATION_HOURS: 0.01 },
    async execute(config, command) {
      if (command === 'npm outdated --json') { attempts++; throw new Error('private failure'); }
      return f.options.execute(config, command);
    } });
  assert.equal(attempts, 4);
  assert.deepEqual(f.sleeps.slice(0, 3), [1000, 2000, 4000]);
  assert.ok(f.calls.includes('npm audit --json'));
  assert.match(readFileSync(result.log, 'utf8'), /STEP_FAILED/);
});

test('real sleep is interruptible without advancing to another batch', async t => {
  const f = setup(t);
  const controller = new AbortController();
  const result = await runNight({ ...f.options, clock: undefined,
    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
    provider: { ...f.options.provider, async generate(request) {
      const reply = await f.options.provider.generate(request);
      if (f.prompts.length === 2) setTimeout(() => controller.abort(), 200);
      return reply;
    } } });
  assert.equal(f.calls.length, 3);
  assert.match(readFileSync(result.log, 'utf8'), /SHUTDOWN/);
});

test('a claimed dependency command without a result is not launched again', async t => {
  const f = setup(t);
  const controller = new AbortController();
  const options = { ...f.options, config: { ...f.options.config, RUN_DURATION_HOURS: 0.01 } };
  await runNight({ ...options, signal: controller.signal, async execute(config, command) {
    controller.abort();
    return f.options.execute(config, command);
  } });
  // Recreate the durable state between claiming npm outdated and saving its output.
  const state = f.state();
  Object.assign(state.counts, { checkedAtBatch: 1, dependencyBatch: 1, outdatedClaim: 1, lastRunAt: f.start });
  writeState(state, join(options.root, 'state'));
  await runNight(options);
  assert.deepEqual(f.calls, ['npm test', 'npm audit --json']);
  assert.match(f.report(), /outdated unavailable/);
});

test('shutdown during dependency collection resumes the unfinished step only', async t => {
  const f = setup(t);
  const controller = new AbortController();
  const options = { ...f.options, config: { ...f.options.config, RUN_DURATION_HOURS: 0.01 } };
  await runNight({ ...options, signal: controller.signal, async execute(config, command) {
    if (command === 'npm outdated --json') controller.abort();
    return f.options.execute(config, command);
  } });
  await runNight(options);
  assert.deepEqual(f.calls, ['npm test', 'npm outdated --json', 'npm audit --json']);
  assert.match(f.report(), /Batches done: 1/);
});
