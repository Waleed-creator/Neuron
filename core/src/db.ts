import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { migrations as allMigrations, type Migration } from './migrations';

// Opens (creating if needed) the core's database and brings its schema up to date.
// Only this user can read it: the file is 0600 in a 0700 directory.
export function openDatabase(file: string, migrations: Migration[] = allMigrations): DatabaseSync {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  try {
    fs.chmodSync(file, 0o600);
    db.exec('PRAGMA journal_mode = WAL');
    // Every commit is on disk before it returns: a crash or power cut loses nothing committed.
    db.exec('PRAGMA synchronous = FULL');
    db.exec('PRAGMA foreign_keys = ON');
    db.exec('PRAGMA busy_timeout = 5000');
    migrate(db, migrations);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function schemaVersion(db: DatabaseSync): number {
  return (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
}

// Applies the migrations the database does not have yet, each in its own transaction:
// one that fails leaves the database exactly as it was before it.
export function migrate(db: DatabaseSync, migrations: Migration[]): void {
  const current = schemaVersion(db);
  if (current > migrations.length) {
    throw new Error(`the database is from a newer NEURON (schema ${current}, this core knows ${migrations.length})`);
  }
  for (const migration of migrations.slice(current)) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(migration.sql);
      db.exec(`PRAGMA user_version = ${migration.version}`);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`migration ${migration.version} (${migration.name}) failed: ${reason}`, { cause: error });
    }
  }
}
