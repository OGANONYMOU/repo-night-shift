import { readFileSync, realpathSync, statSync } from 'node:fs';
import { parseEnv } from 'node:util';

export const defaults = {
  MODEL_PROVIDER: 'ollama',
  MODEL_NAME: 'llama3.2:3b',
  MODEL_API_KEY: '',
  TARGET_REPO_PATH: './fixtures/sample-app',
  TEST_COMMAND: 'npm test',
  RUN_DURATION_HOURS: '6.5',
  BATCH_INTERVAL_SECONDS: '120',
  DEP_CHECK_INTERVAL_MINUTES: '60',
  TEST_TIMEOUT_SECONDS: '300',
  LOG_LEVEL: 'info',
} as const;

export const levels = ['debug', 'info', 'warn', 'error'] as const;
export type Level = typeof levels[number];

function invalid(key: keyof typeof defaults, reason: string): never {
  throw new Error(`${key}: ${reason}`);
}

export function parseConfig(env: NodeJS.ProcessEnv = {}) {
  const get = (key: keyof typeof defaults) => (env[key] ?? defaults[key]).trim();
  function duration(key: keyof typeof defaults, unit: number) {
    const text = get(key);
    const value = Number(text);
    if (!/^\d+(?:\.\d+)?$/.test(text) || value * unit < 1 || value * unit > 2147483647) {
      invalid(key, 'expected a positive duration within the Node timer range');
    }
    return value;
  }
  if (get('MODEL_PROVIDER') !== 'ollama') invalid('MODEL_PROVIDER', 'provider not configured; expected ollama');
  if (get('MODEL_API_KEY')) invalid('MODEL_API_KEY', 'leave empty for local Ollama');
  const model = get('MODEL_NAME');
  if (!model) invalid('MODEL_NAME', 'model name empty');
  if (!/^[\w][\w.:/-]*$/.test(model)) invalid('MODEL_NAME', 'expected an Ollama model name');
  const command = get('TEST_COMMAND');
  if (!/^[\w./-]+(?: +[\w./:@=-]+)*$/.test(command)) invalid('TEST_COMMAND', 'expected executable and plain arguments');
  const level = levels.find(value => value === get('LOG_LEVEL')) ?? invalid('LOG_LEVEL', 'expected debug, info, warn or error');
  const target = get('TARGET_REPO_PATH');
  let directory: string | undefined;
  try {
    if (target && statSync(target).isDirectory()) directory = realpathSync(target);
  } catch {
    // Filesystem errors include the raw setting; report only the field below.
    directory = undefined;
  }
  if (!directory) invalid('TARGET_REPO_PATH', 'expected an existing directory');
  return Object.freeze({
    MODEL_PROVIDER: defaults.MODEL_PROVIDER, MODEL_NAME: model, MODEL_API_KEY: '',
    TARGET_REPO_PATH: directory, TEST_COMMAND: command, LOG_LEVEL: level,
    RUN_DURATION_HOURS: duration('RUN_DURATION_HOURS', 3600000),
    BATCH_INTERVAL_SECONDS: duration('BATCH_INTERVAL_SECONDS', 1000),
    DEP_CHECK_INTERVAL_MINUTES: duration('DEP_CHECK_INTERVAL_MINUTES', 60000),
    TEST_TIMEOUT_SECONDS: duration('TEST_TIMEOUT_SECONDS', 1000),
  });
}

export type Config = ReturnType<typeof parseConfig>;

export function loadConfig(file = '.env', env = process.env) {
  let settings: NodeJS.ProcessEnv | undefined;
  try {
    settings = parseEnv(readFileSync(file, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') settings = {};
  }
  if (!settings) throw new Error('Cannot read configuration file');
  return parseConfig({ ...settings, ...env });
}
