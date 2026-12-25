import { z } from 'zod';
import { afterDelay } from '@/lib/timing/afterDelay';
import { getSafeStorage } from '@/stores/utils/safeStorage';

const SAVE_DELAY_MS = 1000;
const MAX_ENTRIES = 300;

const savedHeights = z.array(z.tuple([z.string(), z.number().positive()]));

const digest = (text: string): string => {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  return `${(hash >>> 0).toString(36)}-${text.length}`;
};

const readSaved = (storageKey: string): [string, number][] => {
  try {
    return savedHeights.safeParse(JSON.parse(getSafeStorage().getItem(storageKey) ?? '[]')).data ?? [];
  } catch {
    return [];
  }
};

export interface MeasuredHeights {
  get(key: string): number | undefined;
  set(key: string, height: number): void;
}

export function createMeasuredHeights(storageKey: string): MeasuredHeights {
  let heights: Map<string, number> | null = null;
  let unsaved = new Map<string, number>();
  let cancelSave: (() => void) | null = null;

  const put = (target: Map<string, number>, key: string, height: number) => {
    target.delete(key);
    target.set(key, height);
    if (target.size > MAX_ENTRIES) {
      const oldest = target.keys().next().value;
      if (oldest !== undefined) target.delete(oldest);
    }
  };
  const load = () => (heights ??= new Map(readSaved(storageKey)));
  const save = () => {
    cancelSave?.();
    cancelSave = null;
    window.removeEventListener('pagehide', save);
    const merged = new Map(readSaved(storageKey));
    for (const [key, height] of unsaved) put(merged, key, height);
    unsaved = new Map();
    getSafeStorage().setItem(storageKey, JSON.stringify([...merged]));
  };

  return {
    get: (text) => load().get(digest(text)),
    set: (text, height) => {
      const known = load();
      const key = digest(text);
      if (known.get(key) === height) return;
      put(known, key, height);
      unsaved.set(key, height);
      if (cancelSave) return;
      cancelSave = afterDelay(SAVE_DELAY_MS, save);
      window.addEventListener('pagehide', save);
    },
  };
}
