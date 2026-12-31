import { z } from 'zod';
import type { FolderChange, FolderChangesResult, SessionFolder, StoredFolderSnapshot } from './contracts.js';
export declare const folderSchema: z.ZodObject<{
    id: z.ZodString;
    name: z.ZodString;
    sessionIds: z.ZodArray<z.ZodString>;
    createdAt: z.ZodNumber;
    parentId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    sessionSources: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
    mergedFolderIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
}, z.core.$strip>;
export declare const machineSessionsSchema: z.ZodObject<{
    machine: z.ZodObject<{
        name: z.ZodString;
        serverId: z.ZodNullable<z.ZodString>;
    }, z.core.$strip>;
    sessions: z.ZodRecord<z.ZodString, z.ZodObject<{
        title: z.ZodString;
        pin: z.ZodNullable<z.ZodObject<{
            at: z.ZodNumber;
            list: z.ZodNullable<z.ZodString>;
        }, z.core.$strip>>;
    }, z.core.$strip>>;
}, z.core.$strip>;
export declare const folderChangesBodySchema: z.ZodObject<{
    changes: z.ZodArray<z.ZodDiscriminatedUnion<[z.ZodObject<{
        type: z.ZodLiteral<"create">;
        scopeKey: z.ZodString;
        folder: z.ZodObject<{
            id: z.ZodString;
            name: z.ZodString;
            parentId: z.ZodNullable<z.ZodString>;
            createdAt: z.ZodNumber;
        }, z.core.$strip>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"rename">;
        scopeKey: z.ZodString;
        folderId: z.ZodString;
        name: z.ZodString;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"delete">;
        scopeKey: z.ZodString;
        folderIds: z.ZodArray<z.ZodString>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"assign">;
        scopeKey: z.ZodString;
        folderId: z.ZodString;
        sessionIds: z.ZodArray<z.ZodString>;
        from: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodNullable<z.ZodString>>>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"unassign">;
        scopeKey: z.ZodString;
        sessionIds: z.ZodArray<z.ZodString>;
        from: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodNullable<z.ZodString>>>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"forget-sessions">;
        sessionIds: z.ZodArray<z.ZodString>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"forget-scopes">;
        scopeKeys: z.ZodArray<z.ZodString>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"import">;
        foldersMap: z.ZodRecord<z.ZodString, z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            name: z.ZodString;
            sessionIds: z.ZodArray<z.ZodString>;
            createdAt: z.ZodNumber;
            parentId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            sessionSources: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
            mergedFolderIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
        }, z.core.$strip>>>;
        deletedFolderIds: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodNumber>>;
    }, z.core.$strip>], "type">>;
}, z.core.$strip>;
export declare const TOMBSTONE_TTL_MS: number;
export declare const siblingName: (folder: SessionFolder) => string;
export declare const folderAliases: (folders: SessionFolder[]) => Map<string, string>;
export declare const resolveFolderAlias: (id: string, aliases: ReadonlyMap<string, string>) => string;
export declare const joinSiblingFolders: (first: SessionFolder, second: SessionFolder, winner?: SessionFolder) => SessionFolder;
export declare const applyFolderChanges: (snapshot: StoredFolderSnapshot, changes: FolderChange[], now: number) => FolderChangesResult;
