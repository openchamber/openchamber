import type { createJevClient } from '../routing/jev.js';
type JevAnswers = Awaited<ReturnType<ReturnType<typeof createJevClient>['ask']>>['answers'];
export interface AuditInput {
    objective: string;
    answer: string;
}
export interface AuditScores {
    all_done: number;
    remaining: number;
    needs_user: number;
}
export declare const GOAL_REPORT_INSTRUCTIONS: string;
export declare const GOAL_MISSION_INSTRUCTIONS: string;
export declare const buildJevAuditRequest: ({ objective, answer }: AuditInput) => {
    state: {
        objective: string;
        answer: string;
    };
    questions: {
        [k: string]: {
            type: "noul";
            instructions: string[];
            criteria: {
                true: string;
                false: string;
            } | {
                true: string;
                false: string;
            } | {
                true: string;
                false: string;
            };
        };
    };
};
export declare const readJevAnswers: (answers: JevAnswers | null | undefined) => AuditScores | null;
export declare const buildSmallModelAuditPrompt: ({ objective, answer }: AuditInput) => string;
export declare const smallModelAuditRequest: (input: AuditInput) => {
    prompt: string;
    onOverflow: 'error';
};
export declare const readSmallModelAnswers: (text: string | null | undefined) => AuditScores | null;
export declare const decideProgress: (scores: AuditScores) => "blocked" | "complete" | "continue";
export {};
