import { z } from 'zod';

import { binding } from '../../../native.js';
import { workflowFiles, type WorkflowFiles } from '../../../workflow-files.js';

const EVENTS_DIRECTORY = 'workflow-webhook-events';
export const MAX_LOG = 20;
export const DEDUP_WINDOW_MS = 7 * 24 * 60 * 60_000;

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

const prune = binding<(hook: WebhookRecord, cutoff: number) => void>('workflowHook.prune');
export function createWebhookStore(options: WorkflowFiles) {
  const { path, dataDir, fsPromises, now = Date.now } = options;
  const files = workflowFiles(options, 'workflow-webhooks', 'hooks', hookSchema);
  const { list, get } = files;
  const eventsPath = path.join(dataDir, EVENTS_DIRECTORY);
  const update = <T>(key: string, change: (hook: WebhookRecord | null) => { hook?: WebhookRecord; result: T }) =>
    files.update(key, previous => {
      const { hook, result } = change(previous);
      if (hook === undefined) return { result };
      prune(hook, now() - DEDUP_WINDOW_MS);
      return { value: hook, result };
    });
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
}

export type WebhookStore = ReturnType<typeof createWebhookStore>;
