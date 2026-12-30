import fs from 'node:fs/promises';
import path from 'node:path';
import { writePrivateFileAtomic } from '../opencode/atomic-write.js';

import { z } from 'zod';
import { assignmentSchema } from '../dispatch-results/assignment.js';
import { REPORT_CAUSES } from '../dispatch-results/message.js';
import { waitNoteSchema } from '../dispatch-results/report.js';
import { areRemoteMachineFilesBlocked } from '../enterprise-mode.js';
import { isRecord } from '../shared/object-guards.js';

const OUTBOX_FILE_NAME = 'dispatch-outbox.json';
export const DISPATCH_OUTBOX_HINT = 'openchamber:dispatch.outbox';

const DAY_MS = 24 * 60 * 60_000;
const ACKED_KEEP_MS = DAY_MS;
const UNACKED_KEEP_MS = 30 * DAY_MS;
const PAGE_MAX_BYTES = 8 * 1024 * 1024 - 1024;
const PAGE_MAX_ENTRIES = 1_000;

const recipientSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('session'), sessionId: z.string().min(1) }),
  z.object({ kind: z.literal('workflow-agent'), runId: z.string().min(1), agentKey: z.string().min(1) }),
]);

const originSchema = z.object({ kind: z.string().min(1), id: z.string().min(1), name: z.string() });

const outboxMetadataSchema = z.object({
  source: z.literal('openchamber-session'),
  sessionID: z.string().min(1),
  assignment: assignmentSchema.optional(),
  lastReply: z.string().optional(),
  state: z.enum(['completed', 'error', 'cancelled']),
  status: z.enum(['done', 'waiting', 'needs-decision', 'failed']).optional(),
  title: z.string().optional(),
  origin: originSchema.optional(),
  chosenByAuto: z.literal(true).optional(),
  wakesLead: z.literal(true).optional(),
  leftover: z.literal(true).optional(),
  oneShot: z.literal(true).optional(),
  cause: z.enum(REPORT_CAUSES).optional().catch(undefined),
  wait: waitNoteSchema.optional(),
  outcome: z.unknown().optional(),
});

export const outboxEntrySchema = z.object({
  id: z.string().regex(/^msg_[A-Za-z0-9]{8,64}$/),
  hub: z.string().min(1),
  recipient: recipientSchema,
  sessionId: z.string().min(1),
  text: z.string(),
  description: z.string(),
  metadata: outboxMetadataSchema,
  wake: z.boolean(),
  at: z.string(),
  acked: z.boolean(),
  ackedAt: z.string().optional(),
  final: z.literal(true).optional(),
});

export type OutboxEntry = z.infer<typeof outboxEntrySchema>;

const fileSchema = z.object({ version: z.literal(1), entries: z.array(z.unknown()) });

export interface DispatchOutboxStore {
  write(entry: OutboxEntry): Promise<void>;
  list(hub: string): Promise<OutboxEntry[]>;
  page(hub: string, after: string | null): Promise<{ entries: OutboxEntry[]; next: string | null }>;
  ack(hub: string, ids: readonly string[]): Promise<number>;
}

export function createDispatchOutboxStore({ dataDir, onWrite = () => undefined, now = Date.now, logger = console }: {
  dataDir: string;
  onWrite?: (hub: string) => void;
  now?: () => number;
  logger?: { warn?: (message: string) => void };
}): DispatchOutboxStore {
  const filePath = path.join(dataDir, OUTBOX_FILE_NAME);
  let queue: Promise<unknown> = Promise.resolve();

  const oneAtATime = <Result,>(work: () => Promise<Result>) => {
    const run = queue.then(work, work);
    queue = run.catch(() => undefined);
    return run;
  };

  const read = async (): Promise<OutboxEntry[]> => {
    let raw: string;
    try {
      raw = await fs.readFile(filePath, 'utf8');
    } catch (error) {
      if (z.object({ code: z.literal('ENOENT') }).safeParse(error).success) return [];
      throw error;
    }
    const stored = fileSchema.safeParse(JSON.parse(raw));
    if (!stored.success) throw new Error('the outbox file is not an outbox');
    return stored.data.entries.flatMap((entry) => {
      const parsed = outboxEntrySchema.safeParse(entry);
      return parsed.success ? [parsed.data] : [];
    });
  };

  const save = async (entries: OutboxEntry[]) => {
    await fs.mkdir(dataDir, { recursive: true });
    writePrivateFileAtomic(filePath, JSON.stringify({ version: 1, entries }));
  };

  const pruned = (entries: OutboxEntry[]) => entries.filter((entry) => {
    if (entry.acked) return now() - Date.parse(entry.ackedAt ?? entry.at) < ACKED_KEEP_MS;
    if (now() - Date.parse(entry.at) < UNACKED_KEEP_MS) return true;
    logger.warn?.(`[node-self] dropped the result of ${entry.sessionId} for a hub that never collected it in 30 days`);
    return false;
  });

  function stripCapture(entry: OutboxEntry) {
    const outcome = entry.metadata.outcome;
    if (!isRecord(outcome) || outcome.kind !== 'pool-request' || !('captured' in outcome)) return;
    delete outcome.captured;
    if (isRecord(outcome.input)) outcome.input.artifacts = null;
  }

  return {
    write: (entry) => oneAtATime(async () => {
      const entries = await read();
      if (entries.some((existing) => existing.id === entry.id)) return;
      const parsed = outboxEntrySchema.parse(entry);
      if (Buffer.byteLength(JSON.stringify(parsed)) + 1 > PAGE_MAX_BYTES) throw new Error('This report is too large for the machine outbox. Send less evidence per report.');
      await save(pruned([...entries, parsed]));
      onWrite(entry.hub);
    }),
    list: (hub) => oneAtATime(async () => {
      const entries = (await read()).filter((entry) => entry.hub === hub && !entry.acked);
      if (areRemoteMachineFilesBlocked()) entries.forEach(stripCapture);
      return entries;
    }),
    page: (hub, after) => oneAtATime(async () => {
      const stored = await read();
      const start = after === null ? 0 : stored.findIndex((entry) => entry.hub === hub && entry.id === after) + 1;
      const entries: OutboxEntry[] = [];
      const strip = areRemoteMachineFilesBlocked();
      let bytes = 0;
      for (const entry of stored.slice(start)) {
        if (entry.hub !== hub || entry.acked) continue;
        if (strip) stripCapture(entry);
        const size = Buffer.byteLength(JSON.stringify(entry)) + 1;
        if (entries.length >= PAGE_MAX_ENTRIES || bytes + size > PAGE_MAX_BYTES) return { entries, next: entries.at(-1)?.id ?? null };
        entries.push(entry);
        bytes += size;
      }
      return { entries, next: null };
    }),
    ack: (hub, ids) => oneAtATime(async () => {
      const wanted = new Set(ids);
      const entries = await read();
      let acknowledged = 0;
      const next = entries.map((entry) => {
        if (entry.hub !== hub || entry.acked || !wanted.has(entry.id)) return entry;
        acknowledged += 1;
        stripCapture(entry);
        return { ...entry, acked: true, ackedAt: new Date(now()).toISOString() };
      });
      if (acknowledged > 0) await save(pruned(next));
      return acknowledged;
    }),
  };
}
