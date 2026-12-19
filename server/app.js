import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyUnsubscribeToken } from './tokens.js';

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const SESSION_DAYS = 7;
const b64 = /^[A-Za-z0-9+/=]+$/;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

function hashAuth(token) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('base64')}$${crypto.scryptSync(token, salt, 32).toString('base64')}`;
}
function checkAuth(token, stored) {
  const [s, h] = stored.split('$');
  const got = crypto.scryptSync(token, Buffer.from(s, 'base64'), 32);
  return crypto.timingSafeEqual(got, Buffer.from(h, 'base64'));
}
const DUMMY_HASH = hashAuth('dummy');

const FAKE_QUESTIONS = [
  'What was the name of my first school?',
  'Which street did I grow up on?',
  'What was the first book I finished?',
];

export function createApp({ db, config, now = () => new Date() }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // behind cloudflared
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'"], imgSrc: ["'self'", 'data:'], frameAncestors: ["'none'"] },
      },
    })
  );
  app.use(express.json({ limit: '64kb' }));

  // ---- helpers
  const iso = (d) => d.toISOString().slice(0, 19).replace('T', ' ');
  const lockAtFor = (u) => (u.personal_lock_at ? new Date(u.personal_lock_at.replace(' ', 'T') + 'Z') : config.lockDate);
  const isLocked = (u) => !!u.locked_at || now() >= lockAtFor(u);
  const inWindow = (w) => {
    const y = config.year;
    const t = now();
    return t >= new Date(`${y}-${w.from}T00:00:00Z`) && t <= new Date(`${y}-${w.to}T23:59:59Z`);
  };
  // Persist a due lock so the DB triggers protect the rows.
  // The letter has its own lock: only its Seal button, or the deadline, freezes it (not the objectives' priority lock).
  const letterDeadlinePassed = (u) => now() >= lockAtFor(u);
  function syncLock(u) {
    if (letterDeadlinePassed(u)) db.prepare('UPDATE letters SET locked_at = ? WHERE user_id = ? AND locked_at IS NULL').run(iso(now()), u.id);
    if (!isLocked(u)) return u;
    const ts = u.locked_at || iso(now());
    db.prepare('UPDATE users SET locked_at = ? WHERE id = ? AND locked_at IS NULL').run(ts, u.id);
    db.prepare('UPDATE objectives SET locked_at = ? WHERE user_id = ? AND locked_at IS NULL').run(ts, u.id);
    return { ...u, locked_at: ts };
  }
  const validB64 = (s, max = 40000) => typeof s === 'string' && s.length > 0 && s.length <= max && b64.test(s);
  const str = (s, max) => typeof s === 'string' && s.trim().length > 0 && s.length <= max;

  // ---- CSRF: SameSite=Strict cookie + required custom header on mutations.
  app.use('/api', (req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method) && req.get('x-requested-with') !== 'objectives') {
      return res.status(403).json({ error: 'bad request' });
    }
    next();
  });

  const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: config.isProd ? 20 : 1000, standardHeaders: true, legacyHeaders: false });
  const registerLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: config.isProd ? 10 : 1000 });

  function startSession(res, userId) {
    const token = crypto.randomBytes(32).toString('base64url');
    const exp = new Date(now().getTime() + SESSION_DAYS * 86400000);
    db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,?,?)').run(sha(token), userId, iso(exp));
    res.cookie('sid', token, { httpOnly: true, secure: config.isProd, sameSite: 'strict', maxAge: SESSION_DAYS * 86400000, path: '/' });
  }
  function requireUser(req, res, next) {
    const token = (req.get('cookie') || '').split(';').map((c) => c.trim()).find((c) => c.startsWith('sid='))?.slice(4);
    if (!token) return res.status(401).json({ error: 'not signed in' });
    const row = db
      .prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?')
      .get(sha(token), iso(now()));
    if (!row) return res.status(401).json({ error: 'not signed in' });
    req.user = syncLock(row);
    req.sidHash = sha(token);
    next();
  }

  // ---- auth
  app.get('/api/config', (_req, res) =>
    res.json({
      year: config.year,
      lockDate: config.lockDate.toISOString(),
      letterRevealDate: config.letterRevealDate.toISOString(),
      lateSignupWindowDays: config.lateSignupWindowDays,
      midyearRating: config.midyearRating,
      yearendRating: config.yearendRating,
    })
  );

  app.post('/api/register', registerLimiter, (req, res) => {
    const { firstName, lastName, email, hintQuestion, kdfSalt, kdfParams, authToken } = req.body || {};
    const emailNorm = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!str(firstName, 80) || !str(lastName, 80) || !str(hintQuestion, 200) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailNorm) || emailNorm.length > 200)
      return res.status(400).json({ error: 'Please check the form fields.' });
    if (!validB64(kdfSalt, 64) || !validB64(authToken, 64) || typeof kdfParams !== 'object')
      return res.status(400).json({ error: 'Invalid key material.' });
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(emailNorm))
      return res.status(409).json({ error: 'This email is already registered. Use "Sign in".' });
    const personalLock = now() >= config.lockDate ? iso(new Date(now().getTime() + config.lateSignupWindowDays * 86400000)) : null;
    const info = db
      .prepare('INSERT INTO users(first_name,last_name,email,hint_question,kdf_salt,kdf_params,auth_hash,personal_lock_at,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(firstName.trim(), lastName.trim(), emailNorm, hintQuestion.trim(), kdfSalt, JSON.stringify(kdfParams), hashAuth(authToken), personalLock, iso(now()));
    startSession(res, info.lastInsertRowid);
    res.status(201).json({ ok: true });
  });

  app.get('/api/challenge', authLimiter, (req, res) => {
    const email = String(req.query.email || '').trim().toLowerCase();
    const u = db.prepare('SELECT hint_question, kdf_salt, kdf_params FROM users WHERE email = ?').get(email);
    if (u) return res.json({ hintQuestion: u.hint_question, kdfSalt: u.kdf_salt, kdfParams: JSON.parse(u.kdf_params) });
    // Stable fake for unknown emails, so existence is not revealed.
    const h = crypto.createHmac('sha256', config.sessionSecret || 'dev-only').update(email).digest();
    res.json({
      hintQuestion: FAKE_QUESTIONS[h[0] % FAKE_QUESTIONS.length],
      kdfSalt: h.subarray(1, 17).toString('base64'),
      kdfParams: { alg: 'PBKDF2-SHA256', iterations: 600000 },
    });
  });

  app.post('/api/login', authLimiter, (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const token = req.body?.authToken;
    if (!validB64(token, 64)) return res.status(400).json({ error: 'Invalid request.' });
    const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    const ok = checkAuth(token, u ? u.auth_hash : DUMMY_HASH) && !!u;
    if (!ok) return res.status(401).json({ error: 'Email or answer is incorrect.' });
    db.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").run(iso(now()), u.id);
    startSession(res, u.id);
    res.json({ ok: true });
  });

  app.post('/api/logout', requireUser, (req, res) => {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.sidHash);
    res.clearCookie('sid', { path: '/' });
    res.json({ ok: true });
  });

  app.delete('/api/account', requireUser, (req, res) => {
    db.prepare('DELETE FROM users WHERE id = ?').run(req.user.id);
    res.clearCookie('sid', { path: '/' });
    res.json({ ok: true });
  });

  app.get('/api/me', requireUser, (req, res) => {
    const u = req.user;
    res.json({
      firstName: u.first_name,
      lastName: u.last_name,
      email: u.email,
      locked: isLocked(u),
      lockAt: lockAtFor(u).toISOString(),
      midyearOpen: inWindow(config.midyearRating),
      yearendOpen: inWindow(config.yearendRating),
      letterRevealed: now() >= config.letterRevealDate,
    });
  });

  // ---- objectives
  const rowOut = (o, entries) => ({ id: o.id, payload: o.payload, locked: !!o.locked_at, createdAt: o.created_at, entries });

  app.get('/api/objectives', requireUser, (req, res) => {
    const objs = db.prepare('SELECT * FROM objectives WHERE user_id = ? AND year = ? ORDER BY id').all(req.user.id, config.year);
    const ents = db
      .prepare('SELECT id, objective_id, kind, payload, created_at FROM objective_entries WHERE user_id = ? ORDER BY id')
      .all(req.user.id);
    res.json(objs.map((o) => rowOut(o, ents.filter((e) => e.objective_id === o.id).map((e) => ({ id: e.id, kind: e.kind, payload: e.payload, createdAt: e.created_at })))));
  });

  app.post('/api/objectives', requireUser, (req, res) => {
    if (isLocked(req.user)) return res.status(403).json({ error: 'Your objectives are locked. Add comments instead.' });
    if (!validB64(req.body?.payload)) return res.status(400).json({ error: 'Invalid payload.' });
    if (db.prepare('SELECT COUNT(*) c FROM objectives WHERE user_id = ? AND year = ?').get(req.user.id, config.year).c >= 30)
      return res.status(400).json({ error: 'Too many objectives.' });
    const info = db.prepare('INSERT INTO objectives(user_id,year,payload) VALUES (?,?,?)').run(req.user.id, config.year, req.body.payload);
    res.status(201).json({ id: info.lastInsertRowid });
  });

  function ownObjective(req, res) {
    const o = db.prepare('SELECT * FROM objectives WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
    if (!o) res.status(404).json({ error: 'Not found.' });
    return o;
  }

  app.put('/api/objectives/:id', requireUser, (req, res) => {
    const o = ownObjective(req, res);
    if (!o) return;
    if (isLocked(req.user) || o.locked_at) return res.status(403).json({ error: 'Locked. Add a comment instead.' });
    if (!validB64(req.body?.payload)) return res.status(400).json({ error: 'Invalid payload.' });
    db.prepare("UPDATE objectives SET payload = ?, updated_at = ? WHERE id = ?").run(req.body.payload, iso(now()), o.id);
    res.json({ ok: true });
  });

  app.delete('/api/objectives/:id', requireUser, (req, res) => {
    const o = ownObjective(req, res);
    if (!o) return;
    if (isLocked(req.user) || o.locked_at) return res.status(403).json({ error: 'Locked.' });
    db.prepare('DELETE FROM objectives WHERE id = ?').run(o.id);
    res.json({ ok: true });
  });

  app.post('/api/objectives/lock', requireUser, (req, res) => {
    const ts = iso(now());
    db.prepare('UPDATE users SET locked_at = ? WHERE id = ? AND locked_at IS NULL').run(ts, req.user.id);
    syncLock({ ...req.user, locked_at: req.user.locked_at || ts });
    res.json({ ok: true });
  });

  app.post('/api/objectives/:id/entries', requireUser, (req, res) => {
    const o = ownObjective(req, res);
    if (!o) return;
    const { kind, payload } = req.body || {};
    if (!['comment', 'midyear_rating', 'final_rating'].includes(kind) || !validB64(payload))
      return res.status(400).json({ error: 'Invalid entry.' });
    if (!isLocked(req.user)) return res.status(403).json({ error: 'Lock your objectives before adding entries.' });
    if (kind === 'midyear_rating' && !inWindow(config.midyearRating)) return res.status(403).json({ error: 'Mid-year rating is not open.' });
    if (kind === 'final_rating' && !inWindow(config.yearendRating)) return res.status(403).json({ error: 'Year-end rating is not open.' });
    const info = db.prepare('INSERT INTO objective_entries(objective_id,user_id,kind,payload) VALUES (?,?,?,?)').run(o.id, req.user.id, kind, payload);
    res.status(201).json({ id: info.lastInsertRowid });
  });

  // ---- letter to self: editable until the user seals it (or the deadline); ciphertext withheld once sealed until the reveal date
  app.get('/api/letter', requireUser, (req, res) => {
    const l = db.prepare('SELECT payload, locked_at FROM letters WHERE user_id = ? AND year = ?').get(req.user.id, config.year);
    const deadline = letterDeadlinePassed(req.user);
    const lockAt = lockAtFor(req.user).toISOString();
    if (!l) return res.json({ exists: false, editable: !deadline, lockAt });
    if (!l.locked_at && !deadline) return res.json({ exists: true, sealed: false, editable: true, payload: l.payload, lockAt });
    if (now() < config.letterRevealDate) return res.json({ exists: true, sealed: true, revealed: false, revealDate: config.letterRevealDate.toISOString() });
    res.json({ exists: true, sealed: true, revealed: true, payload: l.payload });
  });

  app.put('/api/letter', requireUser, (req, res) => {
    const l = db.prepare('SELECT locked_at FROM letters WHERE user_id = ? AND year = ?').get(req.user.id, config.year);
    if (letterDeadlinePassed(req.user) || l?.locked_at) return res.status(403).json({ error: 'Your letter is sealed.' });
    if (!validB64(req.body?.payload)) return res.status(400).json({ error: 'Invalid payload.' });
    db.prepare(
      `INSERT INTO letters(user_id,year,payload,updated_at) VALUES (?,?,?,?)
       ON CONFLICT(user_id,year) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`
    ).run(req.user.id, config.year, req.body.payload, iso(now()));
    res.json({ ok: true });
  });

  app.post('/api/letter/seal', requireUser, (req, res) => {
    const r = db.prepare('UPDATE letters SET locked_at = ? WHERE user_id = ? AND year = ? AND locked_at IS NULL').run(iso(now()), req.user.id, config.year);
    if (!r.changes && !db.prepare('SELECT 1 FROM letters WHERE user_id = ? AND year = ?').get(req.user.id, config.year))
      return res.status(404).json({ error: 'Write your letter first.' });
    res.json({ ok: true });
  });

  // ---- unsubscribe (link from emails)
  app.get('/unsubscribe', (req, res) => {
    const id = Number(req.query.u);
    if (id && verifyUnsubscribeToken(config, id, String(req.query.t || ''))) {
      db.prepare('UPDATE users SET unsubscribed = 1 WHERE id = ?').run(id);
      return res.type('text').send('You are unsubscribed from reminders.');
    }
    res.status(400).type('text').send('Invalid link.');
  });

  app.use(express.static(publicDir, { extensions: ['html'] }));
  app.use('/api', (_req, res) => res.status(404).json({ error: 'not found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    console.error(err.message); // never log request bodies
    res.status(err.status || 500).json({ error: 'Something went wrong.' });
  });
  return app;
}
