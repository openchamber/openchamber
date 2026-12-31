import { type GitLabIdentity, type GitLabMappedUser } from './mappers.js';
import type { createGitLabClient } from './client.js';
import type { JsonObject } from '../shared/json-values.js';
import type { SourceControlProjectRef } from '@openchamber/sdk';
type Client = ReturnType<typeof createGitLabClient>;
export type GitLabReviewerState = {
    user: GitLabMappedUser;
    state: 'pending' | 'approved' | 'changes_requested' | 'commented' | 'dismissed';
};
export declare const readDiffStats: (client: Client, project: SourceControlProjectRef, number: number) => Promise<Map<string, {
    additions: number;
    deletions: number;
}> | null>;
export declare const readReviewerStates: (client: Client, projectId: string, number: number, raw: JsonObject | undefined, identity: GitLabIdentity) => Promise<GitLabReviewerState[] | undefined>;
export {};
