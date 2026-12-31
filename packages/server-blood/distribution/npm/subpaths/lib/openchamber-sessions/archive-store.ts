import { promises } from 'node:fs';
import { join } from 'node:path';
import type { JsonValue } from '@opencode/client';
import { binding } from '../../native.js';
import { asNonEmptyString, isRecord } from '../shared/guards.js';
import { isTimestamp } from './contracts.js';
import type { createArchiveStore as Create } from '../../../contracts/lib/openchamber-sessions/archive-store.js';

type Store = ReturnType<typeof Create>;
type Entries = Map<string, number | null>;
const decode = binding<(data: JsonValue, entries: Entries, valid: typeof isTimestamp) => Entries>('core.archiveEntries');
const targets = binding<(ids: Parameters<Store['forget']>[0]) => string[]>('core.archiveTargets');

export const createArchiveStore: typeof Create = ({ dataDir, fsPromises: fs = promises, now = Date.now }) => {
  const filePath = join(dataDir, 'sessions-archive.json');
  const entries: Entries = new Map();
  const snapshot = () => Object.fromEntries(entries);
  let loading: ReturnType<Store['load']> | undefined;
  let pending = Promise.resolve();

  async function read() {
    let raw: string;
    try { raw = await fs.readFile(filePath, 'utf8'); }
    catch (error) {
      if (isRecord(error) && error.code === 'ENOENT') return true;
      console.warn('[openchamber-sessions] could not read the archive file:', error instanceof Error ? error.message : error);
      return false;
    }
    try {
      const data: JsonValue = JSON.parse(raw);
      if (!isRecord(data)) throw new Error('archive file is not a JSON object');
      decode(data, entries, isTimestamp);
    } catch (error) {
      const backup = `${filePath}.corrupt-${now()}`;
      await fs.rename(filePath, backup).catch(() => undefined);
      console.warn(`[openchamber-sessions] archive file was unreadable and was moved to ${backup}: ${error instanceof Error ? error.message : error}`);
    }
    return true;
  }
  const load = () => loading ??= read().then(ok => {
    if (!ok) loading = undefined;
    return { ok, entries: snapshot() };
  });
  async function remove(ids: string[]) {
    if (!(await load()).ok) return { failedIds: ids };
    const removed: Entries = new Map();
    for (const id of ids) {
      const value = entries.get(id);
      if (value !== undefined) {
        removed.set(id, value);
        entries.delete(id);
      }
    }
    if (removed.size) {
      const temp = `${filePath}.${process.pid}.tmp`;
      try {
        await fs.mkdir(dataDir, { recursive: true });
        await fs.writeFile(temp, JSON.stringify(snapshot()), 'utf8');
        await fs.rename(temp, filePath);
      } catch (error) {
        for (const [id, value] of removed) entries.set(id, value);
        console.warn('[openchamber-sessions] failed to persist archive state:', error instanceof Error ? error.message : error);
        return { failedIds: [...removed.keys()] };
      }
    }
    return { failedIds: [] };
  }
  return {
    filePath, load,
    async entry(value) {
      const id = asNonEmptyString(value);
      if (!id) return undefined;
      await load();
      return entries.get(id);
    },
    async getAll({ requireComplete = false } = {}) {
      if (!(await load()).ok && requireComplete) throw new Error('Could not read the legacy session archive overlay');
      return snapshot();
    },
    async forget(values) {
      const ids = targets(values);
      if (!ids.length) return { failedIds: [] };
      const next = pending.then(() => remove(ids));
      pending = next.then(() => undefined, () => undefined);
      return next;
    },
  };
};
