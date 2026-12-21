import path from 'node:path';

import { z } from 'zod';

import { NODE_ID, readJson, writePrivate } from './registry.js';

const CLAIMS_WRITE_DEBOUNCE_MS = 1_000;

const claimsFileSchema = z.object({ version: z.literal(1), claims: z.record(z.string().min(1), z.string().regex(NODE_ID)) });

export type SessionClaims = Array<[sessionId: string, nodeId: string]>;

export interface ClaimsStore {
  load(): Promise<SessionClaims>;
  save(claims: SessionClaims): void;
  saveNow(claims: SessionClaims): Promise<void>;
  flush(): Promise<void>;
}

export function createClaimsStore({ directory, debounceMs = CLAIMS_WRITE_DEBOUNCE_MS, logger = console, setTimer = setTimeout, clearTimer = clearTimeout }: {
  directory: string;
  debounceMs?: number;
  logger?: { warn?: (message: string) => void };
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
}): ClaimsStore {
  const file = path.join(directory, 'claims.json');
  let pending: SessionClaims | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let writing: Promise<void> = Promise.resolve();

  const flush = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
    const claims = pending;
    pending = null;
    if (claims === null) return writing;
    writing = writing
      .then(() => writePrivate(file, { version: 1, claims: Object.fromEntries(claims) }))
      .catch((error: Error) => { logger.warn?.(`[nodes] the session claims could not be saved: ${error.message}`); });
    return writing;
  };

  return {
    load: async () => {
      const raw = await readJson(file).catch(() => null);
      if (raw === null) return [];
      const parsed = claimsFileSchema.safeParse(raw);
      if (parsed.success) return Object.entries(parsed.data.claims);
      logger.warn?.('[nodes] the saved session claims could not be read and are left out');
      return [];
    },
    saveNow(claims) {
      pending = claims;
      return flush();
    },
    save(claims) {
      pending = claims;
      if (timer !== null) return;
      timer = setTimer(() => { void flush(); }, debounceMs);
      timer.unref?.();
    },
    flush,
  };
}
