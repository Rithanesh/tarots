import Database from 'better-sqlite3'
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

export type Db = Database.Database

export interface Migration { version: number; sql: string }

export function openDb(path: string): Db {
  mkdirSync(dirname(path), { recursive: true })
  const db = new Database(path)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 3000')
  return db
}

/** Forward-only migrations tracked in PRAGMA user_version. Copies the DB file before migrating an existing one. */
export function migrate(db: Db, dbPath: string, migrations: Migration[]): { from: number; to: number } {
  const from = db.pragma('user_version', { simple: true }) as number
  const pending = migrations.filter((m) => m.version > from).sort((a, b) => a.version - b.version)
  if (!pending.length) return { from, to: from }
  if (from > 0 && dbPath !== ':memory:' && existsSync(dbPath)) {
    db.pragma('wal_checkpoint(TRUNCATE)')
    copyFileSync(dbPath, `${dbPath}.bak-v${from}`)
  }
  for (const m of pending) {
    db.transaction(() => {
      db.exec(m.sql)
      db.pragma(`user_version = ${m.version}`)
    })()
  }
  return { from, to: pending[pending.length - 1].version }
}

export const CATALOG_MIGRATIONS: Migration[] = [
  {
    version: 1,
    sql: `
CREATE TABLE profiles (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, avatar TEXT NOT NULL DEFAULT '🌙', description TEXT NOT NULL DEFAULT '',
  pin_hash TEXT, created_at INTEGER NOT NULL, last_active INTEGER, deleted_at INTEGER
);
CREATE TABLE cards (id TEXT PRIMARY KEY, json TEXT NOT NULL, review_status TEXT NOT NULL);
CREATE TABLE spreads (id TEXT PRIMARY KEY, json TEXT NOT NULL);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`
  }
]

export const PROFILE_MIGRATIONS: Migration[] = [
  {
    version: 1,
    sql: `
CREATE TABLE profile_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE readings (
  id TEXT PRIMARY KEY, mode TEXT NOT NULL, spread_id TEXT NOT NULL, spread_json TEXT NOT NULL,
  question TEXT NOT NULL DEFAULT '', state TEXT NOT NULL, depth TEXT NOT NULL, deck_id TEXT NOT NULL,
  deck_order_json TEXT, picks_json TEXT NOT NULL DEFAULT '[]', revealed_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE drawn_cards (
  reading_id TEXT NOT NULL REFERENCES readings(id) ON DELETE CASCADE,
  position_index INTEGER NOT NULL, card_id TEXT NOT NULL, is_reversed INTEGER NOT NULL,
  PRIMARY KEY (reading_id, position_index)
);
CREATE TABLE interpretations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reading_id TEXT NOT NULL REFERENCES readings(id) ON DELETE CASCADE,
  source TEXT NOT NULL CHECK (source IN ('rules','ai')), model_id TEXT, depth TEXT NOT NULL,
  prompt_version TEXT, content_json TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE journal_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '', reading_id TEXT REFERENCES readings(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE VIRTUAL TABLE journal_fts USING fts5(title, body, tags, content='journal_entries', content_rowid='id');
CREATE TRIGGER journal_ai AFTER INSERT ON journal_entries BEGIN
  INSERT INTO journal_fts(rowid, title, body, tags) VALUES (new.id, new.title, new.body, new.tags);
END;
CREATE TRIGGER journal_ad AFTER DELETE ON journal_entries BEGIN
  INSERT INTO journal_fts(journal_fts, rowid, title, body, tags) VALUES ('delete', old.id, old.title, old.body, old.tags);
END;
CREATE TRIGGER journal_au AFTER UPDATE ON journal_entries BEGIN
  INSERT INTO journal_fts(journal_fts, rowid, title, body, tags) VALUES ('delete', old.id, old.title, old.body, old.tags);
  INSERT INTO journal_fts(rowid, title, body, tags) VALUES (new.id, new.title, new.body, new.tags);
END;
CREATE TABLE conversation_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reading_id TEXT NOT NULL REFERENCES readings(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user','assistant')), content TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE daily_cards (date TEXT PRIMARY KEY, card_id TEXT NOT NULL, is_reversed INTEGER NOT NULL, deck_id TEXT NOT NULL);
CREATE TABLE favorite_cards (card_id TEXT PRIMARY KEY, is_favorite INTEGER NOT NULL DEFAULT 1, note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
CREATE TABLE custom_spreads (id TEXT PRIMARY KEY, json TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX idx_readings_created ON readings(created_at DESC);
CREATE INDEX idx_drawn_card ON drawn_cards(card_id);
`
  },
  {
    version: 2,
    sql: `
CREATE TABLE daily_reflections (
  date TEXT PRIMARY KEY,
  card_id TEXT NOT NULL,
  is_reversed INTEGER NOT NULL,
  text TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'ai',
  created_at INTEGER NOT NULL
);
CREATE TABLE period_summaries (
  period TEXT NOT NULL CHECK (period IN ('weekly','monthly')),
  period_key TEXT NOT NULL,
  journal_id INTEGER REFERENCES journal_entries(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (period, period_key)
);
`
  },
  {
    version: 3,
    sql: `ALTER TABLE readings ADD COLUMN notes TEXT NOT NULL DEFAULT '';`
  }
]
