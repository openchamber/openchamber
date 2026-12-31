import type { OpenCode } from '@opencode/client';
import type { AcceptedOpenCodeClient } from '../openchamber-sessions/opencode-client-contract.js';
export interface ModelCatalogDependencies {
    buildOpenCodeUrl: (route: string, query: string) => string | URL;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    isOpenCodeDirectoryTrusted?: ((directory: string) => boolean | Promise<boolean>) | null;
    createClient?: (options: OpenCode.ClientOptions) => AcceptedOpenCodeClient;
}
export declare const createModelCatalogReader: ({ buildOpenCodeUrl, getOpenCodeAuthHeaders, isOpenCodeDirectoryTrusted, createClient, }: ModelCatalogDependencies) => (directory?: string) => Promise<import("@opencode/client").ModelInfo[]>;
