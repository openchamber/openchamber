import type { JsonValue, ModelInfo } from '@opencode/client';
import type { SmallModelRef } from './client.js';
export interface GenerationOptions {
    selection?: 'configured-only' | 'explicit-only';
    onConfiguredModel?: (key: string) => void;
    onRequest?: () => void;
    prompt: unknown;
    system?: unknown;
    maxOutputTokens?: unknown;
    model?: unknown;
    variant?: unknown;
    directory?: unknown;
    preferredProviderID?: unknown;
    preferredModelID?: unknown;
    responseSchema?: JsonValue | undefined;
    timeoutMs?: unknown;
    signal?: AbortSignal | undefined;
    onOverflow?: 'truncate' | 'error';
}
export interface ModelLimits {
    contextTokens: number;
    outputTokenLimit: number | null;
}
export interface DescribeOptions {
    directory?: unknown;
    preferredProviderID?: unknown;
    preferredModelID?: unknown;
    outputReserveTokens?: number | ((limits: ModelLimits) => number) | undefined;
    overrideModel?: unknown;
    overrideVariant?: unknown;
}
interface ResolvedModel {
    providerID: unknown;
    modelID: unknown;
    variant?: string;
    source: 'request' | 'settings' | 'config' | 'session-model' | 'session-provider-small' | 'default';
}
export interface GeneratedTextResult {
    text: string;
    providerID: unknown;
    modelID: unknown;
    source: ResolvedModel['source'];
    inputTruncated?: true;
}
export declare class ConfiguredSmallModelError extends Error {
    readonly reason: 'not-configured' | 'no-response';
    constructor(reason: ConfiguredSmallModelError['reason'], cause?: unknown);
}
type TextModelCandidate = Partial<Omit<ModelInfo, 'id'>> & {
    id: unknown;
};
export declare const generationBudgetMs: (promptChars: number) => number;
export declare const setUnavailableRetryDelaysForTest: (delays?: number[]) => void;
export declare function parseModelRef(value: string | null | undefined): SmallModelRef | null;
export declare const SMALL_MODEL_TIER_PRIORITY: string[];
export declare const smallModelTierOf: (model: Pick<TextModelCandidate, 'family' | 'id'> | null | undefined) => string | null;
export declare const pickSmallModelInProvider: <ProviderID>(models: ModelInfo[], providerID: ProviderID) => {
    providerID: string;
    modelID: string;
} | null;
export declare function configuredModelChanged(directory: string, previous: string, signal: AbortSignal): Promise<boolean>;
export declare function generateSmallModelText({ prompt, system, maxOutputTokens, model, variant: requestVariant, directory: rawDirectory, preferredProviderID, preferredModelID, responseSchema, timeoutMs, signal, onOverflow, selection, onConfiguredModel, onRequest }: GenerationOptions): Promise<GeneratedTextResult>;
export declare function listAuthenticatedProviders(directory?: string | null): Promise<string[]>;
export declare function describeSmallModel({ directory: rawDirectory, preferredProviderID, preferredModelID, outputReserveTokens, overrideModel, overrideVariant }?: DescribeOptions): Promise<{
    providerID: unknown;
    modelID: unknown;
    source: 'request' | 'settings' | 'config' | 'session-model' | 'session-provider-small' | 'default';
    variant: string | undefined;
    hasLogin: boolean;
    localEndpoint: boolean;
    inputCharBudget: number;
    inputTokenCap: number | null;
    contextTokens: number;
    contextKnown: boolean;
    outputTokens: number | null;
    structuredOutput: null;
    outputTokenLimit: number | null;
} | null>;
export {};
