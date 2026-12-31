import type { SessionActivityProbe } from '../opencode/session-activity.js';
import type { DispatchEntry } from './runtime.js';
interface StoreOptions {
    filePath: string;
    entries: Map<string, DispatchEntry>;
    readFile: () => Promise<DispatchEntry[]>;
    version: number;
    maxEntries: number;
    readRunning: SessionActivityProbe['fetchActiveSessionStatuses'];
    busyHere: (sessionId: string) => boolean;
}
export declare const hasSettled: (entry: DispatchEntry) => boolean;
type SentMessage = Pick<DispatchEntry, 'sessionId' | 'parentSessionId' | 'remoteOwner' | 'dispatchedAt' | 'asked' | 'provider'>;
export declare function createDispatchResultStore({ filePath, entries, readFile, version, maxEntries, readRunning, busyHere }: StoreOptions): {
    load: () => Promise<void>;
    register: (entry: DispatchEntry) => Promise<{
        id: string;
    }>;
    noteSent: (sent: SentMessage) => Promise<boolean>;
    persist: (ids: string[]) => Promise<void>;
    flush: () => Promise<void>;
};
export {};
