import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const { loadSqliteOpener } = await import(pathToFileURL(resolve(root, 'lib/message-search/sqlite.js')));
  const open = loadSqliteOpener();
  assert.equal(open, loadSqliteOpener());
  const dir = await mkdtemp(join(tmpdir(), 'sqlite-'));
  const file = join(dir, 'rows.sqlite');
  const db = open(file, { immediate: true });
  const other = open(file);
  try {
    db.exec('CREATE TABLE data(id INTEGER PRIMARY KEY,body BLOB)');
    other.exec('PRAGMA busy_timeout=1');
    const insert = 'INSERT INTO data VALUES(?,?)';
    const result = {};
    assert.equal(db.transaction(() => {
      assert.throws(() => other.run(insert, [2, null]), /locked/);
      db.run(insert, [1, new Uint8Array([0, 255])]);
      return result;
    }), result);
    const reason = new Error('rollback');
    assert.throws(() => db.transaction(() => {
      db.run(insert, [3, null]);
      throw reason;
    }), error => error === reason);
    assert.equal(other.get('SELECT * FROM data WHERE id=?', [3]), null);
    const rows = [...db.iterate('SELECT * FROM data')];
    assert.equal(rows.length, 1);
    assert.deepEqual(rows, other.all('SELECT * FROM data'));
    return rows;
  } finally { db.close(); other.close(); await rm(dir, { recursive: true, force: true }); }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('SQLite immediate reservation, rollback, iterator, binary rows and transaction identity match');
