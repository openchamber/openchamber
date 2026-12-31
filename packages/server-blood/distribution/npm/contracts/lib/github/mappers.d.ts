import type { RestEndpointMethodTypes } from '@octokit/rest';
import type { NetworkRepository } from './repo/fork-detection.js';
import type { ChecksSummary } from './checks-summary.js';
import type { GitHubEnvelope } from './contracts.js';
type Rest = RestEndpointMethodTypes;
type Pull = Rest['pulls']['get']['response']['data'];
type Issue = Rest['issues']['get']['response']['data'];
type Comment = Rest['issues']['getComment']['response']['data'];
type ReviewComment = Rest['pulls']['getReviewComment']['response']['data'];
type PullFile = Rest['pulls']['listFiles']['response']['data'][number];
type Run = Rest['checks']['listForRef']['response']['data']['check_runs'][number];
type Status = Rest['repos']['getCombinedStatusForRef']['response']['data']['statuses'][number];
type Job = Rest['actions']['listJobsForWorkflowRun']['response']['data']['jobs'][number];
type Annotation = Rest['checks']['listAnnotations']['response']['data'][number];
interface Identity {
    provider: string;
    instance: string;
}
interface UserInput {
    id?: number | string;
    login: string;
    avatarUrl?: unknown;
    avatar_url?: unknown;
    name?: unknown;
    email?: unknown;
}
export interface User extends Identity {
    id: string;
    username: string;
    avatarUrl?: string;
    name?: string;
    email?: string;
}
interface ProjectInput {
    owner: string;
    repo: string;
    url?: unknown;
    cloneUrl?: unknown;
    sshUrl?: unknown;
    defaultBranch?: unknown;
    defaultBranchSha?: unknown;
    remoteName?: unknown;
}
export interface Project extends Identity {
    id: string;
    owner: string;
    name: string;
    url: string;
    cloneUrl?: string;
    sshUrl?: string;
    defaultBranch?: string;
    defaultBranchSha?: string | null;
    remoteName?: string | null;
}
interface Label {
    name: string;
    color?: string;
}
export interface ChangeRequest extends Identity {
    id: string;
    number: number;
    project: Project;
    title: string;
    url: string;
    state: string;
    draft: boolean;
    base: string | undefined;
    head: string | undefined;
    body: string;
    headSha?: string;
    author?: User;
    createdAt?: string;
    updatedAt?: string;
    headLabel?: string;
    headProject?: Project | null;
    mergeable?: boolean | null;
    mergeableState?: string | null;
    labels?: Label[];
}
export interface IssueDTO extends Identity {
    id: string;
    number: number;
    project: Project;
    title: string;
    url: string;
    state: string;
    body: string;
    author: User | null;
    labels: Label[];
    assignees?: User[];
    createdAt?: string;
    updatedAt?: string;
}
export interface CommentDTO extends Identity {
    id: string;
    url: string;
    body: string;
    author: User | null;
    createdAt?: string;
    updatedAt?: string;
}
interface FileDTO {
    path: string;
    status: string;
    additions: number;
    deletions: number;
    changes: number;
    patch?: string;
}
interface WorkflowJob {
    runId: string;
    jobId?: string;
    url: string | undefined;
    name?: string;
    workflowName?: string | undefined;
    conclusion?: string | null;
    steps?: {
        name: string;
        status: string | undefined;
        conclusion: string | null;
        number: number | undefined;
        startedAt: string | undefined;
        completedAt: string | undefined;
    }[] | undefined;
}
interface CheckRunDTO extends Identity {
    id: string;
    name: string;
    status: string;
    startedAt?: string;
    completedAt?: string;
    conclusion?: string | null;
    detailsUrl?: string;
    application?: {
        name: string | undefined;
        slug: string | undefined;
    };
    output?: {
        title: string | undefined;
        summary: string | undefined;
        text: string | undefined;
    };
    job?: WorkflowJob;
    annotations?: ReturnType<typeof mapAnnotations>;
}
export interface CI {
    summary: Pick<ChecksSummary, 'state' | 'total' | 'success' | 'failure' | 'pending'> & Partial<Pick<ChecksSummary, 'inProgress' | 'queued' | 'startedAt'>>;
    runs?: CheckRunDTO[];
}
interface AccountInput {
    id: string;
    credentialId?: string;
    credentialRevision?: number;
    providerUserId?: string;
    providerUserStatus?: string;
    user?: UserInput;
    scope?: string;
    current?: boolean;
    source?: string;
    status?: string;
    usable?: boolean;
}
export interface PullInput {
    number?: unknown;
    title?: unknown;
    html_url?: unknown;
    state?: unknown;
    user?: unknown;
    base?: {
        ref?: unknown;
    } | null;
    head?: {
        ref?: unknown;
        repo?: {
            owner?: {
                login?: unknown;
            } | null;
            name?: unknown;
            html_url?: unknown;
            clone_url?: unknown;
            ssh_url?: unknown;
        } | null;
    } | null;
}
interface IssueInput {
    number?: unknown;
    title?: unknown;
    html_url?: unknown;
    state?: unknown;
    user?: unknown;
    labels?: unknown;
    assignees?: unknown;
}
interface CommentInput {
    id?: unknown;
    html_url?: unknown;
    body?: unknown;
    user?: unknown;
}
interface FileInput {
    filename?: unknown;
    status?: unknown;
    additions?: unknown;
    deletions?: unknown;
    changes?: unknown;
    patch?: unknown;
}
interface RunInput {
    id?: unknown;
    name?: unknown;
    status?: unknown;
}
interface StatusInput {
    state?: unknown;
}
interface JobInput {
    id?: unknown;
    name?: unknown;
}
export declare const isPlainObject: <T>(value: T) => value is NonNullable<T> & object;
export declare const isProviderString: (value: unknown) => value is string;
export declare function invalidProviderPayload(message: string): Error & {
    code: string;
};
export declare function requireProviderArray<T>(value: T[], message: string): T[];
export declare function requireProviderArray(value: GitHubEnvelope['data'], message: string): unknown[];
type RepositoryName = Pick<NetworkRepository, 'owner' | 'repo'>;
export declare const sameRepositoryName: (left: RepositoryName, right: RepositoryName) => boolean;
export declare const isNetworkRepository: (entry: RepositoryName & Pick<NetworkRepository, 'renamedFrom'>, repository: RepositoryName) => boolean;
export declare function requireGitHubRepoNetwork(value: NetworkRepository[] | null, primaryRepo?: {
    owner: string;
    repo: string;
}): NetworkRepository[] | null;
export declare function requireGitHubIssue<Value extends IssueInput>(value: Value, message: string): Value;
export declare function requireGitHubComment<Value extends CommentInput>(value: Value, message: string): Value;
export declare function matchesGitHubRepositoryUrl(value: GitHubEnvelope['data'], owner: string, repo: string, host?: string): boolean;
export declare function requireGitHubPullRequest<Value extends PullInput>(value: Value, message: string): Value;
export declare function requireGitHubReviewComment(value: ReviewComment): RestEndpointMethodTypes;
export declare function requireGitHubPullFile<Value extends FileInput>(value: Value): Value;
export declare function requireGitHubCheckRuns<Value extends RunInput>(value: Value[]): Value[];
export declare function requireGitHubStatuses<Value extends StatusInput>(value: Value[]): Value[];
export declare function requireGitHubWorkflowJobs<Value extends JobInput>(value: Value[]): Value[];
export declare function mapUser(user: UserInput, identity: Identity): User;
export declare function mapProject(repo: ProjectInput, identity: Identity): Project;
export declare function mapChangeRequest(pr: Pull, project: Project, identity: Identity): ChangeRequest;
export declare function mapIssue(issue: Issue, project: Project, identity: Identity): IssueDTO;
export declare function mapComment(comment: Comment, identity: Identity): CommentDTO;
export declare function mapReviewComment(comment: ReviewComment, identity: Identity): {
    provider: string;
    instance: string;
    id: string;
    url: string;
    body: string;
    author: User | null;
    createdAt?: string;
    updatedAt?: string;
    path: any;
    line: any;
    position: any;
};
export declare function mapFile(file: PullFile): FileDTO;
export declare function mapCheckRun(run: Run, { job, annotations }: {
    job?: WorkflowJob;
    annotations?: ReturnType<typeof mapAnnotations>;
} | undefined, identity: Identity): CheckRunDTO;
export declare function mapCommitStatus(status: Status, identity: Identity): CheckRunDTO;
export declare function mapWorkflowJob({ runId, jobId, job, detailsUrl }: {
    runId: number;
    jobId: number | null;
    job: Job | null;
    detailsUrl: string | null;
}): WorkflowJob;
export declare function mapAnnotations(annotations: Annotation[]): {
    path: string | undefined;
    startLine: any;
    endLine: any;
    level: string | undefined;
    message: any;
    title: string | undefined;
    rawDetails: string | undefined;
}[];
export declare function mapCI(summary: CI['summary'] | null, runs?: CheckRunDTO[]): CI | null;
export declare function mapAccount(account: AccountInput, identity: Identity): {
    id: string;
    credentialId: string;
    credentialRevision: number | undefined;
    providerUserId: string | undefined;
    providerUserStatus: string;
    user: User;
    scope: string | undefined;
    current: boolean;
    source: string;
    status: string;
    usable: boolean;
};
export {};
