// Runs inside the test VM at every boot (see run.mjs). It opens the database the last power
// cut left behind the way the core does (openDatabase), reports what it finds, then writes
// as fast as it can and reports each write once its commit has returned.
import fs from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../../core/src/db';

const out = fs.openSync('/dev/virtio-ports/neuron', 'w');
const say = (line: string) => fs.writeSync(out, `${line}\n`);
const file = process.argv[2];

// The host attaches a tiny disk with serial 'neuronmode'; its first bytes say the mode.
let mode = 'full';
try {
  const fd = fs.openSync('/dev/disk/by-id/virtio-neuronmode', 'r');
  const head = Buffer.alloc(8);
  fs.readSync(fd, head, 0, 8, 0);
  mode = head.toString('latin1').replace(/[^a-z]/g, '') || 'full';
} catch {
  // No mode disk: a normal round.
}
say(`MODE ${mode}`);

const existed = fs.existsSync(file);
let db: DatabaseSync;
try {
  db = openDatabase(file);
} catch (error) {
  say(`CHECK open-failed:${String(error).replace(/\s+/g, '_')} 0`);
  process.exit(1);
}
if (existed) {
  const rows = db.prepare('PRAGMA integrity_check').all() as { integrity_check: string }[];
  const { n } = db.prepare("SELECT count(*) AS n FROM audit_log WHERE actor = 'power-cut'").get() as { n: number };
  say(`CHECK ${rows.map((r) => r.integrity_check).join('|').replace(/\s+/g, '_')} ${n}`);
} else {
  say('CHECK new 0');
}

// The control round: no fsync, so a power cut has to lose commits, or the test cannot see one.
if (mode === 'off') db.exec('PRAGMA synchronous = OFF');

const insert = db.prepare("INSERT INTO audit_log (actor, action) VALUES ('power-cut', ?)");
for (let i = 1; ; i++) {
  insert.run(`write ${i}`);
  say(`W ${i}`);
}
