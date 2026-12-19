import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { config as base } from '../server/config.js';
import { autoLock, runReminders } from '../server/jobs/reminders.js';
import { deriveKeys, encryptJson, randomBytes, toB64 } from '../public/js/crypto.js';

const config = { ...base, isProd: false, sessionSecret: 'test', year: 2027, lockDate: new Date('2027-01-10T23:59:59Z'), letterRevealDate: new Date('2027-12-15T00:00:00Z') };
const fast = { alg: 'PBKDF2-SHA256', iterations: 1000 };

async function setup(startAt = '2026-12-20T10:00:00Z') {
  const clock = { t: new Date(startAt) };
  const db = openDb(':memory:');
  const app = createApp({ db, config, now: () => clock.t });
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const client = () => {
    let cookie = '';
    const call = async (method, path, body) => {
      const res = await fetch(url + path, {
        method,
        headers: { 'content-type': 'application/json', 'x-requested-with': 'objectives', cookie },
        body: body ? JSON.stringify(body) : undefined,
      });
      const sc = res.headers.get('set-cookie');
      if (sc) cookie = sc.split(';')[0];
      return { status: res.status, json: await res.json().catch(() => ({})) };
    };
    return call;
  };
  // Moving the fake clock far ahead must not expire test sessions (expiry is covered separately).
  const advance = (when) => { clock.t = new Date(when); db.prepare("UPDATE sessions SET expires_at = '2999-01-01 00:00:00'").run(); };
  return { clock, db, server, client, advance };
}

async function signup(call, email, answer = 'old mill road') {
  const salt = randomBytes(16);
  const keys = await deriveKeys(answer, salt, fast);
  const r = await call('POST', '/api/register', {
    firstName: 'Asha', lastName: 'K', email, hintQuestion: 'Which street?', kdfSalt: toB64(salt), kdfParams: fast, authToken: keys.authToken,
  });
  return { r, keys, salt };
}

test('register, login with right/wrong answer, challenge hides unknown emails', async () => {
  const { server, client } = await setup();
  const a = client();
  const { r, salt } = await signup(a, 'asha@example.com');
  assert.equal(r.status, 201);
  const b = client();
  const ch = await b('GET', '/api/challenge?email=asha@example.com');
  assert.equal(ch.json.hintQuestion, 'Which street?');
  const wrong = await deriveKeys('wrong answer here', salt, fast);
  assert.equal((await b('POST', '/api/login', { email: 'asha@example.com', authToken: wrong.authToken })).status, 401);
  const right = await deriveKeys('Old Mill Road', salt, fast);
  assert.equal((await b('POST', '/api/login', { email: 'asha@example.com', authToken: right.authToken })).status, 200);
  const unk = await b('GET', '/api/challenge?email=nobody@example.com');
  assert.ok(unk.json.hintQuestion && unk.json.kdfSalt);
  const unk2 = await b('GET', '/api/challenge?email=nobody@example.com');
  assert.deepEqual(unk.json, unk2.json);
  server.closeAllConnections(); server.close();
});

test('CSRF header required; auth required; users are isolated', async () => {
  const { server, client, db } = await setup();
  const a = client(), b = client();
  await signup(a, 'a@example.com');
  await signup(b, 'b@example.com');
  const created = await a('POST', '/api/objectives', { payload: 'Y2lwaGVy' });
  assert.equal(created.status, 201);
  assert.equal((await b('GET', '/api/objectives')).json.length, 0);
  assert.equal((await b('PUT', `/api/objectives/${created.json.id}`, { payload: 'eHh4' })).status, 404);
  const noAuth = client();
  assert.equal((await noAuth('GET', '/api/objectives')).status, 401);
  const raw = await fetch(server.address && `http://127.0.0.1:${server.address().port}/api/logout`, { method: 'POST' });
  assert.equal(raw.status, 403);
  db.close(); server.closeAllConnections(); server.close();
});

