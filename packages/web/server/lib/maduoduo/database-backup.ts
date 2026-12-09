import fs from 'node:fs';
import path from 'node:path';

import { getOpenCodeDataDir } from '../opencode/config-files.js';

export const DATABASE_BACKUP_PREFIX = 'maduoduo-before-';
export const DATABASE_BACKUP_RETENTION = 3;

export const resolveOpenCodeDatabasePath = (
  env: NodeJS.ProcessEnv = process.env,
  dataDir: string = getOpenCodeDataDir(env),
): string => {
  const configured = (env.OPENCODE_DB ?? '').trim();
  if (configured && configured !== ':memory:') return path.resolve(dataDir, configured);
  return path.join(dataDir, 'opencode.db');
};

export interface DatabaseBackupOptions {
  dataDir?: string;
  dbPath?: string;
  version: string;
  keep?: number;
  now?: () => number;
}

export interface DatabaseBackupResult {
  backupDir: string | null;
  files: string[];
  pruned: string[];
}

export interface DatabaseBackupPruneOptions {
  dataDir?: string;
  keep?: number;
}

const listBackups = (backupsRoot: string) => {
  let entries;
  try {
    entries = fs.readdirSync(backupsRoot, { withFileTypes: true });
  } catch {
    return [];
  }

  return entries
    .filter((entry) => entry.isDirectory() && entry.name.startsWith(DATABASE_BACKUP_PREFIX))
    .map((entry) => {
      const fullPath = path.join(backupsRoot, entry.name);
      let mtimeMs = 0;
      try {
        mtimeMs = fs.statSync(fullPath).mtimeMs;
      } catch {
        mtimeMs = 0;
      }
      return { name: entry.name, fullPath, mtimeMs };
    })
    .sort((left, right) => left.mtimeMs - right.mtimeMs || left.name.localeCompare(right.name));
};

export const pruneOpenCodeDatabaseBackups = ({
  dataDir = getOpenCodeDataDir(),
  keep = DATABASE_BACKUP_RETENTION,
}: DatabaseBackupPruneOptions = {}): string[] => {
  const candidates = listBackups(path.join(dataDir, 'backups'));
  const removed: string[] = [];
  for (const entry of candidates.slice(0, Math.max(0, candidates.length - keep))) {
    try {
      fs.rmSync(entry.fullPath, { recursive: true, force: true });
      removed.push(entry.name);
    } catch {
      void 0;
    }
  }
  return removed;
};

const resolveDbPathInDataDir = (dataDir: string): string => {
  const configured = (process.env.OPENCODE_DB ?? '').trim();
  if (configured && configured !== ':memory:') return path.resolve(dataDir, configured);
  return path.join(dataDir, 'opencode.db');
};

export const backupOpenCodeDatabase = ({
  dataDir = getOpenCodeDataDir(),
  dbPath,
  version,
  keep = DATABASE_BACKUP_RETENTION,
  now = Date.now,
}: DatabaseBackupOptions): DatabaseBackupResult => {
  const sourceDbPath = dbPath ?? resolveDbPathInDataDir(dataDir);
  if (!fs.existsSync(sourceDbPath)) {
    return { backupDir: null, files: [], pruned: [] };
  }

  const timestamp = new Date(now()).toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(dataDir, 'backups', `${DATABASE_BACKUP_PREFIX}${version}-${timestamp}`);
  fs.mkdirSync(backupDir, { recursive: true });

  const files: string[] = [];
  const baseName = path.basename(sourceDbPath);
  for (const suffix of ['', '-wal', '-shm']) {
    const sourcePath = `${sourceDbPath}${suffix}`;
    if (!fs.existsSync(sourcePath)) continue;
    fs.copyFileSync(sourcePath, path.join(backupDir, `${baseName}${suffix}`));
    files.push(`${baseName}${suffix}`);
  }

  return { backupDir, files, pruned: pruneOpenCodeDatabaseBackups({ dataDir, keep }) };
};
