export declare const ISSUE_KINDS: ReadonlySet<string>;
export declare const DISCUSSION_KINDS: ReadonlySet<string>;
export declare const CONVERSATION_COMMENT_KINDS: ReadonlySet<string>;
export declare const ownKind: (operation: string) => boolean;
export declare const recordKind: (operation: string) => string;
export declare const operationOf: (kind: string) => string;
export declare const DISCUSSION_CLOSE_REASONS: Readonly<Record<string, string>>;
export declare const REVIEW_DRAFT_OPERATIONS: ReadonlySet<string>;
export declare const REVIEW_EVENTS: Readonly<{
    approve: {
        event: string;
        state: string;
    };
    'request-changes': {
        event: string;
        state: string;
    };
    comment: {
        event: string;
        state: string;
    };
}>;
