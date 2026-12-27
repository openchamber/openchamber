import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { loadSqliteOpener } from '../message-search/sqlite.js';
import { create, projection } from '../pools/queue.js';
import { createPoolStore } from '../pools/store.js';
import { createLeadJournal } from '../session-lead/journal.js';
import { openWatchStore } from '../watch/store.js';
import { openOrchestrator } from './database.js';

let directory;
beforeEach(() => { directory = mkdtempSync(join(tmpdir(), 'orchestrator-')); });
afterEach(() => rmSync(directory, { force: true, recursive: true }));

it('keeps all three services in one file and closes their connections independently', () => {
  const journal = createLeadJournal(directory, Error);
  const pools = createPoolStore(directory);
  const watch = openWatchStore(directory, Date.now);
  try {
    journal.add('owner', { topic: 'Schedule', decision: 'Wait', reason: 'Review' }, 1);
    watch.replace('owner', 'watch', { mode: 'immediate' });
    const pool = create('owner', directory, { goal: 'Inspect', approvedModels: ['provider/model'] });
    pools.transaction(save => save(pool));
    journal.close();
    expect(watch.subscriptions('owner')).toHaveLength(1);
    expect(pools.active()[0].poolId).toBe(pool.poolId);
    expect(journal.page('owner').decisions[0].decision).toBe('Wait');
  } finally {
    journal.close();
    pools.close();
    watch.close();
  }
  expect(readdirSync(directory).filter(name => !name.startsWith('openchamber.sqlite-'))).toEqual(['openchamber.sqlite']);
});

it('rolls back failed imports, keeps the event cursor and never replays retained stores', () => {
  const open = loadSqliteOpener();
  mkdirSync(join(directory, 'watch'));
  const watch = open(join(directory, 'watch/watch.sqlite'));
  watch.exec(`
    CREATE TABLE subscriptions(owner,id,due,payload);
    CREATE TABLE events(seq INTEGER PRIMARY KEY AUTOINCREMENT,owner,id,watch,child,deferred,pending,batch,payload);
    CREATE TABLE deliveries(id,owner,payload);
    INSERT INTO deliveries VALUES('pending','owner','{}');
    INSERT INTO events(seq) VALUES(100);
    DELETE FROM events;
  `);
  watch.close();
  const path = join(directory, 'pools.sqlite');
  writeFileSync(path, 'invalid database');
  expect(() => openOrchestrator(directory)).toThrow();
  const failed = open(join(directory, 'openchamber.sqlite'));
  expect(failed.get('PRAGMA user_version').user_version).toBe(0);
  expect(failed.all('SELECT name FROM sqlite_master')).toEqual([]);
  failed.close();
  rmSync(path);
  const old = open(path);
  const pool = create('owner', directory, { goal: 'Inspect', approvedModels: ['provider/model'] });
  pool.knowledge.push({ source: 'owner', text: 'Keep this fact' });
  old.exec('CREATE TABLE pools(id,owner,active,body,summary)');
  old.run('INSERT INTO pools VALUES(?,?,?,?,?)', [pool.poolId, pool.owner, 1, JSON.stringify(pool), JSON.stringify(projection(pool))]);
  old.close();
  const db = openOrchestrator(directory);
  try {
    expect(db.get('SELECT body FROM pool_facts').body).toBe('Keep this fact');
    expect(db.get('SELECT id FROM watch_deliveries').id).toBe('pending');
    db.run("INSERT INTO watch_events(payload) VALUES('{}')");
    expect(db.get('SELECT seq FROM watch_events').seq).toBe(101);
    db.run('DELETE FROM watch_deliveries');
  } finally {
    db.close();
  }
  const reopened = openWatchStore(directory, Date.now);
  expect(reopened.hasDelivery('pending')).toBe(false);
  reopened.close();
  const original = open(join(directory, 'watch/watch.sqlite'));
  expect(original.get('SELECT id FROM deliveries').id).toBe('pending');
  original.close();
});

it.each([9, 10, 13])('opens a version %i file, keeps its records and marks, and creates no table of a removed feature', (version) => {
  const journal = createLeadJournal(directory, Error);
  journal.add('owner', { topic: 'Schedule', decision: 'Wait', reason: 'Review' }, 1);
  journal.close();
  const old = loadSqliteOpener()(join(directory, 'openchamber.sqlite'));
  if (version < 11) old.exec('DROP TABLE board_marks');
  if (version === 13) old.exec("CREATE TABLE area_maps(id TEXT); INSERT INTO area_maps VALUES('left over')");
  old.exec(`PRAGMA user_version=${version}`);
  old.close();
  const upgraded = createLeadJournal(directory, Error);
  try {
    const db = upgraded.database();
    expect(db.get('PRAGMA user_version').user_version).toBe(13);
    expect(upgraded.page('owner').decisions[0].decision).toBe('Wait');
    expect(db.all("SELECT name FROM sqlite_master WHERE name GLOB 'budget_*' OR name GLOB 'landing_*' OR name GLOB 'area_*'").length).toBe(version === 13 ? 1 : 0);
    db.run("INSERT INTO board_marks VALUES('owner','ses_a',1,1)");
    upgraded.remove('owner');
    expect(db.all('SELECT * FROM board_marks')).toEqual([]);
  } finally {
    upgraded.close();
  }
});
