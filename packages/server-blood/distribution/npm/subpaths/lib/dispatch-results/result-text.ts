import { binding } from '../../native.js';
import type * as Result from '../../../contracts/lib/dispatch-results/result-text.js';

export const WAIT_LIMIT_MS = 1800000;
export const UNENDED_WAIT_MS = 300000;
export const NOTHING_LEFT_NOTICE = 'Its background work ended without waking it, and nothing it runs is left to wake it.';
export const NEXT_TURN_NOTICE = 'Held for 30 minutes; it is working on its next turn.';
export const ARCHIVED_NOTICE = 'This session was archived and sends nothing more.';
export const DELETED_OUTCOME: typeof Result.DELETED_OUTCOME = { state: 'cancelled', text: '', errorMessage: '' };
const held: typeof Result.DELETED_OUTCOME = { state: 'completed', text: '', errorMessage: '' };
export const lastReplyExcerpt = binding<typeof Result.lastReplyExcerpt>('dispatch.excerpt');
export const stillRunningNotice = binding<typeof Result.stillRunningNotice>('dispatch.running');
export const joinBodies = binding<typeof Result.joinBodies>('dispatch.join');
export const capAnswerText = binding<typeof Result.capAnswerText>('dispatch.cap');
export const outcomeBody = binding<typeof Result.outcomeBody>('dispatch.outcome');
const combine = binding<(...args: [...Parameters<typeof Result.combinedOutcome>, typeof DELETED_OUTCOME, typeof held]) =>
  ReturnType<typeof Result.combinedOutcome>>('dispatch.combined');
export const combinedOutcome: typeof Result.combinedOutcome = (turns, entry, notice) =>
  combine(turns, entry, notice, DELETED_OUTCOME, held);
