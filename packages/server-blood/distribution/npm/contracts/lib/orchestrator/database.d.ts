import { type SqliteConnection } from '../message-search/sqlite.js';
declare const sources: {
    watch: {
        path: string;
        prefix: string;
        tables: string[];
    };
    lead: {
        path: string;
        prefix: string;
        tables: string[];
    };
    pools: {
        path: string;
        prefix: string;
        tables: string[];
    };
};
export declare const hasOrchestrator: (directory: string, scope: keyof typeof sources) => boolean;
export declare function openOrchestrator(directory: string): SqliteConnection;
export {};
