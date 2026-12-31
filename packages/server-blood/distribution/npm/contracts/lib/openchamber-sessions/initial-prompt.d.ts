import type { CommandPosition } from './command-position.js';
export interface InitialPromptResult {
    assignmentId?: string;
    commandPosition?: CommandPosition;
    promptDispatched: boolean;
    dispatchedAsCommand: boolean;
    promptError?: string;
}
export declare const promptReceipt: ({ assignmentId, promptDispatched, dispatchedAsCommand }: InitialPromptResult) => InitialPromptResult;
export declare const dispatchInitialPrompt: <Selection>(selection: Selection, prepare: (() => Promise<void>) | undefined, send: (() => Promise<Selection & InitialPromptResult>) | undefined) => Promise<Selection & InitialPromptResult>;
