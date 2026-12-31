import { EventEmitter } from 'node:events';
import type { WatchOptions } from 'node:fs';
interface WatchJob {
    callback: () => void | Promise<void>;
    due: number;
    repeat: number;
    unref: () => void;
}
interface HarnessWatcher extends EventEmitter {
    root: string;
    options: WatchOptions;
    closed: boolean;
    close: () => void;
    signal: () => void;
}
export declare const folderWatchHarness: () => {
    jobs: Set<WatchJob>;
    watchers: HarnessWatcher[];
    fail: (value: boolean) => void;
    fsWatch: (root: string, options: WatchOptions, callback: (event: 'change') => void) => HarnessWatcher;
    timers: {
        setTimeout: (callback: WatchJob['callback'], delay: number) => {
            callback: () => void | Promise<void>;
            due: number;
            repeat: number;
            unref(): void;
        };
        setInterval: (callback: WatchJob['callback'], delay: number) => {
            callback: () => void | Promise<void>;
            due: number;
            repeat: number;
            unref(): void;
        };
        clearTimeout: (job: WatchJob | null | undefined) => boolean;
        clearInterval: (job: WatchJob | null | undefined) => boolean;
    };
    advance: (ms: number) => Promise<void>;
};
export {};
