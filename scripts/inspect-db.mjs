// Read-only look at what the server actually stores. Goal text is ciphertext, so it is NOT readable here (by design).
// Usage: npm run db:inspect            (summary)
//        npm run db:inspect -- --raw   (also show the start of each encrypted payload)
import Database from 'better-sqlite3';
import 'dotenv/config';

const path = process.env.DB_PATH || './data/objectives.db';
const raw = process.argv.includes('--raw');
const db = new Database(path, { readonly: true, fileMustExist: true });
const cut = (s) => (s.length > 32 ? s.slice(0, 32) + '…' : s);

console.log(`Database: ${path}\n`);
const users = db.prepare('SELECT id, first_name, last_name, email, created_at, last_login_at, locked_at, personal_lock_at, unsubscribed FROM users ORDER BY id').all();
console.log(`Users (${users.length}):`);
console.table(users);

const per = db.prepare(`
  SELECT u.id AS user_id, u.email,
    (SELECT COUNT(*) FROM objectives o WHERE o.user_id = u.id) AS objectives,
    (SELECT COUNT(*) FROM objective_entries e WHERE e.user_id = u.id) AS entries,
    (SELECT CASE WHEN l.locked_at IS NULL THEN 'draft' ELSE 'sealed' END FROM letters l WHERE l.user_id = u.id) AS letter
  FROM users u ORDER BY u.id`).all();
console.log('Per user:');
console.table(per);

if (raw) {
  console.log('Encrypted objective payloads:');
  console.table(db.prepare('SELECT id, user_id, locked_at, payload FROM objectives ORDER BY id').all().map((r) => ({ ...r, payload: cut(r.payload) })));
}
console.log('reminders sent:', db.prepare('SELECT COUNT(*) c FROM reminder_log').get().c);
