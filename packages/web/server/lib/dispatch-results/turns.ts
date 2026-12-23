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

export const readDispatchOutcome = (records: unknown[], dispatchedAt: number, afterIdleId?: string | null, { withText = false }: { withText?: boolean } = {}): DispatchOutcome | null => {
  const idleIndex = records.findIndex((record) => parsedData(recordTypeSchema.safeParse(record))?.type === 'idle');
  if (idleIndex === -1) return null;
  const idle = parsedData(idleRecordSchema.safeParse(records[idleIndex]));
  if (!idle) return null;
  const byOrder = afterIdleId !== undefined;
  if (byOrder ? idle.id === afterIdleId : idle.time.created < dispatchedAt) return null;
  const baselineIndex = byOrder && afterIdleId !== null
    ? records.findIndex((record) => parsedData(recordIdSchema.safeParse(record))?.id === afterIdleId)
    : -1;
  const turnRecords = records.slice(idleIndex + 1, baselineIndex === -1 ? undefined : baselineIndex);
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

export interface FollowedTurn {
  idleId: string;
  outcome: DispatchOutcome;
}

export const turnsAfter = (records: unknown[], entry: Pick<DispatchEntry, 'afterIdleId' | 'dispatchedAt'>, upTo?: string): FollowedTurn[] => {
  const idles = records.flatMap((record, index) => {
    const idle = parsedData(idleRecordSchema.safeParse(record));
    return idle ? [{ index, id: idle.id }] : [];
  });
  if (entry.afterIdleId === undefined) {
    const outcome = readDispatchOutcome(records, entry.dispatchedAt);
    const newest = idles[0];
    return outcome && newest ? [{ idleId: newest.id, outcome }] : [];
  }
  const baseline = entry.afterIdleId === null ? -1 : idles.findIndex((idle) => idle.id === entry.afterIdleId);
  let newer = (baseline === -1 ? idles : idles.slice(0, baseline)).reverse();
  if (upTo) {
    const last = newer.findIndex((idle) => idle.id === upTo);
    if (last !== -1) newer = newer.slice(0, last + 1);
  }
  return newer.flatMap((idle, position) => {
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
