import type { Application, Request } from '../shared/http-contracts.js';
export interface CatalogTheme {
    path: string;
    name: string;
    text: string;
    error: boolean;
}
export declare function createThemeCatalog({ fetchImpl }?: {
    fetchImpl?: typeof fetch;
}): {
    search: (input: Request['body'], signal?: AbortSignal) => Promise<{
        namespace: string;
        name: string;
        version: string;
        label: string;
        icon: string | null;
    }[]>;
    readPackage: (input: Request['body'], signal?: AbortSignal) => Promise<CatalogTheme[]>;
};
export declare function registerThemeCatalogRoutes(app: Application, catalog?: {
    search: (input: Request['body'], signal?: AbortSignal) => Promise<{
        namespace: string;
        name: string;
        version: string;
        label: string;
        icon: string | null;
    }[]>;
    readPackage: (input: Request['body'], signal?: AbortSignal) => Promise<CatalogTheme[]>;
}): void;
