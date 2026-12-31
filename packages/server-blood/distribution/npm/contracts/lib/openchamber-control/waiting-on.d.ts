import type { PendingRequests, WaitingRequest } from './contracts.js';
interface WaitingOnDependencies {
    readPendingRequests: () => {
        [sessionID: string]: PendingRequests;
    };
    isRunning: (sessionID: string) => Promise<boolean>;
}
interface DispatchedPrompt {
    promptDispatched: boolean;
    dispatchedAsCommand?: boolean;
}
type RunningBefore = boolean | 'unknown';
export declare const createWaitingOn: ({ readPendingRequests, isRunning }: WaitingOnDependencies) => {
    waitingOn: (sessionID: string) => WaitingRequest[];
    runningBeforePrompt: (sessionID: string) => Promise<RunningBefore>;
    withPromptHold: <Result extends DispatchedPrompt>(sessionID: string, runningBefore: RunningBefore, result: Result, promptedByAgent: boolean) => Result;
};
export {};
