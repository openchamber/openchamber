import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { binding } from '../../native.js';
import { isJsonObject, isNumber, isString } from './inputs.js';
import type { createPushTags as Factory, PushClaim, PushTagsStore } from '../../../contracts/lib/notifications/push-tags.js';
import type { JsonValue } from '../../../contracts/lib/notifications/contracts.js';

type Tags = ReturnType<typeof Factory>;
type History = WeakMap<PushClaim, PushClaim | null>;
type Cleared = Map<JsonValue, JsonValue>;
const trim = binding<(map: Cleared) => void>('account.tagTrim');
const delivered = binding<(claim: PushClaim, native: boolean, next: () => string) => void>('account.tagDelivery');
const clearOne = binding<(tag: JsonValue, seen: PushClaim | undefined, open: Tags['open'], history: History, pending: Set<string>) =>
  { cutoff: JsonValue; native: JsonValue } | null>('account.tagClear');
const restore = binding<(value: JsonValue | undefined) => PushClaim | null>('account.tagRestore');
const claim = binding<(input: Parameters<Tags['claimTag']>[1], previous: PushClaim | null) => PushClaim>('account.tagClaim');
export const OPEN_PUSH_TAGS_LIMIT = 500;
export const isPluginTag = (tag: JsonValue): tag is string => isString(tag) && tag.startsWith('plugin-');
export function keepNewest<K, V>(map: Map<K, V>, limit: number) {
  for (const key of map.keys()) {
    if (map.size <= limit) return;
    map.delete(key);
  }
}
export const createDiskPushTagsStore = (file: string): PushTagsStore => ({
  async read() {
    try { return JSON.parse(await readFile(file, 'utf8')); }
    catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
      throw error;
    }
  },
  async write(state) {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify({ version: 1, ...state }), { mode: 0o600 });
  },
});
function* savedPairs(input: JsonValue | undefined) {
  if (!Array.isArray(input)) return;
  for (const row of input) {
    if (isString(row) || Array.isArray(row)) {
      const [tag, value] = row;
      if (tag) yield [tag, value] as const;
    } else {
      const label = row === null ? 'object null' : isJsonObject(row) ? 'object' : `${isNumber(row) ? 'number' : 'boolean'} ${row}`;
      throw new TypeError(`${label} is not iterable (cannot read property Symbol(Symbol.iterator))`);
    }
  }
}
function prepend<T>(map: Map<JsonValue, T>, saved: Map<JsonValue, T>) {
  for (const [key, value] of map) saved.set(key, value);
  map.clear();
  for (const [key, value] of saved) map.set(key, value);
}
export const createPushTags: typeof Factory = (store, clearNative) => {
  const open: Tags['open'] = new Map();
  const cleared: Cleared = new Map();
  const history: History = new WeakMap();
  const pending = new Set<string>();
  let last = 0;
  const nextNotificationId = () => String(last = Math.max(last + 1, Date.now()));
  const restored = store ? Promise.resolve().then(() => store.read()).then(state => {
    if (!isJsonObject(state) || Array.isArray(state)) return;
    const active: Tags['open'] = new Map();
    for (const [tag, row] of savedPairs(state.open)) {
      const value = restore(row);
      if (value && !open.has(tag)) active.set(tag, value);
    }
    prepend(open, active);
    keepNewest(open, OPEN_PUSH_TAGS_LIMIT);
    const prior: Cleared = new Map();
    for (const [tag, value] of savedPairs(state.cleared)) if (value && !cleared.has(tag)) prior.set(tag, value);
    prepend(cleared, prior);
    trim(cleared);
  }).catch(error => console.warn('[Push] failed to read open notification tags:', error instanceof Error ? error.message : error))
    : Promise.resolve();
  let queued = false;
  let writes = Promise.resolve();
  function persist() {
    if (!store || queued) return;
    queued = true;
    writes = writes.then(async () => {
      queued = false;
      try { await store.write({ open: [...open], cleared: [...cleared] }); }
      catch (error) { console.warn('[Push] failed to save open notification tags:', error instanceof Error ? error.message : error); }
    });
  }
  const claimRestoredTag: Tags['claimRestoredTag'] = (tag, input) => {
    const previous = open.get(tag) ?? null;
    const value = claim(input, previous);
    open.delete(tag);
    open.set(tag, value);
    keepNewest(open, OPEN_PUSH_TAGS_LIMIT);
    history.set(value, previous);
    return value;
  };
  const clear: Tags['clear'] = (tags, viewed) => {
    if (!tags.length) return;
    const nativeIds: string[] = [];
    for (const tag of tags) {
      const removed = clearOne(tag, viewed?.get(tag), open, history, pending);
      if (!removed) continue;
      const { cutoff, native } = removed;
      const prior = cleared.get(tag);
      if (cutoff && (!isString(prior) || Number(prior.slice(prior.lastIndexOf('@') + 1)) < Number(cutoff))) {
        cleared.delete(tag);
        cleared.set(tag, `${tag}@${cutoff}`);
      }
      if (native) nativeIds.push(`${tag}@${native}`);
    }
    trim(cleared);
    persist();
    if (nativeIds.length && clearNative) {
      Promise.resolve(clearNative({ tags: nativeIds, badge: pending.size }))
        .catch(error => console.warn('[APNs] clearing failed:', error instanceof Error ? error.message : error));
    }
  };
  return {
    open, restored, persist, claimRestoredTag, nextNotificationId, clear,
    async claimTag(tag, input) { await restored; return claimRestoredTag(tag, input); },
    isCurrent: (tag, value) => open.get(tag) === value,
    release(tag, value) {
      if (open.get(tag) !== value) return;
      const previous = history.get(value);
      open.delete(tag);
      if (previous) open.set(tag, previous);
    },
    recordDelivery(value, native) {
      delivered(value, native, nextNotificationId);
      history.delete(value);
      persist();
    },
    async clearTag(tag, cause = null) {
      await restored;
      const value = open.get(tag);
      if (value && (cause === null || value.cause === null || value.cause === cause)) clear([tag]);
    },
    detach(tag) { if (open.delete(tag)) persist(); },
    clearPendingBadge: () => pending.clear(),
    countBadge(tag) { if (tag.length) pending.add(tag); return pending.size; },
    clearEntriesForPush(tag, native) {
      if (native) cleared.delete(tag);
      return [...cleared].flatMap(([key, value]) => key === tag ? [] : [value]);
    },
  };
};
