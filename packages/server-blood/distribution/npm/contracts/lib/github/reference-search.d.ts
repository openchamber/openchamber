import { z } from 'zod';
import type { SourceControlJson } from '@openchamber/sdk';
import type { PullRequestQuery, GitHubEnvelope, ReferenceRepo, Reference, DetailLineComment, DetailEntry, SearchInput, AcrossGroup, AcrossSearchInput } from './contracts.js';
export declare const acrossContextSchema: z.ZodObject<{
    directory: z.ZodString;
    repositoryId: z.ZodString;
    provider: z.ZodLiteral<"github">;
    instance: z.ZodString;
    accountId: z.ZodString;
    bindingRevision: z.ZodNumber;
    primaryRemote: z.ZodString;
}, z.core.$strict>;
export declare const acrossRequestSchema: z.ZodObject<{
    contexts: z.ZodArray<z.ZodObject<{
        directory: z.ZodString;
        repositoryId: z.ZodString;
        provider: z.ZodLiteral<"github">;
        instance: z.ZodString;
        accountId: z.ZodString;
        bindingRevision: z.ZodNumber;
        primaryRemote: z.ZodString;
    }, z.core.$strict>>;
    kind: z.ZodEnum<{
        discussion: "discussion";
        issue: "issue";
        pull: "pull";
    }>;
    state: z.ZodOptional<z.ZodEnum<{
        all: "all";
        closed: "closed";
        merged: "merged";
        open: "open";
        unanswered: "unanswered";
    }>>;
    people: z.ZodOptional<z.ZodEnum<{
        any: "any";
        assigned: "assigned";
        created: "created";
        reviewRequested: "reviewRequested";
    }>>;
    labels: z.ZodOptional<z.ZodArray<z.ZodString>>;
    query: z.ZodOptional<z.ZodString>;
    cursor: z.ZodOptional<z.ZodNullable<z.ZodString>>;
}, z.core.$strict>;
export declare function readReferencesAcrossRequest(body: SourceControlJson): {
    kind: "discussion" | "issue" | "pull";
    state?: "all" | "closed" | "merged" | "open" | "unanswered" | undefined;
    people?: "any" | "assigned" | "created" | "reviewRequested" | undefined;
    query?: string | undefined;
    cursor?: string | null | undefined;
    labels: string[];
    contexts: {
        directory: string;
        repositoryId: string;
        provider: "github";
        instance: string;
        accountId: string;
        bindingRevision: number;
        primaryRemote: string;
    }[];
    directories: string[];
} | null;
export declare function mapReferencesAcross<Entry extends object, Result>(entries: Entry[], operation: (entry: Entry, index: number) => Promise<Result>): Promise<Result[]>;
export declare const detailCommentSchema: z.ZodObject<{
    databaseId: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    author: z.ZodNullable<z.ZodObject<{
        login: z.ZodString;
        avatarUrl: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    }, z.core.$strip>>;
    body: z.ZodString;
    createdAt: z.ZodNullable<z.ZodString>;
    url: z.ZodString;
    viewerCanUpdate: z.ZodOptional<z.ZodBoolean>;
    viewerCanDelete: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strip>;
export declare const reviewCommentExcerpt: (comment: Pick<DetailLineComment, 'line' | 'originalLine' | 'startLine' | 'originalStartLine' | 'diffHunk'>) => {
    startLine: number;
    lines: string[];
} | undefined;
export declare function toReference(value: GitHubEnvelope['data'], repos: ReferenceRepo[]): {
    body: string;
    bodyTruncated: boolean;
    number: number;
    title: string;
    url: string;
    createdAt: string | null;
    updatedAt: string | null;
    author: {
        login: string;
        avatarUrl: string | undefined;
    } | null;
    labels: {
        name: string;
        color: string | undefined;
    }[];
    commentCount: number;
    sourceRepo: {
        owner: string;
        repo: string;
        source: "origin" | "upstream";
    };
    kind: string;
    state: string;
} | {
    body: string;
    bodyTruncated: boolean;
    number: number;
    title: string;
    url: string;
    createdAt: string | null;
    updatedAt: string | null;
    author: {
        login: string;
        avatarUrl: string | undefined;
    } | null;
    labels: {
        name: string;
        color: string | undefined;
    }[];
    commentCount: number;
    sourceRepo: {
        owner: string;
        repo: string;
        source: "origin" | "upstream";
    };
    kind: string;
    state: string;
    answered: boolean | null;
    upvotes: number;
    locked: boolean;
    category: {
        name: string;
        emoji: string | null;
        answerable: boolean;
    };
} | {
    body: string;
    bodyTruncated: boolean;
    number: number;
    title: string;
    url: string;
    createdAt: string | null;
    updatedAt: string | null;
    author: {
        login: string;
        avatarUrl: string | undefined;
    } | null;
    labels: {
        name: string;
        color: string | undefined;
    }[];
    commentCount: number;
    sourceRepo: {
        owner: string;
        repo: string;
        source: "origin" | "upstream";
    };
    kind: string;
    state: string;
    draft: boolean;
    head: string;
    base: string;
    headSha: string;
    headRepo: {
        owner: string;
        repo: string;
        url: string;
        cloneUrl: string;
        sshUrl: string | undefined;
    } | null;
} | null;
export declare function fetchReferenceDetail({ octokit, owner, repo, number, includeReferences }: PullRequestQuery & {
    includeReferences?: boolean;
}): Promise<any>;
export declare function fetchDiscussionDetail({ octokit, owner, repo, number }: PullRequestQuery): Promise<{
    number: number;
    comments: DetailEntry[];
    commentTotal: number;
    pull: null;
    discussion: {
        canComment: boolean;
        canClose: boolean;
        canReopen: boolean;
    };
    body?: string;
    viewerCanUpdate?: boolean;
} | null>;
export declare function readPullStatusRefs(value: string | null | undefined): {
    owner: string;
    repo: string;
    number: number;
    host?: string | undefined;
}[] | null;
export declare const stateSchema: z.ZodCatch<z.ZodEnum<{
    all: "all";
    closed: "closed";
    merged: "merged";
    open: "open";
    unanswered: "unanswered";
}>>;
export declare const peopleSchema: z.ZodCatch<z.ZodEnum<{
    any: "any";
    assigned: "assigned";
    created: "created";
    reviewRequested: "reviewRequested";
}>>;
export declare function readReferenceState(value: string | undefined): "all" | "closed" | "merged" | "open" | "unanswered";
export declare function readReferencePeople(value: string | undefined): "any" | "assigned" | "created" | "reviewRequested";
export declare function labelSearchQualifiers(labels?: string[], text?: string): string[];
export declare function buildReferenceSearchQuery({ repos, kind, state, people, text, labels }: Omit<SearchInput, 'octokit' | 'cursor'>): string;
export declare function searchGitHubReferences({ octokit, repos, kind, state, people, text, labels, cursor }: SearchInput, host?: string): Promise<{
    items: Reference[];
    cursor: string | null;
    hasMore: boolean;
    total: number;
}>;
export declare function searchGitHubReferencesAcross<Group extends AcrossGroup>({ groups, kind, state, people, text, labels, cursor, onGroupError }: AcrossSearchInput<Group>): Promise<{
    items: (Reference & {
        directory: string;
    })[];
    total: number;
    hasMore: boolean;
    cursor: string | null;
}>;