test('drafts are editable in place, priority lock freezes them, then only comments', async () => {
  const { server, client, db } = await setup();
  const a = client();
  await signup(a, 'a@example.com');
  const { json: { id } } = await a('POST', '/api/objectives', { payload: 'b25l' });
  assert.equal((await a('PUT', `/api/objectives/${id}`, { payload: 'dHdv' })).status, 200);
  assert.equal((await a('PUT', '/api/letter', { payload: 'bGV0dGVy' })).status, 200);
  assert.equal((await a('POST', `/api/objectives/${id}/entries`, { kind: 'comment', payload: 'Yw==' })).status, 403); // not locked yet
  assert.equal((await a('POST', '/api/objectives/lock')).status, 200);
  assert.equal((await a('PUT', `/api/objectives/${id}`, { payload: 'eHh4' })).status, 403);
  assert.equal((await a('DELETE', `/api/objectives/${id}`)).status, 403);
  assert.equal((await a('POST', '/api/objectives', { payload: 'bmV3' })).status, 403);
  assert.equal((await a('PUT', '/api/letter', { payload: 'bmV3' })).status, 200); // objectives lock does NOT seal the letter
  assert.equal((await a('POST', `/api/objectives/${id}/entries`, { kind: 'comment', payload: 'Yw==' })).status, 201);
  assert.equal((await a('GET', '/api/objectives')).json[0].entries.length, 1);
  db.close(); server.closeAllConnections(); server.close();
});

test('auto-lock at LOCK_DATE and rating windows', async () => {
  const { server, client, db, advance } = await setup();
  const a = client();
  await signup(a, 'a@example.com');
  const { json: { id } } = await a('POST', '/api/objectives', { payload: 'b25l' });
  advance('2027-01-11T00:00:00Z');
  assert.equal((await a('PUT', `/api/objectives/${id}`, { payload: 'eHh4' })).status, 403);
  const rate = (kind) => a('POST', `/api/objectives/${id}/entries`, { kind, payload: 'cg==' });
  assert.equal((await rate('midyear_rating')).status, 403);
  advance('2027-06-20T00:00:00Z');
  assert.equal((await rate('midyear_rating')).status, 201);
  assert.equal((await rate('final_rating')).status, 403);
  advance('2027-12-20T00:00:00Z');
  assert.equal((await rate('final_rating')).status, 201);
  db.close(); server.closeAllConnections(); server.close();
});

test('late signup gets a personal 7-day window', async () => {
  const { server, client, db, advance } = await setup('2027-02-01T10:00:00Z');
  const a = client();
  await signup(a, 'late@example.com');
  const { json: { id } } = await a('POST', '/api/objectives', { payload: 'b25l' });
  advance('2027-02-05T00:00:00Z');
  assert.equal((await a('PUT', `/api/objectives/${id}`, { payload: 'dHdv' })).status, 200);
  advance('2027-02-09T00:00:00Z');
  assert.equal((await a('PUT', `/api/objectives/${id}`, { payload: 'eHh4' })).status, 403);
  db.close(); server.closeAllConnections(); server.close();
});

test('letter: editable until sealed, then withheld until reveal date', async () => {
  const { server, client, db, advance } = await setup();
  const a = client();
  await signup(a, 'a@example.com');
  assert.equal((await a('POST', '/api/letter/seal')).status, 404); // nothing to seal yet
  await a('PUT', '/api/letter', { payload: 'bGV0dGVy' });
  const draft = (await a('GET', '/api/letter')).json;
  assert.deepEqual([draft.sealed, draft.editable, draft.payload], [false, true, 'bGV0dGVy']); // owner can reload the draft
  assert.equal((await a('PUT', '/api/letter', { payload: 'bGV0dGVyMg==' })).status, 200);
  assert.equal((await a('POST', '/api/letter/seal')).status, 200);
  assert.equal((await a('PUT', '/api/letter', { payload: 'eHh4' })).status, 403);
  const sealed = (await a('GET', '/api/letter')).json;
  assert.deepEqual([sealed.sealed, sealed.revealed, sealed.payload], [true, false, undefined]);
  advance('2027-12-16T00:00:00Z');
  assert.equal((await a('GET', '/api/letter')).json.payload, 'bGV0dGVyMg==');
  db.close(); server.closeAllConnections(); server.close();
});

