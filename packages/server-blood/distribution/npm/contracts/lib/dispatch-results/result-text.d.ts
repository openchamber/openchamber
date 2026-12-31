import type { DispatchEntry, DispatchOutcome } from './runtime.js';
import type { FollowedTurn } from './turns.js';
export declare const lastReplyExcerpt: (text: string) => string;
export declare const WAIT_LIMIT_MS: number;
export declare const UNENDED_WAIT_MS: number;
export declare const NOTHING_LEFT_NOTICE = "Its background work ended without waking it, and nothing it runs is left to wake it.";
export declare const NEXT_TURN_NOTICE = "Held for 30 minutes; it is working on its next turn.";
export declare const ARCHIVED_NOTICE = "This session was archived and sends nothing more.";
export declare const stillRunningNotice: (running: readonly string[]) => string;
export declare const joinBodies: (bodies: readonly string[], sessionId: string) => string;
export declare const capAnswerText: (text: string, sessionId: string) => string;
export declare const outcomeBody: ({ state, text, errorMessage }: DispatchOutcome, sessionId: string) => string;
export declare const DELETED_OUTCOME: DispatchOutcome;
export declare const combinedOutcome: (turns: readonly FollowedTurn[], entry: Pick<DispatchEntry, 'held' | 'sessionId'>, notice: string) => {
    outcome: DispatchOutcome;
    body: string;
};
