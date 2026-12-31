import type { JsonValue } from './contracts.js';
import type { Application } from '../shared/http-contracts.js';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
interface QuietCompactionOptions {
    client: () => Pick<SessionClient, 'session'>;
    unreadSince?: () => Promise<number | null>;
    onSettled?: (sessionId: string) => void;
    now?: () => number;
    warn?: (...args: unknown[]) => void;
}
export declare const createQuietCompaction: ({ client, unreadSince, onSettled, now, warn, }: QuietCompactionOptions) => {
    mark: (sessionId: string) => Promise<void>;
    unmark: (sessionId: string) => void;
    admit: (payload: JsonValue) => JsonValue[];
    isQuiet: (sessionId: string) => boolean;
    filterActive: <Body>(body: Body) => Body | {
        [k: string]: unknown;
    };
    registerRoutes: (app: Application) => void;
    reset: () => void;
};
export type QuietCompaction = ReturnType<typeof createQuietCompaction>;
export {};
