import { binding } from '../../native.js';
import { createDiskBackedEntries } from './disk-cache.js';
import type { SkillsScanResult } from '../../../contracts/lib/skills-catalog/scan.js';

const disk = createDiskBackedEntries('skills-catalog-cache.json');
const pending = new Map<string, Promise<SkillsScanResult>>();
const waiting: Array<() => void> = [];
let active = 0;
const drain = binding<(count: number, waiting: Array<() => void>) => number>('catalog.drain');
const read = binding<(entries: typeof disk.entries, key: string, now: number) => object | null>('catalog.read');
const save = binding<(entries: typeof disk.entries, key: string, item: SkillsScanResult, ttl: number | undefined, now: number) => void>('catalog.save');
export const getCacheKey = binding<typeof import('../../../contracts/lib/skills-catalog/cache.js').getCacheKey>('catalog.key');

export function getCachedScan(key: string) {
  disk.load();
  return read(disk.entries, key, Date.now());
}

export function setCachedScan(key: string, value: SkillsScanResult, ttlMs = 10800000) {
  save(disk.entries, key, value, ttlMs, Date.now());
  disk.scheduleWrite();
}

export function clearCache() {
  disk.entries.clear();
  pending.clear();
}

export async function scanWithCache(key: string, loader: () => Promise<SkillsScanResult>, { refresh = false } = {}) {
  const cached = refresh ? null : getCachedScan(key);
  if (cached) return cached;
  const running = pending.get(key);
  if (running) return running;
  const slot = new Promise<void>(ready => {
    waiting.push(ready);
    active = drain(active, waiting);
  });
  const result = slot.then(async () => {
    try {
      const scan = await loader();
      if (scan?.ok) setCachedScan(key, scan);
      return scan;
    } finally {
      active = drain(active - 1, waiting);
      pending.delete(key);
    }
  });
  pending.set(key, result);
  return result;
}
