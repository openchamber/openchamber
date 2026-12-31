import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/opencode/${name}.js`)));
const { topUpV1Migration } = await load('v1-migration-topup');
const root = mkdtempSync(resolve(tmpdir(), 'migration-'));
const dbPath = resolve(root, 'live.db');
const db = new DatabaseSync(dbPath);
const top = runOpenCode => topUpV1Migration({ dbPath, launch: { binary: process.execPath }, runOpenCode });
const rows = sql => db.prepare(sql).all().map(row => row.id);
const watermark = () => db.prepare('select time_updated from kv').get().time_updated;
try {
  assert.equal((await top(assert.fail)).reason, 'no-v1-sessions');
  db.exec(`create table migration(id text primary key);
    create table project(id text primary key);
    create table session(id text primary key, time_updated integer);
    create table message(session_id text);
    create table part(session_id text);
    create table session_v2(id text primary key);
    create table session_message(session_id text primary key);
    create table event_sequence(aggregate_id text primary key);
    create table kv(key text primary key, value text, time_created integer, time_updated integer);
    insert into kv values ('migration.v1-v2','{',0,10);
    insert into session values ('a',11), ('b',12), ('c',5), ('d',20);
    insert into session_v2 values ('d');`);
  assert.equal((await top(assert.fail)).reason, 'migration-not-completed');
  db.exec(`update kv set value='{"phase":"completed"}'`);
  let scratch;
  const convert = (ids, extra = '') => async copy => {
    scratch = copy.dataHome;
    assert.notEqual(copy.dbPath, dbPath);
    const working = new DatabaseSync(copy.dbPath);
    try {
      assert.deepEqual(working.prepare('select id from session order by id').all().map(row => row.id), ids);
      working.exec(`insert into session_v2 select id from session order by id limit 1;
        insert into session_message select id from session_v2;
        insert into event_sequence select id from session_v2;${extra}`);
    } finally { working.close(); }
  };
  assert.equal((await top(convert(['a', 'b'], "insert into migration values ('ahead')"))).imported, 0);
  assert.equal(existsSync(scratch), false);
  db.exec("insert into session_message values ('a')");
  assert.equal((await top(convert(['a', 'b']))).reason, 'import-error');
  assert.deepEqual(rows('select id from session_v2'), ['d']);
  db.exec('delete from session_message');
  assert.deepEqual(await top(convert(['a', 'b'], `update kv set value='{"phase":"sessions","cursor":"b"}'`)),
    { status: 'imported', imported: 1, missing: 2 });
  assert.equal(watermark(), 10);
  assert.deepEqual(await top(convert(['b'])), { status: 'imported', imported: 1, missing: 1 });
  assert.equal(watermark(), 12);
  assert.deepEqual(rows('select id from session_v2 order by id'), ['a', 'b', 'd']);
  assert.deepEqual(rows('select aggregate_id as id from event_sequence order by id'), ['a', 'b']);
  assert.equal((await top(assert.fail)).reason, 'nothing-missing');
  assert.equal(existsSync(scratch), false);
  console.log('SQLite schema guard, rollback, partial retry and migration watermark passed');
} finally {
  db.close();
  rmSync(root, { recursive: true, force: true });
}
