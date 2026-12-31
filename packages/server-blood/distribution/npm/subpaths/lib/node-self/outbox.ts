import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { assignmentSchema } from '../dispatch-results/assignment.js';
import { REPORT_CAUSES } from '../dispatch-results/message.js';
import { waitNoteSchema } from '../dispatch-results/report.js';
import { areRemoteMachineFilesBlocked } from '../enterprise-mode.js';
import { writePrivateFileAtomic } from '../opencode/atomic-write.js';
import type * as API from '../../../contracts/lib/node-self/outbox.js';
export type { DispatchOutboxStore, OutboxEntry } from '../../../contracts/lib/node-self/outbox.js';

export const DISPATCH_OUTBOX_HINT = 'openchamber:dispatch.outbox';
const text = z.string();
const id = text.min(1);
const flag = z.literal(true).optional();
const recipient = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('session'), sessionId: id }),
  z.object({ kind: z.literal('workflow-agent'), runId: id, agentKey: id }),
]);
const metadata = z.object({
  source: z.literal('openchamber-session'), sessionID: id, assignment: assignmentSchema.optional(),
  lastReply: text.optional(), state: z.enum(['completed', 'error', 'cancelled']),
  status: z.enum(['done', 'waiting', 'needs-decision', 'failed']).optional(), title: text.optional(),
  origin: z.object({ kind: id, id, name: text }).optional(), chosenByAuto: flag, wakesLead: flag,
  leftover: flag, oneShot: flag, cause: z.enum(REPORT_CAUSES).optional().catch(() => undefined),
  wait: waitNoteSchema.optional(), outcome: z.unknown().optional(),
});
export const outboxEntrySchema: typeof API.outboxEntrySchema = z.object({
  id: text.regex(/^msg_[A-Za-z0-9]{8,64}$/), hub: id, recipient, sessionId: id, text, description: text, metadata,
  wake: z.boolean(), at: text, acked: z.boolean(), ackedAt: text.optional(), final: flag,
});
const file = z.object({ version: z.literal(1), entries: z.array(z.unknown()) });
const missing = z.object({ code: z.literal('ENOENT') });
const options = { limit: 8 * 1024 * 1024 - 1024, size: (row: API.OutboxEntry) => Buffer.byteLength(JSON.stringify(row)) + 1 };
const collect = binding<(rows: API.OutboxEntry[], hub: string, cursor: string | null, strip: boolean,
  limits?: typeof options) => Awaited<ReturnType<API.DispatchOutboxStore['page']>>>('spaces.outboxCollect');
const confirm = binding<(rows: API.OutboxEntry[], hub: string, keys: Set<string>, now: () => string) => number>('spaces.outboxConfirm');
export const createDispatchOutboxStore: typeof API.createDispatchOutboxStore = ({
  dataDir, onWrite = () => undefined, now = Date.now, logger = console,
}) => {
  const path = join(dataDir, 'dispatch-outbox.json');
  let tail = Promise.resolve();
  async function load() {
    const raw = await readFile(path, 'utf8').catch(error => {
      if (missing.safeParse(error).success) return null;
      throw error;
    });
    if (raw === null) return [];
    const parsed = file.safeParse(JSON.parse(raw));
    if (!parsed.success) throw new Error('the outbox file is not an outbox');
    return parsed.data.entries.flatMap(row => {
      const entry = outboxEntrySchema.safeParse(row);
      return entry.success ? [entry.data] : [];
    });
  }
  function serial<T>(work: (entries: API.OutboxEntry[]) => T | Promise<T>) {
    const result = tail.then(async () => work(await load()));
    tail = result.then(() => undefined, () => undefined);
    return result;
  }
  async function save(rows: API.OutboxEntry[]) {
    const entries = rows.filter(entry => {
      if (entry.acked) return now() - Date.parse(entry.ackedAt ?? entry.at) < 86400000;
      if (now() - Date.parse(entry.at) < 30 * 86400000) return true;
      logger.warn?.(`[node-self] dropped the result of ${entry.sessionId} for a hub that never collected it in 30 days`);
      return false;
    });
    await mkdir(dataDir, { recursive: true });
    writePrivateFileAtomic(path, JSON.stringify({ version: 1, entries }));
  }
  return {
    write: entry => serial(async rows => {
      if (rows.some(item => item.id === entry.id)) return;
      const record = outboxEntrySchema.parse(entry);
      if (options.size(record) > options.limit) throw new Error('This report is too large for the machine outbox. Send less evidence per report.');
      await save([...rows, record]);
      onWrite(entry.hub);
    }),
    list: hub => serial(rows => collect(rows, hub, null, areRemoteMachineFilesBlocked()).entries),
    page: (hub, cursor) => serial(rows => collect(rows, hub, cursor, areRemoteMachineFilesBlocked(), options)),
    ack: (hub, ids) => serial(async rows => {
      const count = confirm(rows, hub, new Set(ids), () => new Date(now()).toISOString());
      if (count) await save(rows);
      return count;
    }),
  };
};
