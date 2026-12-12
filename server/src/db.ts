import Database from "better-sqlite3";

export type DB = Database.Database;

// Plain SQL with no SQLite-only features beyond AUTOINCREMENT/BLOB, so it ports to Postgres.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  page_count INTEGER NOT NULL,
  chunk_count INTEGER NOT NULL,
  size_bytes INTEGER NOT NULL,
  stored_path TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, name)
);
CREATE TABLE IF NOT EXISTS chunks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  page INTEGER NOT NULL,
  idx INTEGER NOT NULL,
  text TEXT NOT NULL,
  embedding BLOB NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chunks_user ON chunks(user_id);
CREATE INDEX IF NOT EXISTS idx_chunks_doc ON chunks(document_id);

-- Saved questions and answers. A turn that cited a document is deleted when that document is
-- deleted or replaced (see chat_turn_docs), so history never keeps text from a removed version.
CREATE TABLE IF NOT EXISTS chat_turns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  answer_json TEXT NOT NULL,
  document_id INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_turns_user ON chat_turns(user_id, id);
CREATE TABLE IF NOT EXISTS chat_turn_docs (
  turn_id INTEGER NOT NULL REFERENCES chat_turns(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL,
  document_id INTEGER NOT NULL,
  PRIMARY KEY (turn_id, document_id)
);
CREATE INDEX IF NOT EXISTS idx_turn_docs_doc ON chat_turn_docs(user_id, document_id);
`;

/** Columns added after the first schema. Added in place so an existing data/ directory keeps working. */
const ADDED_COLUMNS: [table: string, column: string, ddl: string][] = [
  ["documents", "kind", "TEXT NOT NULL DEFAULT 'pdf'"],
  ["documents", "sha256", "TEXT NOT NULL DEFAULT ''"],
  ["documents", "outline", "TEXT NOT NULL DEFAULT '[]'"],
  ["documents", "suggestions", "TEXT NOT NULL DEFAULT '[]'"],
  ["chunks", "location", "TEXT NOT NULL DEFAULT ''"],
];

export function openDb(file: string): DB {
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  db.exec(SCHEMA);
  for (const [table, column, ddl] of ADDED_COLUMNS) {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
  }
  return db;
}
