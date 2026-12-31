import type { createGiteaClient } from './client.js';
export interface GiteaReferenceLink {
    kind: 'issue' | 'pull';
    number: number;
    url: string;
    createdAt: string | null;
    title?: string;
    repo?: string;
    author?: {
        login: string;
        avatarUrl?: string;
    };
}
type GiteaClient = ReturnType<typeof createGiteaClient>;
type ReferenceCarrier = {
    references?: GiteaReferenceLink[];
};
export declare const withReferences: <T>(base: T, references: readonly GiteaReferenceLink[]) => T & Partial<ReferenceCarrier>;
export declare const readTimelineCommits: (client: GiteaClient, repo: string, number: number) => Promise<{
    items: {
        sha: string;
        headline: string;
        authorName: string | null;
        committedAt: string | null;
        url: string | null;
    }[];
    complete: boolean;
}>;
export declare function readTimelineReferences(client: GiteaClient, repo: string, number: number): Promise<GiteaReferenceLink[]>;
export declare const withIssueReferences: <T>(client: GiteaClient, repo: string, issue: T, number: number) => Promise<T & Partial<ReferenceCarrier>>;
export {};
