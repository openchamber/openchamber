import type { SessionClient } from './opencode-client-contract.js';
export declare function dispatchExistingPrompt<Input extends {
    client: SessionClient;
    sessionID: string;
}, Result>(send: (input: Input) => Promise<Result>, beforePrompt: ((sessionId: string) => void) | undefined, input: Input): Promise<{
    dispatch: Awaited<Result>;
    baselineAssistantMessageId: string | null;
    baselineIdleRecordId: string | null | undefined;
}>;
