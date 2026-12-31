export declare const headerOfCatalogPackage: (packageName: string | undefined) => string | null;
export interface CatalogWindowDefinition {
    id: string;
    package?: string | undefined;
    baseURL: string | null;
    models: {
        package?: string | undefined;
        baseURL: string | null;
    }[];
}
export declare const catalogWindowOf: ({ id, package: providerPackage, baseURL, models }: CatalogWindowDefinition) => {
    upstream: string;
    header: string;
} | null;
export declare const addressThroughWindow: (address: string, upstream: string, windowUrl: string) => string | null;
export interface HostCatalogOptions {
    readCatalog: (directory: string | null) => Promise<{
        providers: unknown[];
        models: unknown[];
    }>;
    readStoredKey?: (integration: string) => Promise<string | null>;
    hasStoredLogin?: (integration: string) => Promise<boolean>;
}
export declare function createHostCatalog({ readCatalog, readStoredKey, hasStoredLogin }: HostCatalogOptions): {
    read: (providerId: string, directory: string | null) => Promise<{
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
    } | null>;
    list: (directory: string | null) => Promise<{
        id: string;
        name: string;
        supported: boolean;
        storedKey: boolean;
        storedLogin: boolean;
    }[]>;
    readStoredKey: (integration: string) => Promise<string | null>;
    hasStoredLogin: (integration: string) => Promise<boolean>;
};
