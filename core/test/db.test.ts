import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { migrate, openDatabase, schemaVersion } from '../src/db';
import { migrations, type Migration } from '../src/migrations';

const open: DatabaseSync[] = [];
const tempDb = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'neuron-db-')), 'data', 'neuron.db');
const track = (db: DatabaseSync) => (open.push(db), db);
const pragma = (db: DatabaseSync, name: string) => Object.values(db.prepare(`PRAGMA ${name}`).get() as object)[0];
const tables = (db: DatabaseSync) =>
  (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((r) => r.name);

afterEach(() => {
  for (const db of open.splice(0)) if (db.isOpen) db.close();
});

describe('database', () => {
  it('is created private, durable and up to date', () => {
    const file = tempDb();
    const db = track(openDatabase(file));
    expect(schemaVersion(db)).toBe(migrations.length);
    expect(tables(db)).toContain('audit_log');
    expect(pragma(db, 'journal_mode')).toBe('wal');
    expect(pragma(db, 'synchronous')).toBe(2); // FULL
    expect(pragma(db, 'foreign_keys')).toBe(1);
    if (process.platform !== 'win32') {
      expect(fs.statSync(file).mode & 0o777).toBe(0o600);
      expect(fs.statSync(path.dirname(file)).mode & 0o777).toBe(0o700);
    }
  });

  it('keeps its data and does not migrate again when reopened', () => {
    const file = tempDb();
    const first = track(openDatabase(file));
    first.prepare('INSERT INTO audit_log (actor, action) VALUES (?, ?)').run('test', 'kept');
    first.close();

    const again = track(openDatabase(file));
    expect(schemaVersion(again)).toBe(migrations.length);
    expect(again.prepare('SELECT action FROM audit_log').all()).toEqual([{ action: 'kept' }]);
  });

  it('numbers its migrations 1, 2, 3 ... without gaps', () => {
    expect(migrations.map((m) => m.version)).toEqual(migrations.map((_, i) => i + 1));
  });
});

describe('migrations', () => {
  const good: Migration = { version: 1, name: 'notes', sql: 'CREATE TABLE notes (text TEXT) STRICT;' };

  it('roll back a migration that fails, leaving the database as it was', () => {
    const db = track(openDatabase(tempDb(), [good]));
    const broken: Migration = {
      version: 2,
      name: 'half done',
      sql: 'CREATE TABLE tags (name TEXT) STRICT; INSERT INTO no_such_table VALUES (1);',
    };
    expect(() => migrate(db, [good, broken])).toThrow('migration 2 (half done) failed');
    expect(schemaVersion(db)).toBe(1);
    expect(tables(db)).not.toContain('tags');
  });

  it('refuse a database written by a newer NEURON', () => {
    const file = tempDb();
    track(openDatabase(file, [good])).close();
    expect(() => openDatabase(file, [])).toThrow('the database is from a newer NEURON (schema 1, this core knows 0)');
  });
});

describe('migration 4', () => {
  it('counts the recovery keys of existing users as saved', () => {
    const file = tempDb();
    const before = openDatabase(file, migrations.slice(0, 3));
    before.prepare("INSERT INTO users (username, name, role, password_hash) VALUES ('waleed', 'W', 'owner', 'x')").run();
    before.close();
    const after = track(openDatabase(file));
    expect(after.prepare('SELECT recovery_confirmed FROM users').get()).toEqual({ recovery_confirmed: 1 });
  });
});
