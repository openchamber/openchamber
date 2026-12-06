import type fs from 'node:fs/promises';
import type pathModule from 'node:path';
import { z } from 'zod';

import { hasErrorCode } from '../contracts.js';

const FILE_NAME = 'workflow-webhooks.json';
const EVENTS_DIRECTORY = 'workflow-webhook-events';
const FILE_VERSION = 1;
export const MAX_LOG = 20;
export const DEDUP_WINDOW_MS = 7 * 24 * 60 * 60_000;
const MAX_SEEN = 10_000;

export const WEBHOOK_OUTCOMES = ['started', 'queued', 'ping', 'duplicate', 'filtered', 'refused', 'too-large', 'rate-limited', 'full', 'outdated', 'off', 'failed', 'expired'] as const;

const logSchema = z.object({
  at: z.number(),
  outcome: z.enum(WEBHOOK_OUTCOMES),
  via: z.enum(['relay', 'direct']).optional(),
  event: z.string().optional(),
  deliveryId: z.string().optional(),
  runId: z.string().optional(),
  reason: z.string().optional(),
});

const hookSchema = z.object({
  key: z.string().min(1),
  directory: z.string().min(1),
  name: z.string().min(1),
  id: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  secret: z.string().nullable(),
  createdAt: z.number(),
  log: z.array(logSchema).default([]),
  seen: z.record(z.string(), z.number()).default({}),
  github: z.object({ owner: z.string(), repo: z.string(), host: z.string(), hookId: z.number() }).optional(),
});

const fileSchema = z.object({ version: z.literal(FILE_VERSION), hooks: z.array(z.unknown()) });

const eventFileSchema = z.object({
  kind: z.literal('webhook'),
  provider: z.string(),
  event: z.string().nullable(),
  action: z.string().nullable(),
  deliveryId: z.string().nullable(),
  receivedAt: z.string(),
  via: z.enum(['relay', 'direct']),
  headers: z.record(z.string(), z.string()),
  body: z.json(),
});

export type WebhookEventFile = z.infer<typeof eventFileSchema>;

export type WebhookRecord = z.infer<typeof hookSchema>;
export type WebhookLogEntry = z.infer<typeof logSchema>;

export const createWebhookStore = ({ fsPromises, path, dataDir, now = Date.now }: {
  fsPromises: Pick<typeof fs, 'readFile' | 'writeFile' | 'rename' | 'mkdir' | 'readdir' | 'rm'>;
  path: Pick<typeof pathModule, 'join'>;
  dataDir: string;
  now?: () => number;
}) => {
  const filePath = path.join(dataDir, FILE_NAME);
  const eventsPath = path.join(dataDir, EVENTS_DIRECTORY);
  let writes = Promise.resolve();

  const read = async () => {
    const hooks = new Map<string, WebhookRecord>();
    let raw;
    try {
      raw = await fsPromises.readFile(filePath, 'utf8');
    } catch (error) {
      if (hasErrorCode(error) && error.code === 'ENOENT') return hooks;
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
      console.warn(`[workflow-webhooks] ${FILE_NAME} was unreadable and moved to ${aside}`);
      return hooks;
    }
    for (const value of stored.hooks) {
      const hook = hookSchema.safeParse(value);
      if (hook.success) hooks.set(hook.data.key, hook.data);
    }
    return hooks;
  };

  const prune = (hook: WebhookRecord) => {
    const cutoff = now() - DEDUP_WINDOW_MS;
    const kept = Object.entries(hook.seen).filter(([, at]) => at > cutoff).sort(([, a], [, b]) => a - b).slice(-MAX_SEEN);
    hook.seen = Object.fromEntries(kept);
    hook.log = hook.log.slice(-MAX_LOG);
  };

  const update = <T>(key: string, change: (hook: WebhookRecord | null) => { hook?: WebhookRecord | null; result: T }) => {
    const write = writes.then(async () => {
      const hooks = await read();
      const { hook, result } = change(hooks.get(key) ?? null);
      if (hook === undefined) return result;
      if (hook === null) hooks.delete(key);
      else {
        prune(hook);
        hooks.set(key, hook);
      }
      await fsPromises.mkdir(dataDir, { recursive: true });
      const temporary = `${filePath}.${process.pid}.tmp`;
      await fsPromises.writeFile(temporary, JSON.stringify({ version: FILE_VERSION, hooks: [...hooks.values()] }), { encoding: 'utf8', mode: 0o600 });
      await fsPromises.rename(temporary, filePath);
      return result;
    });
    writes = write.then(() => undefined, (error) => console.warn('[workflow-webhooks] could not save:', error instanceof Error ? error.message : error));
    return write;
  };

  const list = async () => [...(await writes.then(read)).values()];
  const get = async (key: string) => (await writes.then(read)).get(key) ?? null;
  const byId = async (id: string) => (await list()).find((hook) => hook.id === id) ?? null;

  const eventFile = (id: string) => path.join(eventsPath, `${id.replace(/[^A-Za-z0-9_-]/g, '')}.json`);
  const writeEvent = async (id: string, payload: WebhookEventFile) => {
    await fsPromises.mkdir(eventsPath, { recursive: true, mode: 0o700 });
    await fsPromises.writeFile(eventFile(id), JSON.stringify(payload), { encoding: 'utf8', mode: 0o600 });
  };
  const readEvent = async (id: string) => eventFileSchema.parse(JSON.parse(await fsPromises.readFile(eventFile(id), 'utf8')));
  const removeEvent = (id: string) => fsPromises.rm(eventFile(id), { force: true });
  const eventIds = async () => (await fsPromises.readdir(eventsPath).catch(() => [])).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5));

  return { update, list, get, byId, writeEvent, readEvent, removeEvent, eventIds };
};

export type WebhookStore = ReturnType<typeof createWebhookStore>;
