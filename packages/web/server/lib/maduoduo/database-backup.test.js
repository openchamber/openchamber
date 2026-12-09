import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

import {
  backupOpenCodeDatabase,
  pruneOpenCodeDatabaseBackups,
  resolveOpenCodeDatabasePath,
} from './database-backup.js';

const roots = [];

const makeRoot = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maduoduo-database-backup-'));
  roots.push(root);
  return root;
};

const createBackupDir = (dataDir, name, ageMs) => {
  const target = path.join(dataDir, 'backups', name);
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, 'opencode.db'), 'snapshot', 'utf8');
  const timestamp = new Date(2026, 0, 1, 0, 0, 0, ageMs);
  fs.utimesSync(target, timestamp, timestamp);
  return target;
};

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('OpenCode database backup', () => {
  test('resolves the database path from XDG_DATA_HOME and OPENCODE_DB', () => {
    expect(resolveOpenCodeDatabasePath({ XDG_DATA_HOME: '/tmp/data' })).toBe('/tmp/data/opencode/opencode.db');
    expect(resolveOpenCodeDatabasePath({ XDG_DATA_HOME: '/tmp/data', OPENCODE_DB: 'custom.db' }))
      .toBe('/tmp/data/opencode/custom.db');
    expect(resolveOpenCodeDatabasePath({ XDG_DATA_HOME: '/tmp/data', OPENCODE_DB: '/var/other.db' }))
      .toBe('/var/other.db');
    expect(resolveOpenCodeDatabasePath({ XDG_DATA_HOME: '/tmp/data', OPENCODE_DB: ':memory:' }))
      .toBe('/tmp/data/opencode/opencode.db');
  });

  test('snapshots the database together with its WAL sidecars', () => {
    const root = makeRoot();
    const dataDir = path.join(root, 'opencode');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'opencode.db'), 'db', 'utf8');
    fs.writeFileSync(path.join(dataDir, 'opencode.db-wal'), 'wal', 'utf8');
    fs.writeFileSync(path.join(dataDir, 'opencode.db-shm'), 'shm', 'utf8');

    const result = backupOpenCodeDatabase({ dataDir, version: '2.4.3', now: () => Date.UTC(2026, 11, 9, 12, 0, 0) });

    expect(result.backupDir).toBe(path.join(dataDir, 'backups', 'maduoduo-before-2.4.3-2026-12-09T12-00-00-000Z'));
    expect(result.files).toEqual(['opencode.db', 'opencode.db-wal', 'opencode.db-shm']);
    for (const [file, expected] of [['opencode.db', 'db'], ['opencode.db-wal', 'wal'], ['opencode.db-shm', 'shm']]) {
      expect(fs.readFileSync(path.join(result.backupDir, file), 'utf8')).toBe(expected);
    }
  });

  test('skips backup when the database does not exist yet', () => {
    const dataDir = path.join(makeRoot(), 'opencode');
    const result = backupOpenCodeDatabase({ dataDir, version: '2.4.3' });

    expect(result).toEqual({ backupDir: null, files: [], pruned: [] });
    expect(fs.existsSync(path.join(dataDir, 'backups'))).toBe(false);
  });

  test('keeps the three newest backups and leaves foreign directories alone', () => {
    const dataDir = path.join(makeRoot(), 'opencode');
    for (const [index, name] of ['maduoduo-before-2.4.3-a', 'maduoduo-before-2.4.3-b', 'maduoduo-before-2.4.3-c', 'maduoduo-before-2.4.3-d', 'maduoduo-before-2.4.3-e'].entries()) {
      createBackupDir(dataDir, name, index * 1000);
    }
    createBackupDir(dataDir, 'user-export', 0);

    const removed = pruneOpenCodeDatabaseBackups({ dataDir, keep: 3 });

    expect(removed).toEqual(['maduoduo-before-2.4.3-a', 'maduoduo-before-2.4.3-b']);
    expect(fs.existsSync(path.join(dataDir, 'backups', 'maduoduo-before-2.4.3-c'))).toBe(true);
    expect(fs.existsSync(path.join(dataDir, 'backups', 'maduoduo-before-2.4.3-e'))).toBe(true);
    expect(fs.existsSync(path.join(dataDir, 'backups', 'user-export'))).toBe(true);
  });

  test('prunes old backups after writing a new snapshot', () => {
    const dataDir = path.join(makeRoot(), 'opencode');
    for (const [index, name] of ['maduoduo-before-1.17.20-a', 'maduoduo-before-1.17.20-b', 'maduoduo-before-1.17.20-c'].entries()) {
      createBackupDir(dataDir, name, index * 1000);
    }
    fs.writeFileSync(path.join(dataDir, 'opencode.db'), 'db', 'utf8');

    const result = backupOpenCodeDatabase({ dataDir, version: '2.4.3', now: () => Date.UTC(2026, 11, 9, 12, 0, 0) });

    expect(result.backupDir).not.toBeNull();
    expect(result.pruned).toEqual(['maduoduo-before-1.17.20-a']);
    const backups = fs.readdirSync(path.join(dataDir, 'backups')).sort();
    expect(backups).toHaveLength(3);
  });
});
