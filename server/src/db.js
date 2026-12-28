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

    CREATE TABLE IF NOT EXISTS board_members (
      board_id   INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role       TEXT    NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
      created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      PRIMARY KEY (board_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_board_members_user_id ON board_members(user_id);
    -- Boards created before memberships existed.
    INSERT OR IGNORE INTO board_members (board_id, user_id, role, created_at)
      SELECT id, owner_id, 'owner', created_at FROM boards;

    CREATE TABLE IF NOT EXISTS board_invites (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      board_id      INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      invited_email TEXT    NOT NULL COLLATE NOCASE,
      role          TEXT    NOT NULL CHECK (role IN ('editor', 'viewer')),
      invited_by    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status        TEXT    NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'accepted', 'declined')),
      created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_board_invites_pending
      ON board_invites(board_id, invited_email) WHERE status = 'pending';
    CREATE INDEX IF NOT EXISTS idx_board_invites_email ON board_invites(invited_email);

    CREATE TABLE IF NOT EXISTS card_assignees (
      card_id     INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
      user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      assigned_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      PRIMARY KEY (card_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_card_assignees_user_id ON card_assignees(user_id);

    CREATE TABLE IF NOT EXISTS card_comments (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      card_id    INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
      author_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body       TEXT    NOT NULL,
      created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE INDEX IF NOT EXISTS idx_card_comments_card_id ON card_comments(card_id);

    CREATE TABLE IF NOT EXISTS notifications (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      actor_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
      board_id     INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      card_id      INTEGER REFERENCES cards(id) ON DELETE SET NULL,
      type         TEXT    NOT NULL CHECK (type IN ('invite', 'role', 'assignment', 'comment')),
      message      TEXT    NOT NULL,
      read_at      TEXT,
      created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_id, id);
    CREATE INDEX IF NOT EXISTS idx_notifications_unread
      ON notifications(recipient_id) WHERE read_at IS NULL;
    CREATE INDEX IF NOT EXISTS idx_notifications_board_id ON notifications(board_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_card_id ON notifications(card_id);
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
