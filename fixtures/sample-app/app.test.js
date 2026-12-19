import assert from 'node:assert/strict';
import test from 'node:test';

const rate = Number(process.env.FLAKE_RATE ?? '0.3');
assert.ok(rate >= 0 && rate <= 1, 'FLAKE_RATE must be between 0 and 1');
const injectFault = () => Math.random() < rate;

// Simulate elapsed time rather than depending on the speed of the host.
test('timing: session refresh completes before deadline', () => {
  const refreshMs = injectFault() ? 150 : 25;
  assert.ok(refreshMs <= 100, 'timed out waiting for session refresh');
});

const cart = ['previous purchase'];
test('shared state: cart starts empty', () => {
  if (!injectFault()) cart.length = 0;
  assert.equal(cart.length, 0, 'expected empty cart');
});

test('random: generated value is in range', () => {
  const value = Math.random();
  assert.ok(value >= rate, 'unexpected generated value');
});
