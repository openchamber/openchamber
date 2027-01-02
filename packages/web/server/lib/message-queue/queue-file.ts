import fs from 'fs';
import path from 'path';
import type { z } from 'zod';
import { asNonEmptyString, isRecord } from '../shared/object-guards.js';
import { parseSettledKeys, type SettledKeys } from './enqueue-cancels.js';
import { failureMessage } from './send-failures.js';
import type { QueuedItem, SessionQueue } from './runtime.js';

const QUEUE_FILE_NAME = 'message-queue.json';
const QUEUE_FILE_VERSION = 1;
const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{4,128}$/;

export const isValidSessionId = (value: string | undefined): value is string => SESSION_ID_PATTERN.test(asNonEmptyString(value) ?? '');

export interface QueueState {
  queues: ReadonlyMap<string, SessionQueue>;
  settled: SettledKeys;
  revision: number;
}

export function createQueueFile({ dataDir, now, itemSchema }: {
  dataDir: string;
  now: () => number;
  itemSchema: z.ZodType<QueuedItem | null>;
}) {
  const filePath = path.join(dataDir, QUEUE_FILE_NAME);
  let writes = Promise.resolve();
  const empty = (): QueueState => ({ queues: new Map(), settled: new Map(), revision: 0 });

  const read = async (): Promise<QueueState> => {
    let raw;
    try {
      raw = await fs.promises.readFile(filePath, 'utf8');
    } catch (error) {
      if (isRecord(error) && error.code === 'ENOENT') return empty();
      throw error;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      const backup = `${filePath}.corrupt-${now()}`;
      await fs.promises.rename(filePath, backup).catch(() => undefined);
      console.warn(`[message-queue] queue file was unreadable and moved to ${backup}: ${failureMessage(error)}`);
      return empty();
    }
    const stored = isRecord(parsed) ? parsed : {};
    const queues = new Map<string, SessionQueue>();
    for (const [sessionId, value] of Object.entries(isRecord(stored.sessions) ? stored.sessions : {})) {
      if (!isRecord(value) || !isValidSessionId(sessionId)) continue;
      const directory = asNonEmptyString(value.directory);
      const items = (Array.isArray(value.items) ? value.items : []).map((entry) => itemSchema.parse(entry)).filter((item) => item !== null);
      if (!directory || items.length === 0) continue;
      queues.set(sessionId, { directory, items });
    }
    const revision = Number(stored.revision);
    return { queues, settled: parseSettledKeys(stored.settled), revision: Number.isFinite(revision) && revision >= 0 ? Math.floor(revision) : 0 };
  };

  const locked = <Result>(task: () => Promise<Result>) => {
    const run = writes.then(task);
    writes = run.then(() => undefined, () => undefined);
    return run;
  };

  const write = async ({ queues, settled, revision }: QueueState) => {
    const payload = {
      version: QUEUE_FILE_VERSION,
      revision,
      sessions: Object.fromEntries(Array.from(queues, ([sessionId, queue]) => [sessionId, { directory: queue.directory, items: queue.items }])),
      settled: Object.fromEntries(settled),
    };
    try {
      await fs.promises.mkdir(dataDir, { recursive: true });
      const tmpPath = `${filePath}.${process.pid}.tmp`;
      await fs.promises.writeFile(tmpPath, JSON.stringify(payload), { encoding: 'utf8', mode: 0o600 });
      await fs.promises.rename(tmpPath, filePath);
    } catch (error) {
      console.warn('[message-queue] failed to persist queue:', failureMessage(error));
      throw error;
    }
  };

  return { read, write, locked, flush: () => writes };
}
