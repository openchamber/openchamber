import { z } from 'zod';
import { afterDelay } from '@/lib/timing/afterDelay';
import { getSafeStorage } from '@/stores/utils/safeStorage';

const SAVE_DELAY_MS = 1000;
const MAX_ENTRIES = 300;

const digest = (text: string): string => {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  return `${(hash >>> 0).toString(36)}-${text.length}`;
};

const readSaved = <Value>(storageKey: string, value: z.ZodType<Value>): [string, Value][] => {
  try {
    return z.array(z.tuple([z.string(), value])).safeParse(JSON.parse(getSafeStorage().getItem(storageKey) ?? '[]')).data ?? [];
  } catch {
    return [];
  }
};

export interface Measured<Value> {
  get(key: string): Value | undefined;
  set(key: string, value: Value): void;
  forget(key: string): void;
}

type MeasuredHeights = Measured<number>;

export function createMeasured<Value>(storageKey: string, value: z.ZodType<Value>): Measured<Value> {
  let entries: Map<string, Value> | null = null;
  let unsaved = new Map<string, Value | null>();
  let cancelSave: (() => void) | null = null;

  const put = (target: Map<string, Value>, key: string, next: Value | null) => {
    target.delete(key);
    if (next === null) return;
    target.set(key, next);
    if (target.size > MAX_ENTRIES) {
      const oldest = target.keys().next().value;
      if (oldest !== undefined) target.delete(oldest);
    }
  };
  const load = () => (entries ??= new Map(readSaved(storageKey, value)));
  const save = () => {
    cancelSave?.();
    cancelSave = null;
    window.removeEventListener('pagehide', save);
    const merged = new Map(readSaved(storageKey, value));
    for (const [key, next] of unsaved) put(merged, key, next);
    unsaved = new Map();
    getSafeStorage().setItem(storageKey, JSON.stringify([...merged]));
  };
  const change = (key: string, next: Value | null) => {
    put(load(), key, next);
    unsaved.set(key, next);
    if (cancelSave) return;
    cancelSave = afterDelay(SAVE_DELAY_MS, save);
    window.addEventListener('pagehide', save);
  };

  return {
    get: (text) => load().get(digest(text)),
    set: (text, next) => {
      const key = digest(text);
      if (JSON.stringify(load().get(key)) !== JSON.stringify(next)) change(key, next);
    },
    forget: (text) => {
      const key = digest(text);
      if (load().has(key)) change(key, null);
    },
  };
}

export const createMeasuredHeights = (storageKey: string): MeasuredHeights => createMeasured(storageKey, z.number().positive());
