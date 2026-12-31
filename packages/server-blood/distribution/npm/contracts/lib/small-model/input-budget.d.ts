import type { JsonValue, ModelInfo } from '@opencode/client';
export declare const getModelInputCharBudget: ({ modelInfo, outputReserveTokens }: {
    modelInfo: ModelInfo | null;
    outputReserveTokens?: number | undefined;
}) => {
    maxChars: number;
    contextTokens: number;
    contextKnown: boolean;
};
export declare const getModelInputTokenCap: (modelInfo: ModelInfo | null) => number | null;
export declare const estimateTokens: (text: string) => number;
export declare const fittingChars: ({ text, around, charBudget, tokenCap }: {
    text: string;
    around: string;
    charBudget: number;
    tokenCap: number | null;
}) => number;
export declare const buildSchemaInstruction: (responseSchema: JsonValue) => string;
interface ProviderFailure {
    message?: unknown;
    reason?: unknown;
    status?: unknown;
}
export declare const isProviderFailure: (value: unknown) => value is ProviderFailure;
export declare const isInputOverflow: (failure: ProviderFailure) => boolean;
export {};
