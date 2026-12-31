import type { ModelInfo } from '@opencode/client';
import type { AcceptedOpenCodeClient as OpenCodeClient } from '../openchamber-sessions/opencode-client-contract.js';
import type { SmallModelClient } from './contracts.js';
export interface OpenCodeRuntimeProviders {
    buildOpenCodeUrl: (requestPath: string, query: string) => string;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    getDefaultDirectory?: () => string | null | Promise<string | null>;
}
export interface SmallModelRef {
    providerID: string;
    modelID: string;
    variant?: string;
}
interface TrustRefusal {
    code: 'opencode_trust_required';
    message?: unknown;
    directory?: unknown;
}
export declare function configureOpenCodeRuntimeProviders(next: OpenCodeRuntimeProviders | null): void;
export declare function resetOpenCodeRuntimeProviders(): void;
export declare function getSmallModelClient(directory?: string | null, request?: {
    signal: AbortSignal | undefined;
    timeoutMs: number | undefined;
}): SmallModelClient | null;
export declare function getTrustRefusal(cause: unknown): TrustRefusal | null;
export declare function listModelInfos(client: OpenCodeClient, directory?: string | null, selection?: 'configured-only' | 'explicit-only'): Promise<ModelInfo[]>;
export declare function listProviderInfos(client: OpenCodeClient): Promise<import("@opencode/client").ProviderInfo[]>;
export declare function getDefaultModelInfo(client: OpenCodeClient): Promise<ModelInfo | (import("@opencode/client").ModelDefaultOutput & {
    id: string;
}) | null>;
export declare function getConfiguredSmallModelRef(client: OpenCodeClient, selection?: 'configured-only'): Promise<SmallModelRef | null>;
export declare function findModelInfo<ProviderID, ModelID>(models: ModelInfo[], providerID: ProviderID, modelID: ModelID): ModelInfo | null;
export declare function isModelMissingFromGlobalCatalog<ProviderID, ModelID>(directory: string, providerID: ProviderID, modelID: ModelID, signal?: AbortSignal): Promise<boolean>;
export declare function readOpenCodeCatalog(directory: string | null): Promise<{
    providers: import("@opencode/client").ProviderInfo[];
    models: ModelInfo[];
}>;
export {};
