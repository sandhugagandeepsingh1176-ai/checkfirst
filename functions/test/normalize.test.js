// node --test (runs against the compiled lib/). `npm run build` first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeIdentifier } from '../lib/normalize.js';

test('phones normalise to one canonical form', () => {
  for (const v of ['+91 98765 43210', '919876543210', '09876543210', '98765-43210']) {
    assert.equal(normalizeIdentifier('phone', v), '+919876543210');
  }
  assert.equal(normalizeIdentifier('phone', '12345'), null);
});

test('UPI, account, email, handle', () => {
  assert.equal(normalizeIdentifier('upi', ' Fake.Name@ExampleUPI '), 'fake.name@exampleupi');
  assert.equal(normalizeIdentifier('upi', 'not-an-upi'), null);
  assert.equal(normalizeIdentifier('account', '0000 1234 5678'), '000012345678');
  assert.equal(normalizeIdentifier('email', 'A@Example.COM'), 'a@example.com');
  assert.equal(normalizeIdentifier('handle', 'https://t.me/Scam_Demo/'), 'scam_demo');
  assert.equal(normalizeIdentifier('handle', '@scam_demo'), 'scam_demo');
});

test('rejects oversized / non-string input', () => {
  assert.equal(normalizeIdentifier('upi', 'a'.repeat(300) + '@x'), null);
  assert.equal(normalizeIdentifier('phone', /** @type {any} */ (12345)), null);
});
