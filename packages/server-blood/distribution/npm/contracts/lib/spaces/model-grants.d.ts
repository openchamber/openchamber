import type { createHostCatalog } from './host-catalog.js';
import type { SpaceGrant, SecretSource } from './space-records.js';
import type { GrantRequest } from './journey-requests.js';
export declare const isProviderKnownByName: (providerId: string) => boolean;
type HostCatalog = ReturnType<typeof createHostCatalog>;
type CatalogDefinition = NonNullable<Awaited<ReturnType<HostCatalog['read']>>>;
export interface ModelGrantWindow {
    upstream: string;
    header: string;
    secret: string;
    headers?: CatalogDefinition['headers'];
}
export declare const isSecretString: (value: unknown) => value is string;
export declare function createModelGrants<HostSecret>({ hostCatalog, readHostSecret }: {
    hostCatalog: HostCatalog;
    readHostSecret: (name: string) => HostSecret | undefined;
}): {
    modelGrantOf: (asked: Extract<GrantRequest, {
        kind: 'model';
    }>, repository: string | null) => Promise<{
        grant: {
            kind: "model";
            id: string;
            provider: string;
            upstream: string;
            header: string;
            source: {
                kind: "env";
                name: string;
            } | {
                kind: "typed";
            } | {
                kind: "stored";
                integration: string;
            };
        };
        window: ModelGrantWindow;
    }>;
    secretOf: (source: SecretSource) => Promise<string | HostSecret | null | undefined>;
    catalogHeadersFor: (grant: Extract<SpaceGrant, {
        kind: 'model';
    }>, repository: string | null) => Promise<Record<string, string> | null>;
    catalogDefinitionsOf: (grants: SpaceGrant[], repository: string | null) => Promise<Map<string, Pick<{
        id: string;
        name: string;
        integration: string;
        package: string | undefined;
        baseURL: string | null;
        headers: Record<string, string>;
        models: {
            id: string;
            package: string | undefined;
            baseURL: string | null;
        }[];
        window: {
            upstream: string;
            header: string;
        } | null;
    }, "baseURL" | "models">>>;
    listCatalogProviders: (directory: string | null) => Promise<{
        providers: {
            id: string;
            name: string;
            supported: boolean;
            storedKey: boolean;
            storedLogin: boolean;
        }[];
    }>;
};
export {};
