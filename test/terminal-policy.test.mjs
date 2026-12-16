import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createConnectionRateLimiter,
  parsePositiveInteger,
} from '../terminal/policy.mjs';

test('parsePositiveInteger accepts bounded positive integers', () => {
  assert.equal(parsePositiveInteger('8443', 3000, 65535), 8443);
  assert.equal(parsePositiveInteger('0', 3000, 65535), 3000);
  assert.equal(parsePositiveInteger('-1', 3000, 65535), 3000);
  assert.equal(parsePositiveInteger('65536', 3000, 65535), 3000);
  assert.equal(parsePositiveInteger('invalid', 3000, 65535), 3000);
  assert.equal(parsePositiveInteger(undefined, 3000, 65535), 3000);
});

test('connection rate limiter resets after its time window', () => {
  const allow = createConnectionRateLimiter({ limit: 2, windowMs: 1000 });

  assert.equal(allow('192.0.2.1', 100), true);
  assert.equal(allow('192.0.2.1', 200), true);
  assert.equal(allow('192.0.2.1', 300), false);
  assert.equal(allow('192.0.2.2', 300), true);
  assert.equal(allow('192.0.2.1', 1100), true);
});

test('connection rate limiter rejects invalid configuration', () => {
  assert.throws(() => createConnectionRateLimiter({ limit: 0, windowMs: 1000 }));
  assert.throws(() => createConnectionRateLimiter({ limit: 2, windowMs: 0 }));
});
