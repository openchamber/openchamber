import { z } from 'zod';
import type { JsonValue } from '@opencode/client';
import type { SessionPayload } from './routes.js';
import type { SessionMetadata } from './session-metadata-store.js';
export interface LinkedEntryIdentity {
    id: string;
    url?: string | undefined;
    kind?: string | undefined;
    number?: unknown;
}
export type LinkedIssuesPatch = {
    openchamber: {
        linked_issues: unknown[];
    };
};
declare const extensionOwnerSchema: z.ZodObject<{
    sessionId: z.ZodString;
    storageId: z.ZodString;
}, z.core.$strip>;
type ExtensionLinkOwner = z.infer<typeof extensionOwnerSchema>;
declare const extensionLinkOperationSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{
    operation: z.ZodLiteral<"link">;
    extension: z.ZodObject<{
        id: z.ZodString;
        storageId: z.ZodString;
        frameDirectory: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>;
    entry: z.ZodObject<{
        id: z.ZodString;
        title: z.ZodString;
        kind: z.ZodLiteral<"guest">;
        identifier: z.ZodString;
        url: z.ZodString;
        providerId: z.ZodOptional<z.ZodString>;
    }, z.core.$loose>;
}, z.core.$strip>, z.ZodObject<{
    operation: z.ZodLiteral<"unlink">;
    extension: z.ZodObject<{
        id: z.ZodString;
        storageId: z.ZodString;
        frameDirectory: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>;
    url: z.ZodString;
}, z.core.$strip>], "operation">;
type ExtensionLinkOperation = z.infer<typeof extensionLinkOperationSchema>;
export declare const parseExtensionLinkOperation: (payload: SessionPayload | z.input<typeof extensionLinkOperationSchema>) => z.ZodSafeParseResult<{
    operation: "link";
    extension: {
        id: string;
        storageId: string;
        frameDirectory?: string | undefined;
    };
    entry: {
        [x: string]: unknown;
        id: string;
        title: string;
        kind: "guest";
        identifier: string;
        url: string;
        providerId?: string | undefined;
    };
} | {
    operation: "unlink";
    extension: {
        id: string;
        storageId: string;
        frameDirectory?: string | undefined;
    };
    url: string;
}>;
export declare const withoutExtensionLinkOwner: ({ extensionLinkOwner: _owner, ...entry }: SessionMetadata) => {
    [x: string]: unknown;
};
export declare const parseLinkOperation: (payload: SessionPayload | JsonValue | undefined) => {
    ok: false;
    error: string;
    entries?: undefined;
    linked?: undefined;
} | {
    error?: undefined;
    ok: true;
    entries: {
        [x: string]: unknown;
        id: string;
        title: string;
        url: string;
        kind: "external" | "guest" | "issue" | "linear" | "pull" | "tracker";
    }[];
    linked: boolean;
};
export declare const preserveUnchangedLinkOwners: (current: SessionMetadata | undefined, patch: SessionMetadata) => SessionMetadata;
export declare const buildLinkedIssuesPatch: (metadata: SessionMetadata | JsonValue | undefined, entries: readonly LinkedEntryIdentity[], linked: boolean) => LinkedIssuesPatch | null;
export declare const buildExtensionLinksPatch: (metadata: SessionMetadata | undefined, request: ExtensionLinkOperation, owner: ExtensionLinkOwner) => LinkedIssuesPatch | null;
export {};
