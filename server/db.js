import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  hint_question TEXT NOT NULL,
  kdf_salt TEXT NOT NULL,
  kdf_params TEXT NOT NULL,
  auth_hash TEXT NOT NULL,
  personal_lock_at TEXT,            -- late signups: signup + window
  locked_at TEXT,                   -- priority lock (user pressed lock)
  unsubscribed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT
);
CREATE TABLE IF NOT EXISTS objectives (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  payload TEXT NOT NULL,            -- base64 iv||ciphertext
  locked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS letters (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  locked_at TEXT,
  PRIMARY KEY (user_id, year)
);
CREATE TABLE IF NOT EXISTS objective_entries (
  id INTEGER PRIMARY KEY,
  objective_id INTEGER NOT NULL REFERENCES objectives(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('comment','midyear_rating','final_rating')),
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS reminder_log (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  sent_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);

-- Immutability: once locked, the original text can never change (API also enforces this).
CREATE TRIGGER IF NOT EXISTS objectives_immutable_update
BEFORE UPDATE OF payload ON objectives
WHEN OLD.locked_at IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'objective is locked'); END;

CREATE TRIGGER IF NOT EXISTS objectives_immutable_delete
BEFORE DELETE ON objectives
WHEN OLD.locked_at IS NOT NULL AND (SELECT COUNT(*) FROM users WHERE id = OLD.user_id) > 0
BEGIN SELECT RAISE(ABORT, 'objective is locked'); END;

CREATE TRIGGER IF NOT EXISTS letters_immutable_update
BEFORE UPDATE OF payload ON letters
WHEN OLD.locked_at IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'letter is locked'); END;

CREATE TRIGGER IF NOT EXISTS entries_append_only_update
BEFORE UPDATE ON objective_entries
BEGIN SELECT RAISE(ABORT, 'entries are append-only'); END;
`;

export function openDb(dbPath) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  return db;
}
