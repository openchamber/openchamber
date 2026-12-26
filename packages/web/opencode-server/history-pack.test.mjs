import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { openHistory, shrinkFile } from './history-compact.mjs';
import { createUnpacker } from './history-pack.mjs';
import { createHistoryPacker, unpackHistory } from './history-packer.mjs';

const DAY = 24 * 60 * 60 * 1000;
const NOW = 100 * DAY;
const long = (label) => `${label}: ${'a line of tool output with "quotes", \\slashes\\ and\nбагато рядків 🙂\t'.repeat(12)}`;
const png = `data:image/png;base64,${randomBytes(6000).toString('base64')}`;

let dir;
let file;
let db;

const schema = `
  CREATE TABLE session_v2 (id TEXT PRIMARY KEY, fork_session_id TEXT, time_updated INTEGER NOT NULL);
  CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, type TEXT NOT NULL, seq INTEGER NOT NULL, data TEXT NOT NULL);
  CREATE UNIQUE INDEX session_message_session_seq_idx ON session_message (session_id, seq);
  CREATE TABLE session_part (message_id TEXT NOT NULL, session_id TEXT NOT NULL, ordinal INTEGER NOT NULL, type TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (message_id, ordinal));`;

const addSession = (id, { updated = NOW - 2 * DAY, fork = null, messages = 4 } = {}) => {
  db.prepare('INSERT INTO session_v2 VALUES (?, ?, ?)').run(id, fork, updated);
  const message = db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?)');
  const part = db.prepare('INSERT INTO session_part VALUES (?, ?, ?, ?, ?)');
  for (let index = 0; index < messages; index++) {
    const user = `${id}_u${index}`;
    const assistant = `${id}_a${index}`;
    message.run(user, id, 'user', index * 2, JSON.stringify({ text: long(user), files: [{ data: png.split(',')[1], mime: 'image/png' }] }));
    message.run(assistant, id, 'assistant', index * 2 + 1, JSON.stringify({ time: { completed: 1 }, content: [{ type: 'text', text: long(assistant) }, { type: 'reasoning', text: long('inline') }] }));
    part.run(assistant, id, 0, 'text', JSON.stringify({ type: 'text', text: long('answer') }));
    part.run(assistant, id, 1, 'tool', JSON.stringify({ type: 'tool', state: { status: 'completed', content: [{ type: 'text', text: long(`${assistant} output`) }, { type: 'file', uri: png }] } }));
  }
};

const raw = (connection = db) => ['session_message', 'session_part'].flatMap((table) => connection.prepare(`SELECT * FROM ${table} ORDER BY 1, 3, 4`).all());
const read = (connection = db) => createUnpacker(connection, (message) => { throw new Error(message); }).unpackRows(raw(connection));
const packs = () => db.prepare('SELECT count(*) AS n FROM openchamber_pack').get().n;
const pack = (options) => createHistoryPacker(db, { now: () => NOW, ...options }).run();

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-history-pack-'));
  file = path.join(dir, 'opencode.db');
  db = openHistory(file);
  db.exec(`PRAGMA journal_mode = WAL; ${schema}`);
});

