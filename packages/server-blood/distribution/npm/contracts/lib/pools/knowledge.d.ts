import { z } from 'zod';
import type { SqliteConnection as LocalSqlite } from '../message-search/sqlite.js';
import { knowledgeInput, publication } from './contracts.js';
type Publication = z.infer<typeof publication>;
export declare function publish(db: LocalSqlite, poolId: string, entries: Publication[]): void;
export declare function importInlineKnowledge(db: LocalSqlite): void;
export declare function page(db: LocalSqlite, poolId: string, input: z.infer<typeof knowledgeInput>): {
    facts: {
        source: string;
        text: string;
        sessionId?: string | undefined;
        attempt?: number | undefined;
        id: number;
    }[];
    after: number;
    hasMore: boolean;
};
export declare function latest(db: LocalSqlite, poolId: string): {
    facts: {
        source: string;
        text: string;
        sessionId?: string | undefined;
        attempt?: number | undefined;
        id: number;
    }[];
    newest: number;
    omitted: number;
};
export {};
export declare function publishTeam(db: LocalSqlite, pool: import('./contracts.js').Pool, task: import('./contracts.js').Item | undefined, key: string, text: string): void;
export declare function teamFacts(db: LocalSqlite, owner: string): string[];
