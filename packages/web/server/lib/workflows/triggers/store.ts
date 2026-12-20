import crypto from 'node:crypto';
import type fs from 'node:fs/promises';
import type pathModule from 'node:path';
import { z } from 'zod';

import { hasErrorCode } from '../contracts.js';

const FILE_NAME = 'workflow-triggers.json';
const CLAIMS_DIRECTORY = 'workflow-trigger-claims';
const FILE_VERSION = 1;
const CLAIM_RETENTION_MS = 24 * 60 * 60_000;

const lastFireSchema = z.object({
  at: z.number(),
  index: z.number().int().nonnegative(),
  outcome: z.enum(['started', 'skipped', 'failed', 'queued']),
  runId: z.string().optional(),
  reason: z.string().optional(),
});

const entrySchema = z.object({
  key: z.string().min(1),
  directory: z.string().min(1),
  name: z.string().min(1),
  approved: z.string().nullable(),
  lastFire: lastFireSchema.optional(),
  queue: z.array(z.object({
    id: z.string().default(''),
    fingerprint: z.string().default(''),
    index: z.number().int().nonnegative(),
    payload: z.record(z.string(), z.json()),
    at: z.number(),
  })).default([]),
});

const fileSchema = z.object({ version: z.literal(FILE_VERSION), workflows: z.array(z.unknown()) });

export type TriggerEntry = z.infer<typeof entrySchema>;
export type TriggerFire = z.infer<typeof lastFireSchema>;

export const triggerKeyOf = (directory: string, name: string) => crypto.createHash('sha256').update(`${directory}\0${name}`).digest('hex').slice(0, 24);

const hashed = (text: string) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 24);

export const createTriggerStore = ({ fsPromises, path, dataDir, now = Date.now }: {
  fsPromises: Pick<typeof fs, 'readFile' | 'writeFile' | 'rename' | 'mkdir' | 'readdir' | 'rm'>;
  path: Pick<typeof pathModule, 'join'>;
  dataDir: string;
  now?: () => number;
}) => {
  const filePath = path.join(dataDir, FILE_NAME);
  const claimsPath = path.join(dataDir, CLAIMS_DIRECTORY);
  let writes = Promise.resolve();

  const read = async () => {
    const entries = new Map<string, TriggerEntry>();
    let raw;
    try {
      raw = await fsPromises.readFile(filePath, 'utf8');
    } catch (error) {
      if (hasErrorCode(error) && error.code === 'ENOENT') return entries;
      throw error;
    }
    let stored;
    try {
      stored = fileSchema.safeParse(JSON.parse(raw)).data;
    } catch {
      stored = undefined;
    }
    if (!stored) {
      const aside = `${filePath}.corrupt-${now()}`;
      await fsPromises.rename(filePath, aside).catch(() => undefined);
      console.warn(`[workflow-triggers] ${FILE_NAME} was unreadable and moved to ${aside}`);
      return entries;
    }
    for (const value of stored.workflows) {
      const entry = entrySchema.safeParse(value);
      if (entry.success) entries.set(entry.data.key, entry.data);
    }
    return entries;
  };

  const update = (fallback: TriggerEntry, change: (entry: TriggerEntry) => void) => {
    const write = writes.then(async () => {
      const entries = await read();
      const entry = entries.get(fallback.key) ?? { ...fallback };
      change(entry);
      entries.set(entry.key, entry);
      await fsPromises.mkdir(dataDir, { recursive: true });
      const temporary = `${filePath}.${process.pid}.tmp`;
      await fsPromises.writeFile(temporary, JSON.stringify({ version: FILE_VERSION, workflows: [...entries.values()] }), { encoding: 'utf8', mode: 0o600 });
      await fsPromises.rename(temporary, filePath);
      return entry;
    });
    writes = write.then(() => undefined, (error) => console.warn('[workflow-triggers] could not save:', error instanceof Error ? error.message : error));
    return write;
  };

  const get = async (key: string) => (await writes.then(read)).get(key) ?? null;

  const list = async () => [...(await writes.then(read)).values()];

  const claim = async (slot: string, occurrence: string) => {
    const prefix = `${hashed(slot)}-`;
    const file = `${prefix}${hashed(occurrence)}`;
    await fsPromises.mkdir(claimsPath, { recursive: true, mode: 0o700 });
    try {
      await fsPromises.writeFile(path.join(claimsPath, file), String(now()), { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if (hasErrorCode(error) && error.code === 'EEXIST') return false;
      throw error;
    }
    const names = await fsPromises.readdir(claimsPath).catch(() => []);
    await Promise.all(names.filter((name) => name.startsWith(prefix) && name !== file).map(async (name) => {
      const claimedAt = Number(await fsPromises.readFile(path.join(claimsPath, name), 'utf8').catch(() => '0'));
      if (now() - claimedAt > CLAIM_RETENTION_MS) await fsPromises.rm(path.join(claimsPath, name), { force: true }).catch(() => undefined);
    }));
    return true;
  };

  const unclaim = (slot: string, occurrence: string) => fsPromises.rm(path.join(claimsPath, `${hashed(slot)}-${hashed(occurrence)}`), { force: true });

  return { update, get, list, claim, unclaim };
};

export type TriggerStore = ReturnType<typeof createTriggerStore>;
