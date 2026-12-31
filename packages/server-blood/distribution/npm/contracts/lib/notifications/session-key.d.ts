import type { SessionRecords } from './contracts.js';
export declare const sessionKeyFor: (key: string) => string;
export declare const clientSessionKeyFor: (clientId: string) => string;
export declare const withHashedSessionKeys: (bySession: SessionRecords) => {
    bySession: SessionRecords;
    changed: boolean;
};
