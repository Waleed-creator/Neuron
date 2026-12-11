// The DB, WAL and Hub key can span directories. Record each rename before doing it.
// On error or interrupted shutdown, undo the moves before any caller reopens SQLite.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

type Move = [from: string, to: string];

function syncDirectory(dir: string) {
  if (process.platform === 'win32') return; // Windows does not open directories as file descriptors.
  const fd = fs.openSync(dir, 'r');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}

function move(from: string, to: string) {
  fs.renameSync(from, to);
  syncDirectory(path.dirname(to));
  if (path.dirname(from) !== path.dirname(to)) syncDirectory(path.dirname(from));
}

function writeJournal(file: string, moves: Move[]) {
  fs.writeFileSync(file + '.tmp', JSON.stringify(moves), {mode: 0o600, flush: true});
  move(file + '.tmp', file);
}

function rollBack(file: string) {
  const moves: Move[] = JSON.parse(fs.readFileSync(file, 'utf8'));
  while (moves.length) {
    const [from, to] = moves[moves.length - 1];
    if (!fs.existsSync(from)) move(to, from);
    moves.pop();
    writeJournal(file, moves);
  }
  fs.unlinkSync(file);
  syncDirectory(path.dirname(file));
}

// A process crash releases the SQLite lock automatically. Readers (the running core and
// set-backup-dir) coexist. A restore needs exclusive access through the last rename.
export function lockDataFiles(dbFile: string, exclusive = false): DatabaseSync {
  fs.mkdirSync(path.dirname(dbFile), {recursive: true, mode: 0o700});
  const lock = new DatabaseSync(dbFile + '.guard');
  try {
    const journal = dbFile + '.restore-journal';
    if (exclusive) {
      lock.exec('BEGIN EXCLUSIVE');
      if (fs.existsSync(journal)) rollBack(journal);
    } else {
      for (;;) {
        lock.exec('BEGIN');
        lock.prepare('PRAGMA user_version').get();
        if (!fs.existsSync(journal)) break;
        lock.exec('ROLLBACK; BEGIN EXCLUSIVE');
        if (fs.existsSync(journal)) rollBack(journal);
        lock.exec('COMMIT');
      }
    }
    return lock;
  } catch (error) {
    lock.close();
    throw error;
  }
}

export function replaceDataFiles(dbFile: string, stagedDb: string, keyFile?: string, stagedKey?: string) {
  const journal = dbFile + '.restore-journal';
  const moves: Move[] = [];
  function rename(from: string, to: string) {
    if (fs.existsSync(to) || !fs.lstatSync(from).isFile()) throw new Error('Unexpected restore file: ' + to);
    moves.push([path.resolve(from), path.resolve(to)]);
    writeJournal(journal, moves);
    move(from, to);
  }
  function preserve(live: string, kept: string) {
    if (fs.existsSync(kept)) rename(kept, kept + '.previous');
    if (fs.existsSync(live)) rename(live, kept);
  }

  const entries = ['', '-wal', '-shm'].map(suffix => [dbFile + suffix, dbFile + '.before-restore' + suffix]);
  if (keyFile && stagedKey) entries.push([keyFile, keyFile + '.before-restore']);
  try {
    for (const [live, kept] of entries) {
      fs.rmSync(kept + '.previous', {force: true}); // leftover after a committed restore
      preserve(live, kept);
    }
    if (keyFile && stagedKey) rename(stagedKey, keyFile);
    rename(stagedDb, dbFile);
    fs.unlinkSync(journal);
    syncDirectory(path.dirname(journal));
  } catch (error) {
    if (fs.existsSync(journal)) rollBack(journal);
    throw error;
  }
  // The commit is durable. A stale undo copy can be removed on the next restore.
  for (const [, kept] of entries) {
    try { fs.rmSync(kept + '.previous', {force: true}); }
    catch (error) { process.emitWarning(`Could not remove previous restore copy: ${error}`); }
  }
}
