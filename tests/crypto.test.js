import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveKeys, encryptJson, decryptJson, normalizeAnswer, randomBytes, answerStrength } from '../public/js/crypto.js';

const fast = { iterations: 1000 }; // keep tests quick
const salt = randomBytes(16);

test('normalization makes answers case/space-insensitive', () => {
  assert.equal(normalizeAnswer('  Old   Mill  Road '), 'old mill road');
});

test('encrypt/decrypt round trip', async () => {
  const { encKey } = await deriveKeys('Old Mill Road', salt, fast);
  const obj = { title: 'Lose 6 kg', target: 70 };
  const ct = await encryptJson(encKey, obj);
  assert.ok(!ct.includes('Lose'));
  assert.deepEqual(await decryptJson(encKey, ct), obj);
});

test('same normalized answer yields the same keys; different answer fails to decrypt', async () => {
  const a = await deriveKeys('Old Mill Road', salt, fast);
  const b = await deriveKeys(' old   mill road', salt, fast);
  assert.equal(a.authToken, b.authToken);
  const ct = await encryptJson(a.encKey, { x: 1 });
  assert.deepEqual(await decryptJson(b.encKey, ct), { x: 1 });
  const wrong = await deriveKeys('Some Other Place', salt, fast);
  await assert.rejects(decryptJson(wrong.encKey, ct));
});

test('auth token is independent of the encryption key', async () => {
  const { encKey, authToken } = await deriveKeys('Old Mill Road', salt, fast);
  assert.equal(encKey.extractable, false);
  assert.ok(authToken.length > 0);
});

test('answer strength check', () => {
  assert.equal(answerStrength('paris').ok, false); // too short
  const single = answerStrength('Wolverhampton');
  assert.equal(single.ok, true); // one word is allowed...
  assert.ok(single.tip); // ...but we suggest a phrase
  const phrase = answerStrength('Old Mill Road');
  assert.equal(phrase.ok, true);
  assert.equal(phrase.tip, undefined);
});
