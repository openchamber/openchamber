import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/session-work/questions.js';

type Answers = API.TurnEndAnswers | null | undefined;
const decide = binding<{
  (answers: Answers, mode: 'review' | 'waiting' | 'wrap'): boolean;
  (answers: Answers, mode: 'assist'): ReturnType<typeof API.decideAssist>;
}>('core.workDecision');
export const buildTurnEndRequest = binding<typeof API.buildTurnEndRequest>('core.workAsk');
export const decideWrapUp: typeof API.decideWrapUp = answers => decide(answers, 'wrap');
export const decideWaitingOnYou: typeof API.decideWaitingOnYou = answers => decide(answers, 'waiting');
export const decideReviewReady: typeof API.decideReviewReady = answers => decide(answers, 'review');
export const decideAssist: typeof API.decideAssist = answers => decide(answers, 'assist');
