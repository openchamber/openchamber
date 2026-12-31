import type { SessionClient } from './opencode-client-contract.js';
export declare const readSessionTitle: (client: SessionClient, sessionID: string) => Promise<string | null>;
export declare const readPromptOrigin: (client: SessionClient, sessionID: string) => Promise<{
    sessionID: string;
    title: string;
} | {
    title?: undefined;
    sessionID: string;
}>;