afterEach(() => {
  if (db.isOpen) db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('packed rows read back as the same text', async () => {
  addSession('one');
  addSession('two');
  const before = raw();
  assert.equal(await pack(), 2);
  assert.notDeepEqual(raw(), before);
  assert.deepEqual(read(), before);
});

test('statuses and searched text stay readable in SQL', async () => {
  addSession('one', { messages: 1 });
  await pack();
  const text = (sql) => db.prepare(sql).get().value;
  assert.equal(text("SELECT json_extract(data, '$.state.status') AS value FROM session_part WHERE type = 'tool'"), 'completed');
  assert.equal(text("SELECT json_extract(data, '$.text') AS value FROM session_part WHERE type = 'text'"), long('answer'));
  assert.equal(text("SELECT json_extract(data, '$.text') AS value FROM session_message WHERE type = 'user'"), long('one_u0'));
  assert.equal(text("SELECT json_extract(data, '$.content[0].text') AS value FROM session_message WHERE type = 'assistant'"), long('one_a0'));
});

test('a value SQL extracted on its own is unpacked too', async () => {
  addSession('one', { messages: 1 });
  await pack();
  const rows = db.prepare("SELECT json_extract(data, '$.state.content[1].uri') AS uri FROM session_part WHERE type = 'tool'").all();
  assert.equal(createUnpacker(db).unpackRows(rows)[0].uri, png);
});

test('one image is stored once for every session that shows it', async () => {
  addSession('one');
  addSession('two');
  await pack();
  const media = db.prepare('SELECT length(data) AS bytes FROM openchamber_pack WHERE head = ?').all('data:image/png;base64,');
  assert.deepEqual(media.map((row) => row.bytes), [6000]);
});

test('a marker quoted inside other text is left alone', async () => {
  addSession('one', { messages: 1 });
  await pack();
  const marker = db.prepare("SELECT json_extract(data, '$.state.content[1].uri') AS uri FROM session_part WHERE type = 'tool'").get().uri;
  const quoted = JSON.stringify({ text: `{"uri":"${marker}"}`, more: `see ${marker}` });
  assert.equal(createUnpacker(db).unpackText(quoted), quoted);
});

test('a recent session waits and new messages of a packed one are packed later', async () => {
  addSession('warm', { updated: NOW - 1000 });
  assert.equal(await pack(), 0);
  addSession('cold');
  assert.equal(await pack(), 1);
  assert.equal(await pack(), 0);
  db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?)').run('late', 'cold', 'synthetic', 99, JSON.stringify({ text: long('late') }));
  db.prepare('UPDATE session_v2 SET time_updated = time_updated + 1 WHERE id = ?').run('cold');
  const before = read();
  assert.equal(await pack(), 1);
  assert.match(db.prepare("SELECT data FROM session_message WHERE id = 'late'").get().data, /ocpack/);
  assert.deepEqual(read(), before);
});

test('a row changed while it was being packed keeps the change', async () => {
  addSession('one', { messages: 1 });
  const prepare = db.prepare.bind(db);
  const changed = JSON.stringify({ type: 'tool', state: { status: 'completed', content: [{ type: 'text', text: long('newer') }] } });
  const exec = db.exec.bind(db);
  let raced = false;
  db.exec = (sql) => {
    if (sql === 'BEGIN IMMEDIATE' && !raced) {
      raced = true;
      prepare("UPDATE session_part SET data = ? WHERE type = 'tool'").run(changed);
    }
    return exec(sql);
  };
  assert.equal(await pack(), 0);
  assert.equal(packs(), 0);
  assert.equal(await pack(), 1);
  assert.equal(read().find((row) => row.type === 'tool').data, changed);
});

test('packs of a deleted session go, unless a fork copied its markers', async () => {
  addSession('gone');
  addSession('kept');
  await pack();
  const kept = read().filter((row) => row.session_id === 'kept');
  const before = packs();
  for (const table of ['session_message', 'session_part']) db.exec(`DELETE FROM ${table} WHERE session_id = 'gone'`);
  db.exec("DELETE FROM session_v2 WHERE id = 'gone'");
  assert.equal(createHistoryPacker(db).collect(), 1);
  assert.equal(packs(), before - 1);
  assert.deepEqual(read(), kept);

  db.exec(`INSERT INTO session_v2 VALUES ('fork', 'kept', ${NOW});
    INSERT INTO session_message SELECT 'f' || id, 'fork', type, seq, data FROM session_message;
    INSERT INTO session_part SELECT 'f' || message_id, 'fork', ordinal, type, data FROM session_part;
    DELETE FROM session_part WHERE session_id = 'kept'; DELETE FROM session_message WHERE session_id = 'kept';
    DELETE FROM session_v2 WHERE id = 'kept';`);
  assert.equal(createHistoryPacker(db).collect(), 0);
  assert.deepEqual(read().map((row) => row.data), kept.map((row) => row.data));
});

test('1.x sessions are packed unless the top-up may still import them', async () => {
  db.exec(`CREATE TABLE session (id TEXT PRIMARY KEY, time_updated INTEGER NOT NULL);
    CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, time_created INTEGER NOT NULL, data TEXT NOT NULL);
    CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT NOT NULL, session_id TEXT NOT NULL, data TEXT NOT NULL);
    CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, time_updated INTEGER NOT NULL);
    INSERT INTO kv VALUES ('migration.v1-v2', '{"phase":"completed"}', 50);`);
  for (const [id, updated] of [['old', 10], ['changed', 60]]) {
    db.prepare('INSERT INTO session VALUES (?, ?)').run(id, updated);
    db.prepare('INSERT INTO message VALUES (?, ?, 1, ?)').run(`m_${id}`, id, JSON.stringify({ summary: long(id) }));
    db.prepare('INSERT INTO part VALUES (?, ?, ?, ?)').run(`p_${id}`, `m_${id}`, id, JSON.stringify({ state: { output: long(id) } }));
  }
  const rows = () => ['message', 'part'].flatMap((table) => db.prepare(`SELECT id, data FROM ${table} ORDER BY id`).all());
  const before = rows();
  assert.equal(await pack(), 1);
  const packed = rows();
  assert.deepEqual(packed.filter((row, index) => row.data !== before[index].data).map((row) => row.id), ['m_old', 'p_old']);
  assert.deepEqual(createUnpacker(db).unpackRows(packed), before);
  assert.equal(createHistoryPacker(db).collect(), 0);
});

test('a missing pack leaves the row readable and is reported', async () => {
  addSession('one', { messages: 1 });
  await pack();
  db.exec('DELETE FROM openchamber_pack');
  const reports = [];
  const rows = createUnpacker(db, (message) => reports.push(message)).unpackRows(raw());
  for (const row of rows) JSON.parse(row.data);
  assert.ok(reports.length > 0);
});

test('unpacking restores a database without a trace of packs', async () => {
  addSession('one');
  const before = raw();
  await pack();
  await unpackHistory(db);
  assert.deepEqual(raw(), before);
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name LIKE 'openchamber_pack%'").get().n, 0);
});

test('full compaction refuses a database OpenCode still has open', () => {
  addSession('one');
  assert.throws(() => openHistory(file, { exclusive: true }), /still using this database/);
  db.close();
  openHistory(file, { exclusive: true }).close();
});

test('compaction killed at any moment loses nothing and finishes on the next run', async () => {
  for (let index = 0; index < 60; index++) addSession(`s${index}`, { messages: 12, updated: 1 });
  const before = raw();
  db.close();
  const size = fs.statSync(file).size;
  let killed = 0;
  const script = fileURLToPath(new URL('./history-compact.mjs', import.meta.url));
  for (const writes of [1, 4, 12, 40, 90]) {
    const child = spawn(process.execPath, [script, 'compact', file], { stdio: 'ignore' });
    let seen = 0;
    const watcher = fs.watch(dir, () => { if (++seen === writes) child.kill('SIGKILL'); });
    await new Promise((resolve) => { child.once('exit', resolve); });
    watcher.close();
    killed += child.signalCode === 'SIGKILL' ? 1 : 0;
    const check = new DatabaseSync(file);
    assert.equal(check.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.deepEqual(read(check), before);
    check.close();
  }
  assert.ok(killed > 0);
  db = openHistory(file);
  await createHistoryPacker(db).run();
  shrinkFile(db, file);
  assert.deepEqual(read(), before);
  assert.ok(fs.statSync(file).size < size / 2);
});
