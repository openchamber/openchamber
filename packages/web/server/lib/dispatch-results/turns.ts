import { z } from 'zod';
import { idleRecordSchema } from './assignment.js';
import type { DispatchOutcome } from './message.js';
import type { DispatchEntry } from './runtime.js';

const timeSchema = z.number().finite().nonnegative();

const assistantRecordSchema = z.object({
  type: z.literal('assistant'),
  content: z.array(z.unknown()).default([]),
  error: z.object({ message: z.string().optional() }).nullish(),
  time: z.object({ created: timeSchema }),
});

const textContentSchema = z.object({ type: z.literal('text'), text: z.string() });

const recordTypeSchema = z.object({ type: z.string() });
const recordIdSchema = z.object({ id: z.string() });

const parsedData = <Data>(parsed: z.ZodSafeParseResult<Data>) => parsed.success ? parsed.data : null;

const assistantText = (assistant: z.infer<typeof assistantRecordSchema>) => assistant.content
  .map((item) => parsedData(textContentSchema.safeParse(item))?.text ?? '')
  .join('')
  .trim();

const OUTCOME_STATES = {
  succeeded: 'completed', failed: 'error', interrupted: 'cancelled',
} satisfies Record<z.infer<typeof idleRecordSchema>['outcome'], DispatchOutcome['state']>;

const idleRecords = (records: unknown[]) => records.flatMap((record, index) => {
  const idle = parsedData(idleRecordSchema.safeParse(record));
  return idle ? [{ ...idle, index }] : [];
});

type IdleRecord = ReturnType<typeof idleRecords>[number];

const typesOf = (records: unknown[]) => records.map((record) => parsedData(recordTypeSchema.safeParse(record))?.type);
const isTurnType = (type: string | undefined) => type === 'assistant' || type === 'user' || type === 'synthetic';

const compactionOnly = (records: unknown[], idles: IdleRecord[], idle: IdleRecord) => {
  const older = idles[idles.indexOf(idle) + 1];
  if (!older) return false;
  const types = typesOf(records.slice(idle.index + 1, older.index));
  return types.includes('compaction') && !types.some(isTurnType);
};

const turnIdle = (records: unknown[], idles: IdleRecord[], from: IdleRecord, baseline?: string | null) => {
  let idle = from;
  while (idle.id !== baseline && compactionOnly(records, idles, idle)) idle = idles[idles.indexOf(idle) + 1] ?? idle;
  return idle;
};

export const realIdleId = (records: unknown[], idleId: string) => {
  const idles = idleRecords(records);
  const idle = idles.find(({ id }) => id === idleId);
  return idle ? turnIdle(records, idles, idle).id : idleId;
};

const needsOlderRecords = (records: unknown[], cursors: (string | null | undefined)[]) => {
  const oldest = idleRecords(records).at(-1);
  if (!oldest || typesOf(records.slice(oldest.index + 1)).some(isTurnType)) return false;
  return cursors.some((cursor) => !cursor || !records.some((record) => parsedData(recordIdSchema.safeParse(record))?.id === cursor));
};

interface RecordPage<Item> {
  data: Item[];
  cursor?: { next?: string | null | undefined } | undefined;
}

export const withOlderRecords = async <Item>(page: RecordPage<Item>, limit: number, cursors: (string | null | undefined)[], readOlder: (cursor: string) => Promise<RecordPage<Item> | null>) => {
  const next = page.cursor?.next;
  if (page.data.length < limit || !next || !needsOlderRecords(page.data, cursors)) return page.data;
  const older = await readOlder(next);
  return older && [...page.data, ...older.data];
};

