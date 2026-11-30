export interface Migration {
  version: number;
  name: string;
  sql: string;
}

// Append only: a migration that has shipped never changes. Every schema change is a new
// migration with the next version number.
export const migrations: Migration[] = [
  {
    version: 1,
    name: 'audit log',
    sql: `
      CREATE TABLE audit_log (
        id     INTEGER PRIMARY KEY,
        at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        actor  TEXT NOT NULL,
        action TEXT NOT NULL,
        detail TEXT
      ) STRICT;
    `,
  },
  {
    version: 2,
    name: 'settings',
    sql: `
      CREATE TABLE settings (
        key        TEXT PRIMARY KEY,
        value      TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      ) STRICT;
    `,
  },
  {
    version: 3,
    name: 'users and sessions',
    sql: `
      CREATE TABLE users (
        id                INTEGER PRIMARY KEY,
        username          TEXT NOT NULL UNIQUE,
        name              TEXT NOT NULL,
        role              TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'member', 'child')),
        password_hash     TEXT NOT NULL,
        recovery_hash     TEXT,
        failed_logins     INTEGER NOT NULL DEFAULT 0,
        locked_until      INTEGER,
        created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      ) STRICT;

      -- Only a hash of each session token is stored: a copy of the database cannot sign in.
      CREATE TABLE sessions (
        token_hash  TEXT PRIMARY KEY,
        user_id     INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        created_at  INTEGER NOT NULL,
        expires_at  INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX sessions_user ON sessions (user_id);
    `,
  },
  {
    version: 4,
    name: 'recovery key confirmation',
    // 0 from the moment a recovery key is made until its owner says it is saved. Keys made
    // before this migration were already shown and confirmed on screen.
    sql: `
      ALTER TABLE users ADD COLUMN recovery_confirmed INTEGER NOT NULL DEFAULT 1 CHECK (recovery_confirmed IN (0, 1));
    `,
  },
  {
    version: 5,
    name: 'devices',
    sql: `
      -- Phones paired with this Hub. A device proves itself with its own P-256 key, which
      -- never leaves the phone: only the public half is stored here.
      CREATE TABLE devices (
        id            TEXT PRIMARY KEY,
        user_id       INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        name          TEXT NOT NULL,
        platform      TEXT NOT NULL,
        public_key    BLOB NOT NULL,
        status        TEXT NOT NULL CHECK (status IN ('pending', 'active', 'revoked', 'denied')),
        created_at    INTEGER NOT NULL,
        approved_by   TEXT,
        last_seen_at  INTEGER,
        ended_at      INTEGER
      ) STRICT;
      CREATE INDEX devices_user ON devices (user_id);

      -- The one-time codes in the desktop's pairing QR. Only a hash is stored.
      CREATE TABLE pairing_codes (
        code_hash   TEXT PRIMARY KEY,
        user_id     INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        expires_at  INTEGER NOT NULL,
        used_at     INTEGER
      ) STRICT;

      -- What a device signs to get a token: random, short-lived, used once.
      CREATE TABLE device_challenges (
        challenge   TEXT PRIMARY KEY,
        device_id   TEXT NOT NULL REFERENCES devices (id) ON DELETE CASCADE,
        expires_at  INTEGER NOT NULL
      ) STRICT;

      -- A device's short-lived access tokens. Only a hash is stored.
      CREATE TABLE device_tokens (
        token_hash  TEXT PRIMARY KEY,
        device_id   TEXT NOT NULL REFERENCES devices (id) ON DELETE CASCADE,
        expires_at  INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX device_tokens_device ON device_tokens (device_id);
    `,
  },
];
