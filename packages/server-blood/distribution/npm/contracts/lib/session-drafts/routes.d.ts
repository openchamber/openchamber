import { z } from 'zod';
import type { Application } from '../shared/http-contracts.js';
type FolderTargetResolver = (directory: string, projectDirectory: string, target: string) => string;
export interface SessionDraftDependencies {
    fsPromises: Pick<typeof import('node:fs/promises'), 'readFile' | 'mkdir' | 'mkdtemp' | 'writeFile' | 'rename' | 'link' | 'unlink' | 'readdir' | 'rmdir' | 'stat'>;
    path: Pick<typeof import('node:path'), 'join' | 'resolve' | 'dirname'>;
    openchamberDataDir: string;
    onChanged?: (updatedAt: number) => void;
    onOpen?: (draftId: string) => Promise<void> | undefined;
    readTargetResolver?: () => Promise<FolderTargetResolver>;
    now?: () => number;
}
export declare const draftStorageIdSchema: z.ZodString;
export declare const draftDataAttachmentSchema: z.ZodObject<{
    kind: z.ZodLiteral<"data">;
    id: z.ZodString;
    filename: z.ZodString;
    mimeType: z.ZodString;
    size: z.ZodNumber;
}, z.core.$strip>;
export declare const draftAttachmentNoteSchema: z.ZodObject<{
    id: z.ZodString;
    reason: z.ZodEnum<{
        "machine-bound": "machine-bound";
        "too-large": "too-large";
    }>;
    size: z.ZodNumber;
    filename: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export declare const storedDraftSchema: z.ZodObject<{
    id: z.ZodString;
    directory: z.ZodString;
    projectId: z.ZodNullable<z.ZodString>;
    targetFolderId: z.ZodOptional<z.ZodString>;
    lead: z.ZodOptional<z.ZodLiteral<true>>;
    text: z.ZodString;
    mentions: z.ZodArray<z.ZodString>;
    attachments: z.ZodArray<z.ZodDiscriminatedUnion<[z.ZodObject<{
        kind: z.ZodLiteral<"data">;
        id: z.ZodString;
        filename: z.ZodString;
        mimeType: z.ZodString;
        size: z.ZodNumber;
        pending: z.ZodOptional<z.ZodLiteral<true>>;
        stamp: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>, z.ZodObject<{
        kind: z.ZodLiteral<"path">;
        id: z.ZodString;
        filename: z.ZodString;
        mimeType: z.ZodString;
        size: z.ZodNumber;
        path: z.ZodString;
    }, z.core.$strip>], "kind">>;
    detachedAttachments: z.ZodOptional<z.ZodArray<z.ZodObject<{
        kind: z.ZodLiteral<"data">;
        id: z.ZodString;
        filename: z.ZodString;
        mimeType: z.ZodString;
        size: z.ZodNumber;
        stamp: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>>;
    attachmentNotes: z.ZodOptional<z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        reason: z.ZodEnum<{
            "machine-bound": "machine-bound";
            "too-large": "too-large";
        }>;
        size: z.ZodNumber;
        filename: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>>;
    suppressedAttachmentNotes: z.ZodOptional<z.ZodArray<z.ZodString>>;
    createdAt: z.ZodNumber;
    updatedAt: z.ZodNumber;
}, z.core.$strip>;
declare const storeSchema: z.ZodObject<{
    version: z.ZodLiteral<1>;
    drafts: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        directory: z.ZodString;
        projectId: z.ZodNullable<z.ZodString>;
        targetFolderId: z.ZodOptional<z.ZodString>;
        lead: z.ZodOptional<z.ZodLiteral<true>>;
        text: z.ZodString;
        mentions: z.ZodArray<z.ZodString>;
        attachments: z.ZodArray<z.ZodDiscriminatedUnion<[z.ZodObject<{
            kind: z.ZodLiteral<"data">;
            id: z.ZodString;
            filename: z.ZodString;
            mimeType: z.ZodString;
            size: z.ZodNumber;
            pending: z.ZodOptional<z.ZodLiteral<true>>;
            stamp: z.ZodOptional<z.ZodString>;
        }, z.core.$strip>, z.ZodObject<{
            kind: z.ZodLiteral<"path">;
            id: z.ZodString;
            filename: z.ZodString;
            mimeType: z.ZodString;
            size: z.ZodNumber;
            path: z.ZodString;
        }, z.core.$strip>], "kind">>;
        detachedAttachments: z.ZodOptional<z.ZodArray<z.ZodObject<{
            kind: z.ZodLiteral<"data">;
            id: z.ZodString;
            filename: z.ZodString;
            mimeType: z.ZodString;
            size: z.ZodNumber;
            stamp: z.ZodOptional<z.ZodString>;
        }, z.core.$strip>>>;
        attachmentNotes: z.ZodOptional<z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            reason: z.ZodEnum<{
                "machine-bound": "machine-bound";
                "too-large": "too-large";
            }>;
            size: z.ZodNumber;
            filename: z.ZodOptional<z.ZodString>;
        }, z.core.$strip>>>;
        suppressedAttachmentNotes: z.ZodOptional<z.ZodArray<z.ZodString>>;
        createdAt: z.ZodNumber;
        updatedAt: z.ZodNumber;
    }, z.core.$strip>>;
}, z.core.$strip>;
export type StoredDraft = z.infer<typeof storedDraftSchema>;
type DraftStore = z.infer<typeof storeSchema>;
export declare const findDraftAttachment: (draft: StoredDraft, attachmentId: string) => {
    kind: "path";
    id: string;
    filename: string;
    mimeType: string;
    size: number;
    path: string;
} | {
    kind: "data";
    id: string;
    filename: string;
    mimeType: string;
    size: number;
    stamp?: string | undefined;
} | undefined;
type DraftImport<T> = {
    value: T;
} & ({
    type: 'keep';
} | {
    type: 'draft';
    draft: StoredDraft | null;
} | {
    type: 'attachment';
    attachmentId: string;
    data: Uint8Array;
} | {
    type: 'remove-attachment';
    attachmentId: string;
    matches: (bytes: Uint8Array) => boolean;
    changed: T;
});
export declare const createSessionDraftsStore: (dependencies: SessionDraftDependencies) => {
    registerRoutes: (app: Application) => void;
    readStore: () => Promise<DraftStore>;
    readForSync: () => Promise<{
        version: 1;
        drafts: {
            id: string;
            directory: string;
            projectId: string | null;
            targetFolderId?: string | undefined;
            lead?: true | undefined;
            text: string;
            mentions: string[];
            attachments: ({
                kind: "path";
                id: string;
                filename: string;
                mimeType: string;
                size: number;
                path: string;
            } | {
                kind: "data";
                id: string;
                filename: string;
                mimeType: string;
                size: number;
                pending?: true | undefined;
                stamp?: string | undefined;
            })[];
            detachedAttachments?: {
                kind: "data";
                id: string;
                filename: string;
                mimeType: string;
                size: number;
                stamp?: string | undefined;
            }[] | undefined;
            attachmentNotes?: {
                id: string;
                reason: "machine-bound" | "too-large";
                size: number;
                filename?: string | undefined;
            }[] | undefined;
            suppressedAttachmentNotes?: string[] | undefined;
            createdAt: number;
            updatedAt: number;
        }[];
    }>;
    attachmentPath: (draftId: string, attachmentId: string) => string;
    attachmentStamp: (draftId: string, attachmentId: string) => Promise<string>;
    importItem: <T>(draftId: string, plan: (current: StoredDraft | null) => Promise<DraftImport<T>>) => Promise<T>;
    openDraft: (draftId: string) => Promise<void>;
    isOpen: (draftId: string) => boolean;
    subscribe(listener: (origin?: 'user') => void): () => void;
};
export declare const registerSessionDraftRoutes: (app: Application, dependencies: SessionDraftDependencies | {
    store: ReturnType<typeof createSessionDraftsStore>;
}) => void;
export {};