export const readDispatchOutcome = (records: unknown[], dispatchedAt: number, afterIdleId?: string | null, { withText = false }: { withText?: boolean } = {}): DispatchOutcome | null => {
  const idles = idleRecords(records);
  const newest = idles[0];
  if (!newest || newest.index !== typesOf(records).indexOf('idle')) return null;
  const idle = turnIdle(records, idles, newest, afterIdleId);
  const byOrder = afterIdleId !== undefined;
  if (byOrder ? idle.id === afterIdleId : idle.time.created < dispatchedAt) return null;
  const baselineIndex = byOrder && afterIdleId !== null
    ? records.findIndex((record) => parsedData(recordIdSchema.safeParse(record))?.id === afterIdleId)
    : -1;
  const turnRecords = records.slice(idle.index + 1, baselineIndex === -1 ? undefined : baselineIndex);
  const replies = turnRecords
    .map((record) => parsedData(assistantRecordSchema.safeParse(record)))
    .filter((assistant): assistant is z.infer<typeof assistantRecordSchema> => assistant !== null && (byOrder || assistant.time.created >= dispatchedAt));
  const reply = replies[0];
  const textReply = withText ? replies.find((assistant) => assistantText(assistant)) : reply;
  return {
    state: OUTCOME_STATES[idle.outcome],
    text: textReply ? assistantText(textReply) : '',
    errorMessage: reply?.error?.message?.trim() ?? '',
  };
};

const turnRecordSchema = z.object({
  type: z.enum(['user', 'assistant', 'idle']),
  finish: z.string().optional().catch(undefined),
  time: z.object({ created: timeSchema }).optional().catch(undefined),
});

export const hasUnendedTurn = (records: unknown[], startedAt = 0) => {
  const newest = records.map((record) => parsedData(turnRecordSchema.safeParse(record))).find((record) => record !== null);
  if (!newest || newest.type === 'idle') return false;
  const { finish, time } = newest;
  return !finish || finish === 'tool-calls' || !time || time.created >= startedAt;
};

export interface FollowedTurn {
  idleId: string;
  outcome: DispatchOutcome;
}

export const cutOffTurn = (records: unknown[], idleId: string): FollowedTurn[] => {
  const end = { type: 'idle', id: 'cut-off', outcome: 'interrupted', time: { created: 0 } };
  const outcome = readDispatchOutcome([end, ...records], 0, idleRecords(records)[0]?.id ?? null, { withText: true });
  return outcome ? [{ idleId, outcome }] : [];
};

export const latestIdleId = (records: unknown[], idleId: string) => {
  const real = realIdleId(records, idleId);
  return idleRecords(records).find(({ id }) => realIdleId(records, id) === real)?.id ?? idleId;
};

export const turnsAfter = (records: unknown[], entry: Pick<DispatchEntry, 'afterIdleId' | 'dispatchedAt'>, upTo?: string): FollowedTurn[] => {
  const idles = idleRecords(records);
  if (entry.afterIdleId === undefined) {
    const outcome = readDispatchOutcome(records, entry.dispatchedAt);
    const newest = idles[0];
    return outcome && newest ? [{ idleId: turnIdle(records, idles, newest).id, outcome }] : [];
  }
  const baseline = entry.afterIdleId === null ? -1 : idles.findIndex((idle) => idle.id === entry.afterIdleId);
  let newer = (baseline === -1 ? idles : idles.slice(0, baseline)).reverse();
  if (upTo) {
    const last = newer.findIndex((idle) => idle.id === upTo);
    if (last !== -1) newer = newer.slice(0, last + 1);
  }
  return newer.flatMap((idle, position) => {
    if (compactionOnly(records, idles, idle)) return [];
    const before = position === 0 ? entry.afterIdleId ?? null : newer[position - 1]?.id ?? null;
    const outcome = readDispatchOutcome(records.slice(idle.index), entry.dispatchedAt, before);
    return outcome ? [{ idleId: idle.id, outcome }] : [];
  });
};

export const turnEndedBy = (records: unknown[], idleId: string): FollowedTurn[] => {
  const idles = records.flatMap((record, index) => {
    const idle = parsedData(idleRecordSchema.safeParse(record));
    return idle ? [{ index, id: idle.id }] : [];
  });
  const position = idles.findIndex(({ id }) => id === idleId);
  const idle = idles[position];
  const outcome = idle && readDispatchOutcome(records.slice(idle.index), 0, idles[position + 1]?.id ?? null);
  return outcome ? [{ idleId, outcome }] : [];
};