test('letter freezes at the deadline even if never sealed', async () => {
  const { server, client, db, advance } = await setup();
  const a = client();
  await signup(a, 'a@example.com');
  await a('PUT', '/api/letter', { payload: 'bGV0dGVy' });
  advance('2027-01-11T00:00:00Z');
  assert.equal((await a('PUT', '/api/letter', { payload: 'eHh4' })).status, 403);
  const l = (await a('GET', '/api/letter')).json;
  assert.deepEqual([l.sealed, l.payload], [true, undefined]);
  db.close(); server.closeAllConnections(); server.close();
});

test('privacy: goal text never appears in the database file contents', async () => {
  const { server, client, db } = await setup();
  const a = client();
  const { keys } = await signup(a, 'a@example.com');
  const secret = 'Run 5 km without stopping and raise my cholesterol score';
  await a('POST', '/api/objectives', { payload: await encryptJson(keys.encKey, { title: secret }) });
  const dump = JSON.stringify(db.prepare('SELECT * FROM objectives').all()) + JSON.stringify(db.prepare('SELECT * FROM users').all());
  assert.ok(!dump.includes('Run 5 km') && !dump.includes('cholesterol'));
  db.close(); server.closeAllConnections(); server.close();
});

test('reminders: kickoff rule, mid-year, year-end, no duplicates, unsubscribe', async () => {
  const { server, client, db } = await setup('2026-12-20T10:00:00Z');
  const a = client(), b = client();
  await signup(a, 'empty@example.com');
  await signup(b, 'goals@example.com');
  await b('POST', '/api/objectives', { payload: 'b25l' });
  const mails = [];
  const mailer = { send: async (m) => mails.push(m) };
  const run = (when) => runReminders({ db, config, mailer, now: new Date(when) });
  assert.equal((await run('2026-12-21T10:00:00Z')).length, 0);
  const k = await run('2026-12-24T11:00:00Z');
  assert.deepEqual(k.map((x) => x.kind), ['kickoff']);
  assert.equal((await run('2026-12-25T11:00:00Z')).length, 0);
  assert.equal(mails[0].to, 'empty@example.com');
  assert.ok(!/Lower|goal text/i.test(mails[0].text));
  assert.equal((await run('2027-01-10T00:00:00Z')).length, 1); // second and last kickoff
  assert.equal((await run('2027-02-10T00:00:00Z')).length, 0);
  assert.equal((await run('2027-07-01T06:00:00Z')).filter((x) => x.kind === 'midyear').length, 1);
  assert.equal((await run('2027-07-02T06:00:00Z')).length, 0);
  assert.equal((await run('2027-12-20T06:00:00Z')).filter((x) => x.kind === 'yearend').length, 1);
  const link = mails.at(-1).text.match(/unsubscribe\?u=(\d+)&t=([\w-]+)/);
  const res = await fetch(`http://127.0.0.1:${server.address().port}/unsubscribe?u=${link[1]}&t=${link[2]}`);
  assert.equal(res.status, 200);
  const bad = await fetch(`http://127.0.0.1:${server.address().port}/unsubscribe?u=${link[1]}&t=bad`);
  assert.equal(bad.status, 400);
  autoLock(db, config, new Date('2027-01-11T00:00:00Z'));
  assert.equal(db.prepare('SELECT COUNT(*) c FROM objectives WHERE locked_at IS NULL').get().c, 0);
  db.close(); server.closeAllConnections(); server.close();
});
