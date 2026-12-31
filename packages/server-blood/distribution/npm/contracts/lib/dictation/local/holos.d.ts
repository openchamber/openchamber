export declare function createSpeechEngine(dir: string, python: string, backend: 'mlx' | 'onnx' | 'supertonic' | 'qwenMlx' | 'qwenOnnx'): {
    close: () => void;
    readonly closed: boolean;
    synthesize(text: string, speaker?: number, speed?: number, pitch?: number, multilingual?: {
        voice: string;
        language: string;
    }): Promise<Buffer<ArrayBuffer>>;
};
