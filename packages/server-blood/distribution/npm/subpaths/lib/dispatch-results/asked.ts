import { z } from 'zod';
import { binding } from '../../native.js';
import { commandPositionSchema } from '../openchamber-sessions/command-position.js';
import type * as API from '../../../contracts/lib/dispatch-results/asked.js';
export type { SentPrompt } from '../../../contracts/lib/dispatch-results/asked.js';

const optionalId = z.string().min(1).optional();
export const sentPromptSchema = commandPositionSchema.partial().extend({ id: optionalId, now: z.literal(true).optional() });
export const askedSchema = z.array(sentPromptSchema.extend({ turn: optionalId }));
const item = z.object({ id: z.string(), type: z.string(), metadata: z.unknown().optional() });
const signature = z.object({ openchamber: z.object({ promptedBy: z.object({ sessionID: z.string() }) }) });
const rowsOf = (items: unknown[]) => items.flatMap(raw => {
  const row = item.safeParse(raw).data;
  return row ? [{ id: row.id, type: row.type, sender: signature.safeParse(row.metadata).data?.openchamber.promptedBy.sessionID }] : [];
});
type Asked = z.infer<typeof askedSchema>[number];
type Entry = Parameters<typeof API.placeAsked>[0];
type History = Parameters<typeof API.placeAsked>[1];
type Rows = ReturnType<typeof rowsOf>;
const find = binding<(entry: Entry, asked: Asked, rows: Rows) => Asked | null>('dispatch.findPrompt');
const fresh = binding<(entry: Entry, rows: Rows) => boolean>('dispatch.newAssignment');
const answer = binding<(entry: Entry, turns: History['turns'], now: boolean) => number>('dispatch.firstAnswer');
export const hasNewAssignment: typeof API.hasNewAssignment = (entry, records) => fresh(entry, rowsOf(records));
export const firstAnswer: typeof API.firstAnswer = (entry, turns) => answer(entry, turns, false);
export const owesAnswerNow: typeof API.owesAnswerNow = (entry, turns) => entry.held?.asked === true || firstAnswer(entry, turns) >= 0;
export const wantsAnswerNow: typeof API.wantsAnswerNow = (entry, turns) => entry.held?.askedNow === true || answer(entry, turns, true) >= 0;
export const heldCause: typeof API.heldCause = (entry, turns, { watch, works }) => {
  if (wantsAnswerNow(entry, turns)) return 'answer';
  if (watch) return 'stopped';
  if (works) return owesAnswerNow(entry, turns) ? 'reply' : 'works';
  return undefined;
};
export const mergeAsked: typeof API.mergeAsked = (entry, asked) => {
  if (asked) entry.asked = [...(entry.asked ?? []), ...asked];
};
export const sentPromptOf: typeof API.sentPromptOf = ({ assignmentId, commandPosition }, now) => {
  const prompt = assignmentId ? { id: assignmentId } : commandPosition;
  return prompt && now ? { ...prompt, now: true } : prompt;
};
async function locate(entry: Entry, asked: Asked, rows: Rows, { turns, readInbox }: History) {
  if (asked.turn !== undefined) return asked;
  const match = find(entry, asked, rows);
  if (match) return match;
  const first = turns[0];
  if (!first || (entry.afterIdleId && rows.some(row => row.id === entry.afterIdleId))) return asked;
  const inbox = rowsOf(await readInbox() ?? []);
  const pending = inbox.some(row => asked.id === undefined
    ? row.type === 'user' && !asked.pending?.includes(row.id) : row.id === asked.id);
  return pending ? asked : { ...asked, turn: first.idleId };
}
export const placeAsked: typeof API.placeAsked = async (entry, history) => {
  if (!entry.asked) return { forgotten: false, missed: [], missedNow: false };
  const rows = rowsOf(history.records);
  const original = [...entry.asked];
  for (const prompt of original) {
    const placed = await locate(entry, prompt, rows, history);
    entry.asked = entry.asked.map(other => other === prompt ? placed : other);
  }
  const available = new Set(history.turns.map(turn => turn.idleId));
  const missed = new Set<string>();
  let missedNow = false;
  const kept = entry.asked.filter(({ turn, now }) => {
    if (turn === undefined || available.has(turn)) return true;
    if (entry.quiet?.includes(turn)) {
      missed.add(turn);
      if (now) missedNow = true;
    }
    return false;
  });
  if (kept.length) entry.asked = kept;
  else delete entry.asked;
  return { forgotten: kept.length < original.length, missed: [...missed], missedNow };
};
