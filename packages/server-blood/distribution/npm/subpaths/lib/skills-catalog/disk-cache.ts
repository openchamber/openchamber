import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { binding } from '../../native.js';
import { openChamberDataDir } from '../shared/data-dir.js';
import { isRecord } from '../shared/object-guards.js';
import type { PersistedCacheEntry } from '../../../contracts/lib/skills-catalog/disk-cache.js';

export const isPersistedCacheEntry = binding<(value: unknown) => value is PersistedCacheEntry>('catalog.entry');

export function readDiskCache(name: string) {
  try {
    const data: unknown = JSON.parse(readFileSync(join(openChamberDataDir(), name), 'utf8'));
    return isRecord(data) ? data : null;
  } catch {
    return null;
  }
}

export function writeDiskCache(name: string, data: Record<string, PersistedCacheEntry>) {
  const file = join(openChamberDataDir(), name);
  const stage = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(stage, JSON.stringify(data), { mode: 0o600 });
    renameSync(stage, file);
    return true;
  } catch {
    try { unlinkSync(stage); } catch { return false; }
    return false;
  }
}

export function createDiskBackedEntries(name: string) {
  const entries = new Map<string, PersistedCacheEntry>();
  let loaded = false;
  let pending: ReturnType<typeof setTimeout> | undefined;
  function load() {
    if (loaded) return;
    loaded = true;
    const now = Date.now();
    for (const [key, item] of Object.entries(readDiskCache(name) ?? {})) {
      if (isPersistedCacheEntry(item) && item.expiresAt > now) entries.set(key, item);
    }
  }
  function scheduleWrite() {
    pending ??= setTimeout(() => {
      pending = undefined;
      const now = Date.now();
      writeDiskCache(name, Object.fromEntries([...entries].filter(([, item]) => item.expiresAt > now)));
    }, 1000).unref();
  }
  return { entries, load, ignoreDisk: () => { loaded = true; }, scheduleWrite };
}
