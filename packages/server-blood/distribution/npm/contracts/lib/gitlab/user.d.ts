import type { SourceControlJson } from '@openchamber/sdk';
export interface GitLabUser {
    id: number;
    login: string;
    avatarUrl?: string;
    name?: string;
    email?: string;
}
export declare function parseGitLabUser(payload: SourceControlJson): GitLabUser;
