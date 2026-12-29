import { z } from 'zod';
import { commandPositionSchema, type CommandPosition } from '../openchamber-sessions/command-position.js';
import type { ReportCause } from './message.js';
import type { DispatchEntry } from './runtime.js';
import type { FollowedTurn } from './turns.js';

export const sentPromptSchema = commandPositionSchema.partial().extend({ id: z.string().min(1).optional(), now: z.literal(true).optional() });
export type SentPrompt = z.infer<typeof sentPromptSchema>;

const CLAIMED_KEPT = 20;
export const askedSchema = z.array(sentPromptSchema.extend({ turn: z.string().min(1).optional() }));
type Asked = z.infer<typeof askedSchema>[number];

export const mergeAsked = (entry: DispatchEntry, asked: DispatchEntry['asked']) => {
  if (asked) entry.asked = [...(entry.asked ?? []), ...asked];
};

export const sentPromptOf = ({ assignmentId, commandPosition }: { assignmentId?: string | undefined; commandPosition?: CommandPosition | undefined }, answerNow?: boolean): SentPrompt | undefined => {
  const prompt = assignmentId ? { id: assignmentId } : commandPosition;
  return prompt && answerNow ? { ...prompt, now: true } : prompt;
};

const rowSchema = z.object({ id: z.string(), type: z.string(), metadata: z.unknown().optional() });
const signedByAgentSchema = z.object({ metadata: z.object({ openchamber: z.object({ promptedBy: z.object({ sessionID: z.string() }) }) }) });
type Row = z.infer<typeof rowSchema>;

const rowsOf = (items: unknown[]) => items.flatMap((item) => rowSchema.safeParse(item).data ?? []);

export const hasNewAssignment = (entry: DispatchEntry, records: unknown[]) => {
  for (const row of rowsOf(records)) {
    if (row.id === entry.afterIdleId) break;
    if (row.type !== 'user') continue;
    const sender = signedByAgentSchema.safeParse(row).data?.metadata.openchamber.promptedBy.sessionID;
    if (!sender || sender === entry.parentSessionId) return true;
  }
  return false;
};

const findMessage = (asked: Asked, entry: DispatchEntry, newestFirst: Row[]) => {
  if (asked.id !== undefined) return newestFirst.find(({ id }) => id === asked.id);
  const before = newestFirst.findIndex(({ id }) => id === asked.after);
  const notItsOwn = new Set([...(asked.pending ?? []), ...(entry.claimed ?? []), ...(entry.asked ?? []).map(({ id }) => id)]);
  return newestFirst.slice(0, before === -1 ? undefined : before)
    .findLast((row) => row.type === 'user' && !notItsOwn.has(row.id) && !signedByAgentSchema.safeParse(row).success);
};

interface History {
  records: unknown[];
  turns: FollowedTurn[];
  readInbox: () => Promise<unknown[] | null>;
}

const place = async (asked: Asked, entry: DispatchEntry, newestFirst: Row[], { turns, readInbox }: History): Promise<Asked> => {
  if (asked.turn !== undefined) return asked;
  const message = findMessage(asked, entry, newestFirst);
  if (message) {
    if (!entry.claimed?.includes(message.id)) entry.claimed = [...(entry.claimed ?? []), message.id].slice(-CLAIMED_KEPT);
    const turn = newestFirst.slice(0, newestFirst.indexOf(message)).findLast(({ type }) => type === 'idle')?.id;
    const placed: Asked = { id: message.id };
    if (turn !== undefined) placed.turn = turn;
    if (asked.now) placed.now = true;
    return placed;
  }
  const cursor = entry.afterIdleId ? newestFirst.findIndex(({ id }) => id === entry.afterIdleId) : -1;
  const oldestTurn = turns[0];
  if (!oldestTurn || cursor !== -1) return asked;
  const stillInInbox = rowsOf(await readInbox() ?? []).some(({ id, type }) => (asked.id === undefined ? type === 'user' && !asked.pending?.includes(id) : id === asked.id));
  return stillInInbox ? asked : { ...asked, turn: oldestTurn.idleId };
};

export const placeAsked = async (entry: DispatchEntry, history: History) => {
  const missed: string[] = [];
  let missedNow = false;
  if (!entry.asked) return { forgotten: false, missed, missedNow };
  const newestFirst = rowsOf(history.records);
  const before = entry.asked.length;
  for (const asked of [...entry.asked]) {
    const placed = await place(asked, entry, newestFirst, history);
    entry.asked = entry.asked.map((other) => (other === asked ? placed : other));
  }
  const undelivered = new Set(history.turns.map(({ idleId }) => idleId));
  const kept = entry.asked.filter(({ turn }) => turn === undefined || undelivered.has(turn));
  for (const { turn, now } of entry.asked) {
    if (turn === undefined || undelivered.has(turn) || !entry.quiet?.includes(turn)) continue;
    if (now) missedNow = true;
    if (!missed.includes(turn)) missed.push(turn);
  }
  if (kept.length > 0) entry.asked = kept;
  else delete entry.asked;
  return { forgotten: kept.length < before, missed, missedNow };
};

export const firstAnswer = (entry: DispatchEntry, turns: FollowedTurn[]) =>
  turns.findIndex(({ idleId }) => entry.asked?.some(({ turn }) => turn === idleId));

export const owesAnswerNow = (entry: DispatchEntry, turns: FollowedTurn[]) => entry.held?.asked === true || firstAnswer(entry, turns) !== -1;

export const wantsAnswerNow = (entry: DispatchEntry, turns: FollowedTurn[]) => entry.held?.askedNow === true
  || turns.some(({ idleId }) => entry.asked?.some(({ turn, now }) => now === true && turn === idleId));

export const heldCause = (entry: DispatchEntry, turns: FollowedTurn[], { watch, works }: { watch?: true | undefined; works?: boolean | undefined }): ReportCause | undefined => {
  if (wantsAnswerNow(entry, turns)) return 'answer';
  if (watch) return 'stopped';
  if (!works) return undefined;
  return owesAnswerNow(entry, turns) ? 'reply' : 'works';
};
