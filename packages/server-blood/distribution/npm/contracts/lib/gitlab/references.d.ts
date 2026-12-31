import type { JsonValue } from '../shared/json-values.js';
import type { createGitLabClient } from './client.js';
export interface GitLabReferenceLink {
    kind: 'issue' | 'pull';
    number: number;
    url: string;
    repo: string;
    createdAt: string | null;
    author: {
        login: string;
        avatarUrl?: string;
    } | null;
}
type Client = ReturnType<typeof createGitLabClient>;
type Entry = JsonValue | undefined;
type ReferenceCarrier = {
    references?: GitLabReferenceLink[];
};
export declare const projectPath: (owner: string, name: string) => string;
export declare function systemReferences(notes: Entry, webUrl: string, ownPath: string): GitLabReferenceLink[];
export declare function readIssueReferences(client: Client, project: {
    id: string | number;
    owner: string;
    name: string;
}, number: number, webUrl: string): Promise<GitLabReferenceLink[]>;
export declare const withReferences: <T>(base: T, references: readonly GitLabReferenceLink[]) => T & Partial<ReferenceCarrier>;
export declare const withIssueReferences: <T>(client: Client, project: {
    id: string | number;
    owner: string;
    name: string;
}, issue: T, number: number, webUrl: string) => Promise<T & Partial<ReferenceCarrier>>;
export {};
