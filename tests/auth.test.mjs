import test from 'node:test';
import assert from 'node:assert/strict';
import { validSession } from '../src/auth.js';

test('session reuse requires the same client and a nonempty unexpired token', () => {
  const now = 1000000;
  const auth = { token: 'FAKE_TEST_TOKEN', clientId: 'test-client', expiresAt: now + 120000 };
  assert.equal(validSession(auth, 'test-client', now), true);
  assert.equal(validSession(auth, 'other-client', now), false);
  assert.equal(validSession({ ...auth, token: '' }, 'test-client', now), false);
  assert.equal(validSession({ ...auth, expiresAt: now + 50000 }, 'test-client', now), false);
  assert.equal(validSession({ ...auth, expiresAt: 'bad' }, 'test-client', now), false);
  assert.equal(validSession(null, 'test-client', now), false);
});
