export interface SherpaNodeModule {
    version: string;
    OfflineRecognizer?: unknown;
    OfflineTts?: unknown;
}
export declare function applySherpaLoaderEnv(env: NodeJS.ProcessEnv): {
    key: null;
    libDir: null;
} | {
    key: string;
    libDir: string;
};
export declare function loadSherpaOnnxNode(): SherpaNodeModule;
