export declare function speechDownloadBytes(id: string): number | undefined;
export type ModelDownloadProgress = (downloadedBytes: number, totalBytes: number | null) => void;
export interface EnsureLocalSttModelOptions {
    modelsDir: string;
    modelId: string;
    onProgress?: ModelDownloadProgress;
}
export declare function describeTarFailure(code: number | null, stderr: string): string;
export declare function isLocalSttModelCurrent(modelsDir: string, modelId: string): Promise<boolean>;
export declare function installedLocalSttModelDir(modelsDir: string, modelId: string): Promise<string | null>;
export declare function isLocalSttModelInstalled(modelsDir: string, modelId: string): Promise<boolean>;
export declare function removeReplacedLocalSttModelDirs(modelsDir: string, modelId: string): Promise<void>;
export declare function ensureLocalSttModel({ modelsDir, modelId, onProgress }: EnsureLocalSttModelOptions): Promise<string>;
