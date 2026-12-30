import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { DispatchEntry, DispatchRegistration } from './runtime.js';
import { remoteEntryOwnerSchema } from './remote-owner.js';

export const sessionIdSchema = z.string().regex(/^[A-Za-z0-9_-]{4,128}$/);
export const timeSchema = z.number().finite().nonnegative();
export const afterIdleSchema = z.string().min(1).nullable();

export function dispatchReceipt({ parentSessionId, sessionId, dispatchedAt, afterIdleId, remoteOwner, follow, chosenByAuto, prompt, handoff }: DispatchRegistration, now: () => number) {
  if (!sessionIdSchema.safeParse(parentSessionId).success || !sessionIdSchema.safeParse(sessionId).success) throw new TypeError('parentSessionId and sessionId must be session ids');
  if (parentSessionId === sessionId) throw new TypeError('a session cannot return its result to itself');
  if (!timeSchema.safeParse(dispatchedAt).success) throw new TypeError('dispatchedAt must be a timestamp');
  const entry: DispatchEntry = { id: `dispatch-${now()}-${Math.random().toString(36).slice(2, 9)}`, parentSessionId, sessionId, dispatchedAt, awaitingTurn: true };
  if (remoteOwner) entry.remoteOwner = remoteEntryOwnerSchema.parse(remoteOwner);
  if (follow) entry.follow = true;
  if (chosenByAuto) entry.chosenByAuto = true;
  if (prompt) entry.asked = [prompt];
  if (handoff && !remoteOwner) entry.provider = { handoff, attempt: 0, progress: dispatchedAt };
  const baseline = afterIdleSchema.safeParse(afterIdleId);
  if (afterIdleId !== undefined && baseline.success) entry.afterIdleId = baseline.data;
  return entry;
}

export function createRegistrationRecovery(dataDir: string, schema: z.ZodType<DispatchEntry>, admit: (entry: DispatchEntry) => Promise<{ id: string }>) {
  const directory = path.join(dataDir, 'dispatch-receipts');
  const outstanding = new Map<string, DispatchEntry>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let running = false;
  const file = (id: string) => path.join(directory, `${id}.json`);
  const schedule = () => {
    if (stopped || running || timer || !outstanding.size) return;
    timer = setTimeout(() => { timer = undefined; void retry(); }, 30_000);
    timer.unref?.();
  };
  const retry = async () => {
    if (running || stopped) return;
    running = true;
    try {
      for (const [id, entry] of outstanding) {
        if (stopped) return;
        try { await admit(entry); } catch { continue; }
        outstanding.delete(id);
        await fs.rm(file(id), { force: true }).catch(() => console.warn('[dispatch-results] Could not clear a recovered receipt'));
      }
    } finally {
      running = false;
      schedule();
    }
  };
  const defer = async (entry: DispatchEntry) => {
    outstanding.set(entry.id, entry);
    try {
      await fs.mkdir(directory, { recursive: true, mode: 0o700 });
      await fs.writeFile(file(entry.id), JSON.stringify(entry), { mode: 0o600 });
    } finally { schedule(); }
  };
  const restore = async () => {
    const names = await fs.readdir(directory).catch(error => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    for (const name of names) {
      if (!/^dispatch-[\w-]+\.json$/.test(name)) continue;
      try {
        const entry = schema.parse(JSON.parse(await fs.readFile(path.join(directory, name), 'utf8')));
        if (name === `${entry.id}.json`) outstanding.set(entry.id, entry);
      } catch { console.warn('[dispatch-results] Could not read a dispatch receipt'); }
    }
    await retry();
  };
  return { defer, restore, stop: () => { stopped = true; clearTimeout(timer); },
    pending: () => [...outstanding.values()].map(entry => ({ ...entry, deliveryProblem: true as const })) };
}
