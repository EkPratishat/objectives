// Client-side crypto. Runs in the browser and in Node (>=20) via globalThis.crypto.
// The hint answer and the encryption key never leave the client; only `authToken` is sent.

const enc = new TextEncoder();
const dec = new TextDecoder();

export const KDF_DEFAULTS = { alg: 'PBKDF2-SHA256', iterations: 600000 };

export function normalizeAnswer(answer) {
  return answer.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function randomBytes(n) {
  return crypto.getRandomValues(new Uint8Array(n));
}

export const toB64 = (u8) => btoa(String.fromCharCode(...u8));
export const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// Returns { encKey: CryptoKey, authToken: base64 }. 64 bytes derived: 32 for AES key, 32 for auth.
export async function deriveKeys(answer, salt, params = KDF_DEFAULTS) {
  const base = await crypto.subtle.importKey('raw', enc.encode(normalizeAnswer(answer)), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: params.iterations }, base, 512)
  );
  const encKey = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { encKey, authToken: toB64(bits.slice(32)) };
}

// Output: iv(12) || ciphertext, base64.
export async function encryptJson(encKey, obj) {
  const iv = randomBytes(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, encKey, enc.encode(JSON.stringify(obj))));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return toB64(out);
}

export async function decryptJson(encKey, b64) {
  const buf = fromB64(b64);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, encKey, buf.slice(12));
  return JSON.parse(dec.decode(pt));
}

// Answer check used on signup. Only length is enforced; a single word is allowed but discouraged.
export function answerStrength(answer) {
  const a = normalizeAnswer(answer);
  if (a.length < 8) return { ok: false, reason: 'Use at least 8 characters.' };
  if (a.split(' ').filter(Boolean).length < 2) return { ok: true, tip: 'Tip: a phrase of 2 or more words is harder for others to guess.' };
  return { ok: true };
}
