import type { Execution, WorkflowAnswerValue, WorkflowQuestionChange } from '../contracts.js';
import type { WorkflowAskCall } from '../sandbox.js';
import type { WorkflowQuestion, WorkflowRun } from '../store.js';
export declare const askKey: ({ question, choices, occurrence }: WorkflowAskCall) => string;
export declare const questionPageId: (run: Pick<WorkflowRun, 'id' | 'origin'>, key: string) => string;
export declare const isWorkflowQuestionPageId: (id: string) => boolean;
export declare const readQuestionAnswer: (question: WorkflowQuestion, input: {
    choice?: unknown;
    note?: unknown;
}) => WorkflowAnswerValue;
interface QuestionsOptions {
    persist: (run: WorkflowRun, options?: {
        immediate?: boolean;
    }) => Promise<void>;
    announce: (run: WorkflowRun) => void;
    log: (run: WorkflowRun, message: string) => void;
    now: () => number;
    onQuestionChange: (change: WorkflowQuestionChange) => void;
}
export declare const createWorkflowQuestions: ({ persist, announce, log, now, onQuestionChange }: QuestionsOptions) => {
    ask: (run: WorkflowRun, execution: Execution, call: WorkflowAskCall, onWait: () => void) => Promise<WorkflowAnswerValue>;
    answer: (run: WorkflowRun, key: string, input: {
        choice?: unknown;
        note?: unknown;
    }, wake: boolean) => Promise<WorkflowAnswerValue>;
    showOpen: (run: WorkflowRun) => void;
    hideOpen: (run: WorkflowRun) => void;
};
export {};
