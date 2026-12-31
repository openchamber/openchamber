import type { SourceControlProjectRef } from '@openchamber/sdk';
import type { JsonValue } from '../shared/json-values.js';
export interface GitLabIdentity {
    provider: string;
    instance: string;
}
export interface GitLabPayload {
    id?: unknown;
    iid?: unknown;
    username?: unknown;
    avatar_url?: unknown;
    name?: unknown;
    public_email?: unknown;
    email?: unknown;
    path_with_namespace?: unknown;
    web_url?: unknown;
    http_url_to_repo?: unknown;
    ssh_url_to_repo?: unknown;
    default_branch?: unknown;
    state?: unknown;
    title?: unknown;
    source_branch?: unknown;
    target_branch?: unknown;
    draft?: unknown;
    work_in_progress?: unknown;
    description?: unknown;
    sha?: unknown;
    diff_refs?: unknown;
    author?: unknown;
    created_at?: unknown;
    updated_at?: unknown;
    references?: unknown;
    labels?: unknown;
    detailed_merge_status?: unknown;
    merge_status?: unknown;
    issue_type?: unknown;
    assignees?: unknown;
    body?: unknown;
    system?: unknown;
    discussionThread?: unknown;
    position?: unknown;
    new_path?: unknown;
    old_path?: unknown;
    new_file?: unknown;
    deleted_file?: unknown;
    renamed_file?: unknown;
    diff?: unknown;
    author_name?: unknown;
    committed_date?: unknown;
    status?: unknown;
    started_at?: unknown;
    allow_failure?: unknown;
    finished_at?: unknown;
}
export interface GitLabMappedUser extends GitLabIdentity {
    id: string;
    username: string;
    avatarUrl?: string;
    name?: string;
    email?: unknown;
}
export interface GitLabMappedProject extends GitLabIdentity, SourceControlProjectRef {
    url: string;
    cloneUrl?: string;
    sshUrl?: string;
    defaultBranch?: string;
    remoteName?: string;
}
export interface GitLabMappedLabel {
    name: string;
    color?: string;
}
export interface GitLabMappedMergeRequest<Project = GitLabMappedProject> extends GitLabIdentity {
    id: string;
    number: number;
    project: Project;
    title: string;
    url: string;
    state: 'open' | 'closed' | 'merged';
    draft: boolean;
    base: string;
    head: string;
    body?: string;
    headSha?: string;
    author?: GitLabMappedUser;
    createdAt?: string;
    updatedAt?: string;
    headLabel?: string;
    labels?: GitLabMappedLabel[];
    mergeableState?: string;
    mergeable?: boolean;
    headProject?: GitLabMappedProject;
}
export interface GitLabMappedIssue<Project = GitLabMappedProject> extends GitLabIdentity {
    id: string;
    number: number;
    project: Project;
    title: string;
    url: string;
    state: 'open' | 'closed';
    body?: string;
    author?: GitLabMappedUser;
    assignees?: Array<GitLabMappedUser | null>;
    labels?: GitLabMappedLabel[];
    createdAt?: string;
    updatedAt?: string;
}
export interface GitLabMappedThread {
    id: string;
    resolved: boolean;
    resolvable: boolean;
    first: boolean;
    outdated?: boolean;
    canResolve?: boolean;
    canReply?: boolean;
}
export interface GitLabMappedNote extends GitLabIdentity {
    id: string;
    url: JsonValue;
    body: string;
    author?: GitLabMappedUser;
    createdAt?: string;
    updatedAt?: string;
    thread?: GitLabMappedThread;
    path?: unknown;
    line?: number;
}
export interface GitLabMappedDiff {
    path: unknown;
    status: string;
    patch?: string;
    additions?: number;
    deletions?: number;
}
export interface GitLabMappedVerdict {
    state: string;
    url: JsonValue;
    createdAt: string | null;
    author?: GitLabMappedUser;
}
export interface GitLabMappedCISummary {
    state: string;
    total: number;
    success: number;
    failure: number;
    pending: number;
    startedAt?: string;
}
export interface GitLabMappedCIRun extends GitLabIdentity {
    id: string;
    name: string;
    status: string | undefined;
    conclusion: string | null;
    detailsUrl?: string;
    startedAt?: string;
    completedAt?: string;
}
export declare function mapGitLabUser(value: GitLabPayload | null | undefined, identity: GitLabIdentity): GitLabMappedUser | null;
export declare function mapGitLabProject(value: GitLabPayload | null | undefined, identity: GitLabIdentity, remoteName?: string): GitLabMappedProject | null;
export declare function mapGitLabMergeRequest<Project extends SourceControlProjectRef>(value: GitLabPayload | null | undefined, identity: GitLabIdentity, project: Project): GitLabMappedMergeRequest<Project> | null;
export declare function mapGitLabIssue<Project extends SourceControlProjectRef>(value: GitLabPayload | null | undefined, identity: GitLabIdentity, project: Project): GitLabMappedIssue<Project> | null;
export declare function mapGitLabNote(value: GitLabPayload | null | undefined, identity: GitLabIdentity, fallbackUrl?: JsonValue): GitLabMappedNote | null;
export declare function mapGitLabVerdictNote(value: GitLabPayload | null | undefined, identity: GitLabIdentity, fallbackUrl?: JsonValue): GitLabMappedVerdict | null;
export declare function mapGitLabCommit(value: GitLabPayload | null | undefined): {
    sha: string;
    headline: string;
    authorName: string | null;
    committedAt: string | null;
    url: string | null;
} | null;
export declare function mapGitLabDiff(value: GitLabPayload | null | undefined): GitLabMappedDiff | null;
export declare function mapGitLabCI(pipeline: GitLabPayload | null | undefined, jobs: GitLabPayload[] | null | undefined, identity: GitLabIdentity): {
    summary: GitLabMappedCISummary;
    runs: GitLabMappedCIRun[];
} | null;
