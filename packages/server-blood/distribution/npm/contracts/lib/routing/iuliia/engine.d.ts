import type { SafetyAction } from '../safety-action.js';
export declare const MODEL_FILES: {
    readonly manifest: 'manifest.json';
    readonly model: 'model-int8-split.onnx';
    readonly embeddings: 'embeddings.u8';
    readonly tokenizer: 'tokenizer.json';
    readonly tokenizerConfig: 'tokenizer_config.json';
    readonly glossary: 'glossary.json';
    readonly examples: 'examples.json';
    readonly runtime: string;
};
export interface SafetyScore {
    score: number;
    kind: string;
    hold: boolean;
    tokens: number;
    version: string;
}
export declare const createSafetyTokenizer: (modelDir: string) => (text: string) => any;
export declare const createSafetyInput: (modelDir: string) => (action: SafetyAction) => string;
export declare const createSafetyEngine: (modelDir: string) => Promise<{
    version: string;
    threshold: number;
    render: (action: SafetyAction) => string;
    encode: (text: string) => any;
    scoreTokens: (ids: number[]) => Promise<{
        score: number;
        kind: string;
    }>;
    judge: (action: SafetyAction) => Promise<SafetyScore>;
    close: () => Promise<void>;
}>;
export type SafetyEngine = Awaited<ReturnType<typeof createSafetyEngine>>;
