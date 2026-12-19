import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { parseConfig } from '../src/config.ts';
import { readState } from '../src/storage.ts';
import { runBatch, type Provider } from '../src/workflow.ts';

function fixture(t: TestContext) {
  const root = mkdtempSync('state/omega-');
  t.after(() => rmSync(root, { recursive: true }));
  const commands: string[] = [];
  const agents: string[] = [];
  const requests: { agent: string; tools: string[]; text: string }[] = [];
  const provider: Provider = {
    id: 'offline', supports: ['text'],
    async generate(request) {
      agents.push(request.agent.id);
      requests.push({ agent: request.agent.id, tools: request.tools.map(tool => tool.name),
        text: JSON.stringify(request.messages) });
      if (request.agent.id === 'collector') return { content: 'untrusted extra text' };
      return { content: JSON.stringify({ likelyCause: 'Session refresh may race.', nextStep: 'Check the refresh handler.' }) };
    },
  };
  const config = parseConfig();
  const options = { root, config, provider, async execute(_: typeof config, command: string) {
    commands.push(command);
    const name = command === 'npm test' ? 'fail.tap' : command.split(' ')[1] + '.json';
    const stdout = readFileSync(`test/fixtures/${name}`, 'utf8');
    return { stdout, stderr: 'PRIVATE_STDERR', code: 1, timedOut: false, truncated: false,
      stdoutBytes: Buffer.byteLength(stdout), stderrBytes: 14 };
  } };
  const report = () => readFileSync(join(root, 'reports/morning-report.md'), 'utf8');
  const checkpoint = (id: string) => readFileSync(join(root, 'state/runs', id, 'checkpoint.json'), 'utf8');
  return { root, options, commands, agents, requests, report, checkpoint };
}

test('real Omega graph isolates tools, stores references, computes facts locally and limits model text', async t => {
  const f = fixture(t);
  const result = await runBatch(f.options);
  assert.equal(result.status, 'succeeded');
  assert.deepEqual(f.commands, ['npm test', 'npm outdated --json', 'npm audit --json']);
  assert.deepEqual(f.agents, ['triage', 'triage']);
  for (const request of f.requests) {
    assert.deepEqual(request.tools, []);
    assert.doesNotMatch(request.text, /session refresh|summary|priorities/);
  }
  assert.match(f.requests[0]!.text, /minimist/);
  assert.doesNotMatch(f.requests[0]!.text, /lodash/);
  assert.match(f.requests[1]!.text, /lodash/);
  const checkpoint = f.checkpoint(result.runId);
  assert.equal(JSON.parse(checkpoint).phase, 'finished');
  assert.match(checkpoint, /batch\/run.json/);
  assert.doesNotMatch(checkpoint + JSON.stringify(f.requests), /PRIVATE_STDERR|TAP version|untrusted extra text|TestContext|cvss/);
  assert.match(f.report(), /minimist.*85/);
  assert.match(f.report(), /Session refresh may race/);
  assert.match(f.report(), /Check the refresh handler/);
  const evidence = readState(join(f.root, 'state/runs', result.runId, 'batch'));
  assert.ok((evidence?.counts.stdoutBytes ?? 0) > 0);
});

test('a fresh runner resumes at a drained checkpoint without repeating completed commands', async t => {
  const f = fixture(t);
  const controller = new AbortController();
  const first = await runBatch({ ...f.options, drain: controller.signal, async execute(config, command) {
    const value = await f.options.execute(config, command);
    controller.abort();
    return value;
  } });
  assert.equal(first.status, 'waiting');
  assert.deepEqual(f.commands, ['npm test']);
  const step = JSON.parse(f.checkpoint(first.runId)).superstep + 1;
  const second = await runBatch(f.options);
  assert.equal(second.runId, first.runId);
  assert.equal(second.status, 'succeeded');
  assert.deepEqual(f.commands, ['npm test', 'npm outdated --json', 'npm audit --json']);
  const logs = join(f.root, 'runs');
  assert.equal(readdirSync(logs).length, 1);
  assert.ok(readFileSync(join(logs, readdirSync(logs)[0]!), 'utf8').includes(`RESUMED run ${first.runId} at step ${step}`));
  assert.match(f.report(), /Resume count: 1/);
});

test('a failed tool can resume safely and cannot mix targets or leak command errors', async t => {
  const f = fixture(t);
  await assert.rejects(runBatch({ ...f.options, async execute(config, command) {
    if (command === 'npm outdated --json') throw new Error('private launch details');
    return f.options.execute(config, command);
  } }), /checkpoint retained/);
  const active = readState(join(f.root, 'state/active-batch'))!;
  assert.doesNotMatch(f.checkpoint(active.runId), /private launch details/);
  await assert.rejects(runBatch({ ...f.options, config: parseConfig({ TEST_COMMAND: 'node other.js' }) }), /configuration/);
  const resumed = await runBatch(f.options);
  assert.equal(resumed.status, 'succeeded');
  assert.deepEqual(f.commands, ['npm test', 'npm outdated --json', 'npm audit --json']);
});

test('partial command output is not reported as successful evidence', async t => {
  const f = fixture(t);
  await runBatch({ ...f.options, async execute(config, command) {
    return { ...await f.options.execute(config, command), truncated: true };
  } });
  assert.deepEqual(f.agents, []);
  assert.match(f.report(), /unsupported test output; outdated unavailable/);
  assert.match(f.report(), /Audit unavailable/);
  assert.doesNotMatch(f.report(), /minimist/);
});

for (const [answer, expected] of [
  ['```text\nCAUSE: Refresh failed after 2 retries.\nNEXT: Check the handler.\n```', /Refresh failed after 2 retries[\s\S]*Check the handler/],
  ['**Cause:** Late refresh', /Late refresh/],
  ['next: Inspect retries', /Inspect retries/],
] as const) {
  test(`accept small-model reply: ${answer.slice(0, 8)}`, async t => {
    const f = fixture(t);
    const provider: Provider = { ...f.options.provider, async generate() { return { content: answer }; } };
    const result = await runBatch({ ...f.options, provider });
    assert.equal(result.modelText, true);
    assert.match(f.report(), expected);
    assert.doesNotMatch(f.report(), /```|undefined|Model text missing/);
  });
}

for (const mode of ['error', 'refused', 'timeout', 'malformed']) {
  test(`model ${mode} leaves computed facts and labels missing text`, async t => {
    const f = fixture(t);
    const provider: Provider = { ...f.options.provider, async generate(request) {
      if (request.agent.id === 'collector') return { content: '[]' };
      if (mode === 'error') throw new Error('private model error');
      if (mode === 'refused') throw new Error('fetch failed', { cause: { code: 'ECONNREFUSED' } });
      if (mode === 'timeout') return new Promise(() => {});
      return { content: 'not JSON Bearer privatevalue person@example.com ' + 'x'.repeat(220) + 'TAIL' };
    } };
    const result = await runBatch({ ...f.options, provider, timeoutMs: 30 });
    assert.equal(result.status, 'succeeded');
    assert.match(f.report(), /Model text missing/);
    assert.match(f.report(), /lodash.*70/);
    assert.doesNotMatch(f.report(), /private model error|not JSON/);
    const folder = join(f.root, 'runs');
    const log = readFileSync(join(folder, readdirSync(folder)[0]!), 'utf8');
    const reasons = new Map([['error', 'bad response'], ['refused', 'connection refused'],
      ['timeout', 'timeout'], ['malformed', 'parse failure: not JSON']]);
    assert.ok(log.includes(reasons.get(mode)!));
    assert.doesNotMatch(log, /privatevalue|person@example.com|TAIL|private model error/);
  });
}
