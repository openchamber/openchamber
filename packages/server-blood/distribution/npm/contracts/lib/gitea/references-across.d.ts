import type { SourceControlJson } from '@openchamber/sdk';
import type { JsonValue } from '../shared/json-values.js';
import type { ProviderReadContext } from '../source-control/provider-contract.js';
export type CandidateKind = 'issue' | 'pull';
export type CandidateRepo = {
    owner: string;
    name: string;
    url: string;
    source: 'origin' | 'upstream';
};
export type CandidateOptions = {
    kind: CandidateKind;
    state: string;
    people: string;
    query: string;
    page: number;
    remote: string;
};
export type CandidatePage = {
    repo: CandidateRepo;
    entries: Array<{
        raw: JsonValue;
        keep: boolean;
    }>;
    hasMore: boolean;
    order: 'created' | 'updated';
    needsDetail: boolean;
};
export interface CandidateService {
    listReferenceCandidates(directory: string, options: CandidateOptions): Promise<CandidatePage>;
    readPullDetail(repo: Pick<CandidateRepo, 'owner' | 'name'>, number: number): Promise<JsonValue>;
}
type FolderStatus = 'no-repo' | 'disconnected' | 'invalid-context' | 'error';
type Identity = {
    instance: string;
    accountId: string;
};
export type AcrossInput = NonNullable<ReturnType<typeof readReferencesAcrossRequest>>;
type AcrossContext = AcrossInput['contexts'][number];
export declare function readReferencesAcrossRequest(body: SourceControlJson, providerId: string): {
    kind: "discussion" | "issue" | "pull";
    state?: "all" | "closed" | "merged" | "open" | "unanswered" | undefined;
    people?: "any" | "assigned" | "created" | "reviewRequested" | undefined;
    labels?: string[] | undefined;
    query?: string | undefined;
    cursor?: string | null | undefined;
    contexts: {
        directory: string;
        repositoryId: string;
        provider: string;
        instance: string;
        accountId: string;
        bindingRevision: number;
        primaryRemote: string;
    }[];
    directories: string[];
} | null;
type Author = {
    login: string;
    avatarUrl?: string;
};
type Label = {
    name: string;
    color?: string;
};
type HeadRepo = {
    owner: string;
    repo: string;
    url: string;
    cloneUrl?: string;
    sshUrl?: string;
};
export declare function issueReference(raw: JsonValue, repo: CandidateRepo, directory: string): {
    body: string;
    bodyTruncated: boolean;
    number: number;
    title: string;
    url: string;
    createdAt: string | null;
    updatedAt: string | null;
    author: Author | null;
    labels: Label[];
    commentCount: number;
    sourceRepo: {
        owner: string;
        repo: string;
        source: "origin" | "upstream";
    };
    kind: 'issue';
    state: "completed" | "open";
    directory: string;
} | null;
export declare function pullReference(raw: JsonValue, repo: CandidateRepo, directory: string): {
    body: string;
    bodyTruncated: boolean;
    number: number;
    title: string;
    url: string;
    createdAt: string | null;
    updatedAt: string | null;
    author: Author | null;
    labels: Label[];
    commentCount: number;
    sourceRepo: {
        owner: string;
        repo: string;
        source: "origin" | "upstream";
    };
    kind: 'pull';
    state: string;
    draft: boolean;
    head: string;
    base: string;
    headSha: string;
    headRepo: HeadRepo | null;
    directory: string;
} | null;
export declare const readFailure: (cause: unknown) => {
    status?: number | undefined;
    response?: {
        status?: number | undefined;
    } | undefined;
    name?: string | undefined;
    sourceControlAccountUnavailable?: unknown;
    sourceControlIdentity?: {
        instance: string;
        accountId: string;
    } | undefined;
    sourceControlPersistedAccount?: boolean | undefined;
    upstreamStatus: number | null;
    code: string;
};
export declare const resetReferencePageCache: () => void;
export declare function readReferencesAcross({ input, providerId, validateReadContext, resolveService, onFolderFailure, }: {
    input: AcrossInput;
    providerId: string;
    validateReadContext: (context: AcrossContext) => Promise<ProviderReadContext | null>;
    resolveService: (trusted: ProviderReadContext) => Promise<CandidateService>;
    onFolderFailure?: (cause: unknown, identity: Identity) => Promise<void>;
}): Promise<{
    items: never[];
    cursor: null;
    hasMore: boolean;
    total: number;
    repositories: {
        directory: string;
        status: 'no-repo';
    }[];
} | {
    items: ({
        body: string;
        bodyTruncated: boolean;
        number: number;
        title: string;
        url: string;
        createdAt: string | null;
        updatedAt: string | null;
        author: Author | null;
        labels: Label[];
        commentCount: number;
        sourceRepo: {
            owner: string;
            repo: string;
            source: "origin" | "upstream";
        };
        kind: 'issue';
        state: "completed" | "open";
        directory: string;
    } | {
        body: string;
        bodyTruncated: boolean;
        number: number;
        title: string;
        url: string;
        createdAt: string | null;
        updatedAt: string | null;
        author: Author | null;
        labels: Label[];
        commentCount: number;
        sourceRepo: {
            owner: string;
            repo: string;
            source: "origin" | "upstream";
        };
        kind: 'pull';
        state: string;
        draft: boolean;
        head: string;
        base: string;
        headSha: string;
        headRepo: HeadRepo | null;
        directory: string;
    })[];
    cursor: string | null;
    hasMore: boolean;
    total: number;
    repositories: ({
        directory: string;
        status: FolderStatus;
        repo?: undefined;
    } | {
        directory: string;
        status: 'included';
        repo: {
            owner: string;
            repo: string;
            url: string;
        };
    })[];
}>;
export {};
