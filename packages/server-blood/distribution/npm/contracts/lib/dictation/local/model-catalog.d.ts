export type LocalModelCatalogEntry = {
    type: 'nemo_transducer' | 'whisper' | 'qwen3_asr' | 'kokoro' | 'vits' | 'holos' | 'supertonic' | 'qwen';
    speakers?: string[];
    extractedDir: string;
    replacesDirs?: string[];
    files: Record<string, string>;
    description: string;
    languages?: string[];
    defaultSpeakerByLanguage?: Record<string, number>;
    lexicon?: string[];
} & ({
    archiveUrl: string;
    archiveSha256?: string;
} | {
    type: 'holos';
    backend: 'mlx' | 'onnx';
} | {
    bundle: 'kokoro' | 'supertonic' | 'qwenMlx' | 'qwenOnnx';
    speakers: string[];
} | {
    filesUrl: string;
    downloads: Record<string, {
        bytes: number;
        sha256: string;
    }>;
} | {
    type: 'vits';
    piperUrl: string;
    modelSha256: string;
    configSha256: string;
    files: {
        model: string;
        tokens: string;
    };
});
export interface LocalModelCatalog {
    [modelId: string]: LocalModelCatalogEntry;
}
export declare const LOCAL_STT_MODEL_CATALOG: LocalModelCatalog;
export declare function holosBackend(platform: string, arch: string, kernel: string): "mlx" | "onnx";
export declare const LOCAL_TTS_MODEL_CATALOG: LocalModelCatalog;
export declare const DEFAULT_LOCAL_STT_MODEL = "parakeet-ultra-int8";
export declare const PREVIOUS_DEFAULT_LOCAL_STT_MODEL = "parakeet-tdt-0.6b-v2-int8";
export declare const REPLACED_DEFAULT_LOCAL_STT_MODEL = "parakeet-tdt-0.6b-v3-int8";
export declare const RETIRED_LOCAL_MODEL_DIRS: string[];
export declare const DEFAULT_LOCAL_TTS_MODEL = "kokoro-v1_0";
export declare const LOCAL_STT_MODEL_IDS: string[];
export declare const LOCAL_TTS_MODEL_IDS: string[];
export declare function isLocalSttModelId(modelId: unknown): modelId is string;
export declare function isLocalTtsModelId(modelId: unknown): modelId is string;
export declare function isLocalModelId(modelId: unknown): modelId is string;
export declare function getLocalSttModelSpec(modelId: string): {
    type: 'nemo_transducer' | 'whisper' | 'qwen3_asr' | 'kokoro' | 'vits' | 'holos' | 'supertonic' | 'qwen';
    speakers?: string[];
    extractedDir: string;
    replacesDirs?: string[];
    files: Record<string, string>;
    description: string;
    languages?: string[];
    defaultSpeakerByLanguage?: Record<string, number>;
    lexicon?: string[];
    archiveUrl: string;
    archiveSha256?: string;
    id: string;
    requiredFiles: string[];
} | {
    type: "holos";
    speakers?: string[];
    extractedDir: string;
    replacesDirs?: string[];
    files: Record<string, string>;
    description: string;
    languages?: string[];
    defaultSpeakerByLanguage?: Record<string, number>;
    lexicon?: string[];
    backend: 'mlx' | 'onnx';
    id: string;
    requiredFiles: string[];
} | {
    type: 'nemo_transducer' | 'whisper' | 'qwen3_asr' | 'kokoro' | 'vits' | 'holos' | 'supertonic' | 'qwen';
    speakers: string[];
    extractedDir: string;
    replacesDirs?: string[];
    files: Record<string, string>;
    description: string;
    languages?: string[];
    defaultSpeakerByLanguage?: Record<string, number>;
    lexicon?: string[];
    bundle: 'kokoro' | 'supertonic' | 'qwenMlx' | 'qwenOnnx';
    id: string;
    requiredFiles: string[];
} | {
    type: 'nemo_transducer' | 'whisper' | 'qwen3_asr' | 'kokoro' | 'vits' | 'holos' | 'supertonic' | 'qwen';
    speakers?: string[];
    extractedDir: string;
    replacesDirs?: string[];
    files: Record<string, string>;
    description: string;
    languages?: string[];
    defaultSpeakerByLanguage?: Record<string, number>;
    lexicon?: string[];
    filesUrl: string;
    downloads: Record<string, {
        bytes: number;
        sha256: string;
    }>;
    id: string;
    requiredFiles: string[];
} | {
    type: "vits";
    speakers?: string[];
    extractedDir: string;
    replacesDirs?: string[];
    files: Record<string, string> & {
        model: string;
        tokens: string;
    };
    description: string;
    languages?: string[];
    defaultSpeakerByLanguage?: Record<string, number>;
    lexicon?: string[];
    piperUrl: string;
    modelSha256: string;
    configSha256: string;
    id: string;
    requiredFiles: string[];
};
export declare function resolveLocalTtsModelForLanguage(language: string, preferredModelId?: string): string | null;
export declare function getLocalTtsDefaultSpeaker(modelId: string, language: string): number | undefined;
export declare function getLocalSttModelDir(modelsDir: string, modelId: string): string;
