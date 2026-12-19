import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { StringDecoder } from 'node:string_decoder';
import type { Config } from './config.ts';

export function allowedCommands(config: Config) {
  return [config.TEST_COMMAND, 'npm outdated --json', 'npm audit --json'];
}

function capture() {
  let remaining = 1_000_000;
  const chunks = { stdout: [] as Buffer[], stderr: [] as Buffer[] };
  const bytes = { stdout: 0, stderr: 0 };
  function collect(stream: keyof typeof chunks) {
    return (chunk: Buffer) => {
      bytes[stream] += chunk.length;
      if (!remaining) return;
      const part = chunk.subarray(0, remaining);
      chunks[stream].push(part);
      remaining -= part.length;
    };
  }
  function decode(parts: Buffer[]) {
    const raw = Buffer.concat(parts);
    // Drop an incomplete trailing character and bound even malformed UTF-8.
    const text = new StringDecoder().write(raw);
    if (Buffer.byteLength(text) <= raw.length) return text;
    return new StringDecoder().write(Buffer.from(text).subarray(0, raw.length));
  }
  function result() {
    return { stdout: decode(chunks.stdout), stderr: decode(chunks.stderr),
      stdoutBytes: bytes.stdout, stderrBytes: bytes.stderr,
      truncated: bytes.stdout + bytes.stderr > 1_000_000 };
  }
  return { collect, result };
}

export async function runCommand(config: Config, command: string) {
  if (!allowedCommands(config).includes(command)) throw new Error('Command not allowed');
  const cwd = config.TARGET_REPO_PATH;
  if (realpathSync(cwd) !== cwd) throw new Error('Target directory changed');
  const [program, ...args] = command.split(/ +/);
  const { PATH, HOME, NODE_ENV = 'test' } = process.env;
  // Node otherwise propagates its own coverage directory even with an explicit env.
  const env = { PATH, HOME, NODE_ENV, NODE_V8_COVERAGE: undefined };
  const child = spawn(program!, args, { cwd, env,
    shell: false, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const output = capture();
  child.stdout.on('data', output.collect('stdout'));
  child.stderr.on('data', output.collect('stderr'));
  let timedOut = false;
  const code = await new Promise<number | null>((resolve, reject) => {
    const timer = setTimeout(() => {
      if (!child.pid) return;
      timedOut = true;
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') reject(error);
      }
    }, config.TEST_TIMEOUT_SECONDS * 1000);
    child.once('error', reject);
    child.once('close', status => {
      clearTimeout(timer);
      resolve(status);
    });
  });
  return { code, timedOut, ...output.result() };
}

export type CommandResult = Awaited<ReturnType<typeof runCommand>>;
