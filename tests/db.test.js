import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';

function seed(db) {
  db.prepare(`INSERT INTO users(id,first_name,last_name,email,hint_question,kdf_salt,kdf_params,auth_hash) VALUES (1,'a','b','a@b.c','q','s','{}','h')`).run();
  db.prepare(`INSERT INTO objectives(id,user_id,year,payload) VALUES (1,1,2027,'ct')`).run();
}

test('draft objectives are editable; locked ones are immutable', () => {
  const db = openDb(':memory:');
  seed(db);
  db.prepare(`UPDATE objectives SET payload='ct2' WHERE id=1`).run();
  db.prepare(`UPDATE objectives SET locked_at=datetime('now') WHERE id=1`).run();
  assert.throws(() => db.prepare(`UPDATE objectives SET payload='x' WHERE id=1`).run(), /locked/);
  assert.throws(() => db.prepare(`DELETE FROM objectives WHERE id=1`).run(), /locked/);
});

test('entries are append-only', () => {
  const db = openDb(':memory:');
  seed(db);
  db.prepare(`INSERT INTO objective_entries(objective_id,user_id,kind,payload) VALUES (1,1,'comment','c')`).run();
  assert.throws(() => db.prepare(`UPDATE objective_entries SET payload='y'`).run(), /append-only/);
});

test('deleting an account cascades even with locked objectives', () => {
  const db = openDb(':memory:');
  seed(db);
  db.prepare(`UPDATE objectives SET locked_at=datetime('now') WHERE id=1`).run();
  db.prepare(`DELETE FROM users WHERE id=1`).run();
  assert.equal(db.prepare(`SELECT COUNT(*) c FROM objectives`).get().c, 0);
});
