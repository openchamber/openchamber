import { z } from 'zod';
import type { SettingsDocument } from '../settings/settings-helpers.js';
export declare const DEFAULT_IDLE_STOP: Readonly<{
    enabled: true;
    hours: 4;
}>;
export declare const idleStopSchema: z.ZodObject<{
    enabled: z.ZodBoolean;
    hours: z.ZodNumber;
}, z.core.$strict>;
export type IdleStopSetting = z.infer<typeof idleStopSchema>;
export declare const readIdleStopSetting: (value: SettingsDocument[string]) => {
    enabled: boolean;
    hours: number;
};
export interface IdleStopOptions {
    settingsPath: string;
    readSessionStates: () => Record<string, {
        status: string;
        lastUpdateAt: number;
    }>;
    readPendingRequests?: () => Record<string, {
        permissions?: readonly unknown[];
        forms?: readonly unknown[];
        pages?: readonly {
            id: string;
        }[];
    }>;
    stopSpace: () => Promise<void>;
    now?: () => number;
    logger?: {
        log?: (message: string) => void;
        warn?: (message: string) => void;
    };
}
export declare function createIdleStop({ settingsPath, readSessionStates, readPendingRequests, stopSpace, now, logger }: IdleStopOptions): {
    check: () => Promise<boolean>;
};
export declare function startIdleStop(options: IdleStopOptions): () => void;
