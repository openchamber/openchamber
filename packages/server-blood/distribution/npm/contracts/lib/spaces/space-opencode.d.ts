import { z } from 'zod';
import type { StoredLogin } from '../opencode/auth.js';
import type { ProviderModelEntity } from '../opencode/config-v2.js';
import type { SpaceExec } from './command-contracts.js';
import type { InsideRequest, InsideResponse } from '../upstreams/forwarder.js';
import type { SpaceGrant } from './space-records.js';
import type { createHostCatalog } from './host-catalog.js';
import type { createHostProviders } from './host-providers.js';
type CustomDefinition = Pick<NonNullable<Awaited<ReturnType<ReturnType<typeof createHostProviders>['read']>>>, 'name' | 'package' | 'models'>;
type CatalogDefinition = Pick<NonNullable<Awaited<ReturnType<ReturnType<typeof createHostCatalog>['read']>>>, 'baseURL' | 'models'>;
type LoginMetadata = StoredLogin['metadata'];
interface LoginOptions {
    baseURL: string;
    apiKey?: string;
    transport?: string;
}
export interface ProviderSettings {
    apiKey: string;
    baseURL?: string;
}
export interface SpaceLoginValue {
    type: 'oauth';
    methodID: string;
    access: string;
    refresh: string;
    expires: number;
    metadata?: LoginMetadata;
}
export interface ProviderConfigEntry {
    name?: string;
    package?: string | undefined;
    options?: LoginOptions;
    settings?: ProviderSettings;
    models?: {
        [id: string]: ProviderModelEntity;
    };
}
export interface ProviderConfig {
    $schema: string;
    provider: {
        [id: string]: ProviderConfigEntry;
    };
    providers?: {
        [id: string]: ProviderConfigEntry;
    };
}
export interface SpaceOpenCodeOptions {
    exec: SpaceExec;
    requestInside: (spaceId: string, request: InsideRequest) => Promise<InsideResponse>;
    chatMaxBytes?: number;
    chatTimeoutMs?: number;
}
export declare const WINDOW_PLACEHOLDER_KEY = "space-window";
export declare function buildProviderConfig(grants: SpaceGrant[], customProviders?: Map<string, CustomDefinition>, catalogProviders?: Map<string, CatalogDefinition>): ProviderConfig;
export declare const START_CONFIG_VARIABLE = "OPENCODE_CONFIG_CONTENT";
export declare function buildStartConfig(customProviderIds: string[]): string | null;
export declare function isStartConfig(text: string): boolean;
export declare const LOGIN_PROVIDERS: string[];
export declare const spaceLoginCredentialId: (provider: string | undefined) => string;
export declare function loginGrantOf(provider: string, login: StoredLogin): {
    upstream: string;
    header: string;
    secret: string;
} | null;
export declare function loginEndOf(provider: string, login: StoredLogin): number | null;
export declare function loginEnded(provider: string, login: StoredLogin, nowMs: number): boolean;
export declare function buildLoginRow(provider: string, login: StoredLogin | null): {
    id: string;
    integrationID: string;
    label: string;
    value: SpaceLoginValue;
};
export declare const chatIdSchema: z.ZodString;
declare const exportedChatSchema: z.ZodObject<{
    data: z.ZodObject<{
        info: z.ZodObject<{
            id: z.ZodString;
            parentID: z.ZodOptional<z.ZodString>;
            projectID: z.ZodString;
            cost: z.ZodNumber;
            tokens: z.ZodObject<{
                input: z.ZodNumber;
                output: z.ZodNumber;
                reasoning: z.ZodNumber;
                cache: z.ZodObject<{
                    read: z.ZodNumber;
                    write: z.ZodNumber;
                }, z.core.$strip>;
            }, z.core.$strip>;
            outcome: z.ZodOptional<z.ZodEnum<{
                failed: "failed";
                interrupted: "interrupted";
                succeeded: "succeeded";
            }>>;
            time: z.ZodObject<{
                created: z.ZodNumber;
                updated: z.ZodNumber;
                idle: z.ZodOptional<z.ZodNumber>;
            }, z.core.$strip>;
            title: z.ZodOptional<z.ZodString>;
        }, z.core.$strip>;
        messages: z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            type: z.ZodString;
        }, z.core.$loose>>;
    }, z.core.$strip>;
}, z.core.$strip>;
declare const ARCHIVED_CHAT_PERMISSIONS: readonly Readonly<{
    action: "*";
    resource: "*";
    effect: "deny";
}>[];
export type ExportedChat = z.infer<typeof exportedChatSchema>['data'];
export interface ArchivedChatInfo {
    id: unknown;
    projectID: unknown;
    cost: unknown;
    tokens: unknown;
    parentID?: unknown;
    outcome?: unknown;
    title?: unknown;
    time: {
        created: unknown;
        updated: unknown;
        idle?: unknown;
        archived: number;
    };
    location: {
        directory: string;
    };
    permissions: typeof ARCHIVED_CHAT_PERMISSIONS;
}
export declare function archivedChatOf<Chat>(chat: Chat, { directory, archivedAt, keepParent }: {
    directory: string;
    archivedAt: number;
    keepParent: boolean;
}): {
    info: ArchivedChatInfo;
    messages: unknown;
    location: {
        directory: string;
    };
};
export declare function createSpaceOpenCode({ exec, requestInside, chatMaxBytes, chatTimeoutMs }: SpaceOpenCodeOptions): {
    writeProviderConfig: (spaceId: string, grants: SpaceGrant[], customProviders?: Map<string, CustomDefinition>, catalogProviders?: Map<string, CatalogDefinition>) => Promise<void>;
    writeLogin: (spaceId: string, provider: string, login: StoredLogin | null) => Promise<void>;
    removeLogin: (spaceId: string, provider: string | undefined) => Promise<void>;
    exportChat: (spaceId: string, chatId: string) => Promise<{
        info: {
            id: string;
            parentID?: string | undefined;
            projectID: string;
            cost: number;
            tokens: {
                input: number;
                output: number;
                reasoning: number;
                cache: {
                    read: number;
                    write: number;
                };
            };
            outcome?: "failed" | "interrupted" | "succeeded" | undefined;
            time: {
                created: number;
                updated: number;
                idle?: number | undefined;
            };
            title?: string | undefined;
        };
        messages: {
            [x: string]: unknown;
            id: string;
            type: string;
        }[];
    }>;
};
export {};
