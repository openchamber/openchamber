type ReadText = (file: string) => string;
interface EngineThreadOptions {
    platform?: NodeJS.Platform;
    parallelism?: number;
    readText?: ReadText;
}
export declare function resolveEngineThreads({ platform, parallelism, readText, }?: EngineThreadOptions): number;
export {};
