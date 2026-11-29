// Writes to the database as fast as it can and prints the number of each write once its
// commit has returned. The crash test kills this process mid-write.
import { openDatabase } from '../../src/db';

const db = openDatabase(process.argv[2]);
const insert = db.prepare("INSERT INTO audit_log (actor, action) VALUES ('crash-test', ?)");
for (let i = 1; ; i++) {
  insert.run(`write ${i}`);
  process.stdout.write(`${i}\n`);
}
