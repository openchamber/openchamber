import type { ModelInfo } from '@opencode/client';
export interface ModelSelection {
    providerID: string;
    modelID: string;
}
export declare const findCatalogModel: (models: readonly ModelInfo[], providerID: string, ref: string) => ModelInfo | null;
export declare const isMissingFromCatalog: (models: readonly ModelInfo[], model: ModelSelection) => boolean;
export declare const isModelHidden: (hiddenModels: readonly unknown[], providerID: string, modelID: string) => boolean;
export declare const resolveFallbackModel: (models: readonly ModelInfo[], hiddenModels: readonly unknown[]) => {
    providerID: string;
    modelID: string;
} | null;
export declare const requireListedDefault: (models: readonly ModelInfo[], model: ModelSelection) => void;
