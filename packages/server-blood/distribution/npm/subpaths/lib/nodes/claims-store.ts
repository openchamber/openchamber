import { join } from 'node:path';
import { z } from 'zod';
import { NODE_ID, readJson, writePrivate } from './registry.js';
import type { createClaimsStore as Create, SessionClaims } from '../../../contracts/lib/nodes/claims-store.js';
export type { ClaimsStore, SessionClaims } from '../../../contracts/lib/nodes/claims-store.js';

const document = z.object({ version: z.literal(1), claims: z.record(z.string().min(1), z.string().regex(NODE_ID)) });
export const createClaimsStore: typeof Create = ({
  directory, debounceMs = 1000, logger = console, setTimer = setTimeout, clearTimer = clearTimeout,
}) => {
  const path = join(directory, 'claims.json');
  let latest: SessionClaims | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let tail = Promise.resolve();
  function flush() {
    if (timer !== null) clearTimer(timer);
    timer = null;
    const batch = latest;
    latest = null;
    if (batch !== null) {
      tail = tail.then(() => writePrivate(path, { version: 1, claims: Object.fromEntries(batch) }))
        .catch((error: Error) => { logger.warn?.(`[nodes] the session claims could not be saved: ${error.message}`); });
    }
    return tail;
  }
  return {
    flush,
    async load() {
      const input = await readJson(path).catch(() => null);
      if (input === null) return [];
      const valid = document.safeParse(input);
      if (valid.success) return Object.entries(valid.data.claims);
      logger.warn?.('[nodes] the saved session claims could not be read and are left out');
      return [];
    },
    saveNow(claims) {
      latest = claims;
      return flush();
    },
    save(claims) {
      latest = claims;
      if (timer === null) {
        timer = setTimer(() => { void flush(); }, debounceMs);
        timer.unref?.();
      }
    },
  };
};
