import type { ReferenceRepo } from './contracts.js';
export declare const repoKey: (owner: string, repo: string) => string;
export declare function parseReferenceLookup(text: string, repos: ReferenceRepo[], kind?: string, host?: string): {
    number: number;
    repos: ReferenceRepo[];
    family: string;
} | null;
export declare function parseReferenceLink(text: string, host: string, family?: 'item' | 'discussion'): {
    owner: string;
    repo: string;
    number: number;
} | null;
