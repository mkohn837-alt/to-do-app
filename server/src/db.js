import Database from 'better-sqlite3';

export function openDb(file = process.env.DATABASE_FILE || 'data.db') {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT    NOT NULL,
      created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS boards (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title       TEXT    NOT NULL,
      cover_color TEXT    NOT NULL DEFAULT 'blue',
      created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE INDEX IF NOT EXISTS idx_boards_owner_id ON boards(owner_id);

    CREATE TABLE IF NOT EXISTS lists (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      board_id    INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      title       TEXT    NOT NULL,
      position    INTEGER NOT NULL,
      created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE INDEX IF NOT EXISTS idx_lists_board_position ON lists(board_id, position);

    CREATE TABLE IF NOT EXISTS cards (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      board_id    INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      list_id     INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
      title       TEXT    NOT NULL,
      description TEXT,
      due_date    TEXT,
      labels      TEXT    NOT NULL DEFAULT '[]',
      position    INTEGER NOT NULL,
      created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE INDEX IF NOT EXISTS idx_cards_list_position ON cards(list_id, position);
    CREATE INDEX IF NOT EXISTS idx_cards_board_id ON cards(board_id);

    CREATE TABLE IF NOT EXISTS checklist_items (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      card_id   INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
      text      TEXT    NOT NULL,
      completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
      position  INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_checklist_items_card_position
      ON checklist_items(card_id, position);
  `);
  // Databases created before these columns existed keep their old cards table above.
  addColumnIfMissing(db, 'cards', 'due_date', 'TEXT');
  addColumnIfMissing(db, 'cards', 'labels', "TEXT NOT NULL DEFAULT '[]'");
  return db;
}

function addColumnIfMissing(db, table, column, definition) {
  const exists = db.pragma(`table_info(${table})`).some(({ name }) => name === column);
  if (!exists) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}
