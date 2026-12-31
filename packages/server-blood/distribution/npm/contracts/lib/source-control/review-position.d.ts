import type { SourceControlJson, SourceControlJsonObject } from '@openchamber/sdk';
export interface ReviewDraftContext {
    target: {
        number?: number;
        headSha?: string;
    };
}
interface ReviewDraftDependencies<Body extends string | undefined = string | undefined> {
    commentText(value: SourceControlJson | undefined, required: true): Body;
    fail(message: string): never;
    fileComments?: boolean;
}
export declare function reviewCommentPosition(body: SourceControlJsonObject, fail: ReviewDraftDependencies['fail']): {
    path: any;
    side?: undefined;
    startLine?: undefined;
    line?: undefined;
} | {
    path: any;
    side: any;
    line: any;
    startLine?: undefined;
} | {
    path: any;
    side: any;
    startLine: any;
    line: any;
};
export declare function reviewDraftEntries<Body extends string | undefined>({ commentText, fail, fileComments }: ReviewDraftDependencies<Body>): {
    '/pr/review/comment': {
        kind: string;
        normalize: (input: SourceControlJsonObject, context: ReviewDraftContext) => {
            position: {
                path: any;
                side?: undefined;
                startLine?: undefined;
                line?: undefined;
            } | {
                path: any;
                side: any;
                line: any;
                startLine?: undefined;
            } | {
                path: any;
                side: any;
                startLine: any;
                line: any;
            };
            body: Body;
            digest: {
                path: any;
                side?: undefined;
                startLine?: undefined;
                line?: undefined;
                body: Body;
            } | {
                path: any;
                side: any;
                line: any;
                startLine?: undefined;
                body: Body;
            } | {
                path: any;
                side: any;
                startLine: any;
                line: any;
                body: Body;
            };
        };
    };
    '/pr/review/comment/update': {
        kind: string;
        normalize: (input: SourceControlJsonObject, context: ReviewDraftContext) => {
            commentId: string;
            body: Body;
            digest: {
                commentId: string;
                body: Body;
            };
        };
    };
    '/pr/review/comment/delete': {
        kind: string;
        normalize: (input: SourceControlJsonObject, context: ReviewDraftContext) => {
            commentId: string;
            digest: {
                commentId: string;
            };
        };
    };
    '/pr/review/discard': {
        kind: string;
        normalize: (_input: SourceControlJsonObject, context: ReviewDraftContext) => {
            digest: {};
        };
    };
};
export declare function pairedDiffLine(patch: string | null | undefined, side: 'old' | 'new', line: number): {
    oldLine: null;
    newLine: number;
} | {
    oldLine: number;
    newLine: null;
} | {
    oldLine: number;
    newLine: number;
} | null;
export {};
