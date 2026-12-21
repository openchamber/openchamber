import { isPendingInboxMessage } from '@/sync/optimistic';
import type { TurnRecord } from './types';

type WaitingTurn = Pick<TurnRecord, 'userMessage' | 'assistantMessages'>;

const isWaitingTurn = (turn: WaitingTurn): boolean => (
    turn.assistantMessages.length === 0 && isPendingInboxMessage(turn.userMessage.info)
);

const hasStepInFlight = (turn: WaitingTurn): boolean => {
    const step = turn.assistantMessages.at(-1)?.info;
    return step?.role === 'assistant' && (!((step.time.completed ?? 0) > 0) || step.finish === 'tool-calls');
};

export const liveTurnIndex = (turns: readonly WaitingTurn[]): number => {
    const last = turns.length - 1;
    let index = last;
    while (index > 0 && isWaitingTurn(turns[index])) index -= 1;
    return index < last && hasStepInFlight(turns[index]) ? index : last;
};
