import cron from 'node-cron';
import { emails } from '../emails.js';
import { unsubscribeToken } from '../tokens.js';

const iso = (d) => d.toISOString().slice(0, 19).replace('T', ' ');
const DAY = 86400000;
const fmt = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

// Locks anything past its deadline (global LOCK_DATE or a late signup's personal window).
export function autoLock(db, config, now = new Date()) {
  const ts = iso(now);
  db.prepare("UPDATE users SET locked_at = ? WHERE locked_at IS NULL AND COALESCE(personal_lock_at, ?) <= ?").run(
    ts, iso(config.lockDate), ts
  );
  db.prepare('UPDATE objectives SET locked_at = ? WHERE locked_at IS NULL AND user_id IN (SELECT id FROM users WHERE locked_at IS NOT NULL)').run(ts);
  // Letters freeze only at the deadline (their own Seal button handles early sealing), not on the objectives' priority lock.
  db.prepare('UPDATE letters SET locked_at = ? WHERE locked_at IS NULL AND user_id IN (SELECT id FROM users WHERE COALESCE(personal_lock_at, ?) <= ?)').run(ts, iso(config.lockDate), ts);
}

export async function runReminders({ db, config, mailer, now = new Date() }) {
  const sent = [];
  const users = db.prepare('SELECT * FROM users WHERE unsubscribed = 0').all();
  const logged = (id, kind) => db.prepare('SELECT COUNT(*) c FROM reminder_log WHERE user_id = ? AND kind = ?').get(id, kind).c;
  const lastLog = (id, kind) => db.prepare('SELECT MAX(sent_at) t FROM reminder_log WHERE user_id = ? AND kind = ?').get(id, kind).t;
  const year = config.year;

  for (const u of users) {
    const ctx = {
      year,
      appUrl: config.baseUrl + '/app',
      lockDateText: fmt(config.lockDate),
      letterRevealText: fmt(config.letterRevealDate),
      unsubscribeUrl: `${config.baseUrl}/unsubscribe?u=${u.id}&t=${unsubscribeToken(config, u.id)}`,
    };
    const due = [];
    const created = new Date(u.created_at.replace(' ', 'T') + 'Z');
    const hasObjectives = db.prepare('SELECT COUNT(*) c FROM objectives WHERE user_id = ?').get(u.id).c > 0;

    // Kickoff: no objectives, 3 days after signup, then once more 14 days later (max 2).
    if (!hasObjectives && !u.locked_at) {
      const n = logged(u.id, 'kickoff');
      if (n === 0 && now - created >= 3 * DAY) due.push('kickoff');
      else if (n === 1 && now - new Date(lastLog(u.id, 'kickoff').replace(' ', 'T') + 'Z') >= 14 * DAY) due.push('kickoff');
    }
    if (hasObjectives && now >= new Date(`${year}-07-01T00:00:00Z`) && now < new Date(`${year}-08-01T00:00:00Z`) && !logged(u.id, 'midyear')) due.push('midyear');
    if (hasObjectives && now >= new Date(`${year}-12-20T00:00:00Z`) && !logged(u.id, 'yearend')) due.push('yearend');

    for (const kind of due) {
      const { subject, text } = emails[kind](u, ctx);
      await mailer.send({ to: u.email, subject, text });
      db.prepare('INSERT INTO reminder_log(user_id,kind,sent_at) VALUES (?,?,?)').run(u.id, kind, iso(now));
      sent.push({ userId: u.id, kind });
    }
  }
  return sent;
}

export function scheduleJobs({ db, config, mailer }) {
  // Daily at 06:00 server time.
  cron.schedule('0 6 * * *', async () => {
    try {
      autoLock(db, config);
      await runReminders({ db, config, mailer });
      db.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')").run();
    } catch (e) {
      console.error('daily job failed:', e.message);
    }
  });
}
