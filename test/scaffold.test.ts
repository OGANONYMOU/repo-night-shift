import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseEnv } from 'node:util';
import { AgentWorkflowRunner, agentStep, defineWorkflow, toolStep } from '@future-agi/omega-core';
import { scriptedModel } from '@future-agi/omega-core/testing';
import { defaults } from '../src/config.ts';

test('example environment matches defaults without credentials', () => {
  const example = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
  assert.deepEqual(parseEnv(example), defaults);
  assert.equal(defaults.MODEL_API_KEY, '');
});

test('workflow APIs and an offline provider are available from core alone', () => {
  for (const api of [AgentWorkflowRunner, agentStep, defineWorkflow, toolStep]) {
    assert.equal(typeof api, 'function');
  }
  const fake = scriptedModel({ turns: ['timing'] });
  assert.equal(fake.id, 'scripted');
  assert.equal(fake.calls, 0);
});
