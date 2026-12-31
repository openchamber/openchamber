export interface FolderWatchTimer {
    unref?: () => void;
}
export interface FolderWatchTimers<Timer extends FolderWatchTimer> {
    setTimeout: (callback: () => void | Promise<void>, delay: number) => Timer;
    setInterval: (callback: () => void | Promise<void>, delay: number) => Timer;
    clearTimeout: (timer: Timer | undefined) => void;
    clearInterval: (timer: Timer) => void;
}
interface FolderWatcher {
    close: () => void;
    on: (event: 'error' | 'close', listener: () => void) => FolderWatcher;
}
interface FolderChangeWatchOptions {
    root: string;
    additionalRoots?: readonly string[];
    resolveAdditionalRoots?: (() => Promise<readonly string[]>) | undefined;
    fingerprint: () => Promise<string>;
    onChange: () => void;
    pollMs: number;
    recursive?: boolean;
    fsWatch?: ((root: string, options: {
        recursive: boolean;
        persistent: boolean;
    }, listener: () => void) => FolderWatcher) | undefined;
    logger?: Pick<Console, 'warn'>;
}
export declare const createFolderChangeWatch: <Timer extends FolderWatchTimer = ReturnType<typeof setTimeout>>(options: FolderChangeWatchOptions & {
    timers?: FolderWatchTimers<Timer> | undefined;
}) => {
    ready: Promise<void>;
    check: () => Promise<void>;
    stop: () => void;
};
export {};
