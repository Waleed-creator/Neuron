import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { beforeAll, describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'neuron-crash-'));
const writer = path.join(dir, 'crash-writer.js');

// Starts the writer, kills it without warning once it has committed some writes, and
// returns the highest write it reported as committed.
function writeAndCrash(file: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [writer, file], { stdio: ['ignore', 'pipe', 'ignore'] });
    let committed = 0;
    let buffered = '';
    child.stdout.on('data', (chunk) => {
      buffered += chunk;
      const lines = buffered.split('\n');
      buffered = lines.pop() ?? '';
      for (const line of lines) committed = Number(line);
      if (committed >= 20) child.kill('SIGKILL');
    });
    child.once('exit', () => resolve(committed));
    child.once('error', reject);
  });
}

describe('database after a crash', () => {
  beforeAll(async () => {
    await build({ entryPoints: [path.join(__dirname, 'fixtures/crash-writer.ts')], bundle: true, platform: 'node', outfile: writer, logLevel: 'warning' });
  });

  it('is intact and keeps every committed write, crash after crash', async () => {
    const file = path.join(dir, 'neuron.db');
    let expected = 0;
    for (let round = 0; round < 5; round++) {
      // Each round's writer counts from 1 again; the table keeps the writes of every round.
      const committed = await writeAndCrash(file);
      expect(committed).toBeGreaterThanOrEqual(20);

      const db = openDatabase(file);
      expect(db.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
      const actions = (db.prepare("SELECT action FROM audit_log WHERE actor = 'crash-test'").all() as { action: string }[]).map((r) => r.action);
      db.close();

      // Every write reported as committed is there (one more may have landed after the
      // last report, just before the kill).
      expected += committed;
      expect(actions.length).toBeGreaterThanOrEqual(expected);
      expected = actions.length;
    }
  }, 60_000);
});
