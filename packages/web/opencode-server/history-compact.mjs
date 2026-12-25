import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { createHistoryPacker, unpackHistory } from './history-packer.mjs';

const SQLITE_BUSY = 5;
const AUTO_VACUUM_INCREMENTAL = 2;
const KEPT_FREE_PAGES = 16_384;
const FREED_PAGES_PER_STEP = 1_024;
// Rests between the short write locks, so the running OpenCode never queues behind a run of them.
const BACKGROUND_REST_MS = 100;

const number = (db, name) => Number(Object.values(db.prepare(`PRAGMA ${name}`).get())[0]);

export const openHistory = (file, { exclusive = false } = {}) => {
  const db = new DatabaseSync(file, { timeout: exclusive ? 0 : 5_000, enableForeignKeyConstraints: false });
  try {
    if (exclusive) db.exec('PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT');
    db.exec('PRAGMA synchronous = NORMAL; PRAGMA cache_size = -64000');
    return db;
  } catch (error) {
    db.close();
    if (error.errcode === SQLITE_BUSY) throw new Error('OpenCode is still using this database. Quit it and try again.');
    throw error;
  }
};

/**
 * Gives the free pages back to the disk by rewriting the file. SQLite does it in one transaction, so a crash leaves
 * the old file. It needs the database to itself: no OpenCode may be running on it.
 */
export const shrinkFile = (db, file) => {
  const live = (number(db, 'page_count') - number(db, 'freelist_count')) * number(db, 'page_size');
  const { bavail, bsize } = fs.statfsSync(path.dirname(file));
  // The rewrite goes to a temporary file and then through the write-ahead log.
  const needed = live * 2.2;
  if (bavail * bsize < needed) throw new Error(`Not enough disk space: compaction needs ${Math.ceil(needed / 1e9)} GB free`);
  db.exec('PRAGMA auto_vacuum = INCREMENTAL');
  db.exec('VACUUM');
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
};

/** After one full compaction the file can give pages back in small steps while OpenCode runs. */
const releaseFreePages = async (db, pause, signal) => {
  if (number(db, 'auto_vacuum') !== AUTO_VACUUM_INCREMENTAL) return;
  while (!signal.aborted && number(db, 'freelist_count') > KEPT_FREE_PAGES) {
    db.exec(`PRAGMA incremental_vacuum(${FREED_PAGES_PER_STEP})`);
    await pause();
  }
};

const main = async ([command, file]) => {
  if (!['pack', 'compact', 'unpack'].includes(command) || !file || !fs.existsSync(file)) {
    throw new Error('Usage: history-compact.mjs <pack|compact|unpack> <path to opencode.db>');
  }
  const background = command === 'pack';
  if (background) os.setPriority(os.constants.priority.PRIORITY_LOW);
  const db = openHistory(file, { exclusive: !background });
  const stop = new AbortController();
  process.once('SIGINT', () => stop.abort());
  process.once('SIGTERM', () => stop.abort());
  const before = fs.statSync(file).size;
  const pause = () => new Promise((resolve) => { setTimeout(resolve, background ? BACKGROUND_REST_MS : 0); });
  try {
    if (command === 'unpack') await unpackHistory(db, { pause });
    else {
      const packer = createHistoryPacker(db, { pause });
      const sessions = await packer.run({ signal: stop.signal });
      const removed = packer.collect();
      console.log(JSON.stringify({ sessions, removed, stopped: stop.signal.aborted }));
    }
    if (background) await releaseFreePages(db, pause, stop.signal);
    if (!background && !stop.signal.aborted) shrinkFile(db, file);
    console.log(JSON.stringify({ before, after: fs.statSync(file).size, free: number(db, 'freelist_count') * number(db, 'page_size') }));
  } finally {
    db.close();
  }
};

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
