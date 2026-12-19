export const defaults = {
  MODEL_PROVIDER: 'ollama',
  MODEL_NAME: 'llama3.1:8b',
  MODEL_API_KEY: '',
  TARGET_REPO_PATH: './fixtures/sample-app',
  TEST_COMMAND: 'npm test',
  RUN_DURATION_HOURS: '6.5',
  BATCH_INTERVAL_SECONDS: '120',
  DEP_CHECK_INTERVAL_MINUTES: '60',
  TEST_TIMEOUT_SECONDS: '300',
  LOG_LEVEL: 'info',
} as const;
