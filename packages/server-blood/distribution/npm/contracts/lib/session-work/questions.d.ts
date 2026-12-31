import type { createJevClient } from '../routing/jev.js';
export interface TurnEndRequestInput {
    history: {
        role: string;
        text: string;
    }[];
    request: string;
    answer: string;
    ask: {
        wrapUp: boolean;
        nextStep: boolean;
        reviewReady: boolean;
        recap: boolean;
        waitingOnYou?: boolean;
    };
}
interface Question {
    type: 'noul';
    instructions: string[];
    criteria?: {
        true: string;
        false: string;
    };
}
export interface TurnEndRequest {
    state: Omit<TurnEndRequestInput, 'ask'>;
    questions: Record<string, Question>;
}
export type TurnEndAnswers = Awaited<ReturnType<ReturnType<typeof createJevClient>['ask']>>['answers'];
export declare const buildTurnEndRequest: ({ history, request, answer, ask }: TurnEndRequestInput) => TurnEndRequest | null;
export declare const decideWrapUp: (answers: TurnEndAnswers | null | undefined) => boolean;
export declare const decideWaitingOnYou: (answers: TurnEndAnswers | null | undefined) => boolean;
export declare const decideReviewReady: (answers: TurnEndAnswers | null | undefined) => boolean;
export declare const decideAssist: (answers: TurnEndAnswers | null | undefined) => {
    recap: boolean;
    suggestion: boolean;
};
export {};
