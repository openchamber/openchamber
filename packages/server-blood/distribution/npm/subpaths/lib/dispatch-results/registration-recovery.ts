import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { remoteEntryOwnerSchema } from './remote-owner.js';
import type { DispatchEntry, DispatchRegistration } from './dispatch-entry.js';

export const sessionIdSchema = z.string().regex(/^[A-Za-z0-9_-]{4,128}$/);
export const timeSchema = z.number().finite().nonnegative();
export const afterIdleSchema = z.string().min(1).nullable();
const register = binding<(input: DispatchRegistration, key: string, schema: typeof remoteEntryOwnerSchema) =>
  DispatchEntry>('dispatch.register');
export function dispatchReceipt(input: DispatchRegistration, now: () => number): DispatchEntry {
  const { parentSessionId, sessionId, dispatchedAt } = input;
  if (!sessionIdSchema.safeParse(parentSessionId).success || !sessionIdSchema.safeParse(sessionId).success) {
    throw new TypeError('parentSessionId and sessionId must be session ids');
  }
  if (parentSessionId === sessionId) throw new TypeError('a session cannot return its result to itself');
  if (!timeSchema.safeParse(dispatchedAt).success) throw new TypeError('dispatchedAt must be a timestamp');
  return register(input, `dispatch-${now()}-${Math.random().toString(36).slice(2, 9)}`, remoteEntryOwnerSchema);
}
export function createRegistrationRecovery(dataDir: string, schema: z.ZodType<DispatchEntry>,
  admit: (entry: DispatchEntry) => Promise<{ id: string }>) {
  const directory = join(dataDir, 'dispatch-receipts');
  const pending = new Map<string, DispatchEntry>();
  const path = (id: string) => join(directory, `${id}.json`);
  let stopped = false;
  let busy = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function schedule() {
    if (busy || stopped || timer || pending.size === 0) return;
    timer = setTimeout(() => { timer = undefined; void retry(); }, 30000);
    timer.unref?.();
  }
  async function retry() {
    if (busy || stopped) return;
    busy = true;
    try {
      for (const [id, entry] of pending) {
        if (stopped) break;
        try { await admit(entry); } catch { continue; }
        pending.delete(id);
        await rm(path(id), { force: true }).catch(() => console.warn('[dispatch-results] Could not clear a recovered receipt'));
      }
    } finally { busy = false; schedule(); }
  }
  return {
    async defer(entry: DispatchEntry) {
      if (!/^dispatch-[\w-]+$/.test(entry.id)) throw new TypeError('Invalid dispatch receipt id');
      pending.set(entry.id, entry);
      try {
        await mkdir(directory, { mode: 0o700, recursive: true });
        await writeFile(path(entry.id), JSON.stringify(entry), { mode: 0o600 });
      } finally { schedule(); }
    },
    async restore() {
      const files = await readdir(directory).catch(error => {
        if (error.code === 'ENOENT') return [];
        throw error;
      });
      for (const file of files) {
        if (!/^dispatch-[\w-]+\.json$/.test(file)) continue;
        try {
          const entry = schema.parse(JSON.parse(await readFile(join(directory, file), 'utf8')));
          if (file === `${entry.id}.json`) pending.set(entry.id, entry);
        } catch { console.warn('[dispatch-results] Could not read a dispatch receipt'); }
      }
      await retry();
    },
    pending: (): (DispatchEntry & { deliveryProblem: true })[] =>
      Array.from(pending.values(), entry => ({ ...entry, deliveryProblem: true })),
    stop() { stopped = true; clearTimeout(timer); },
  };
}
