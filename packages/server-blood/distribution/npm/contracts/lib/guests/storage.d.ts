import { z } from 'zod';
import type { guestStorageRequestSchema } from '@openchamber/sdk/schemas';
export declare const guestDataDir: (persistPath: string, id: string) => string;
export declare const removeGuestData: (persistPath: string, id: string) => Promise<void>;
export declare const removeGuestStorage: (persistPath: string, id: string) => Promise<void>;
export declare const runGuestStorage: (persistPath: string, id: string, request: z.infer<typeof guestStorageRequestSchema>, authorize: () => Promise<void>) => Promise<{
    storage: boolean;
    op: string;
    found: boolean;
    value: z.JSONType | undefined;
    keys?: undefined;
} | {
    value?: undefined;
    storage: boolean;
    op: string;
    found: boolean;
    keys?: undefined;
} | {
    value?: undefined;
    found?: undefined;
    storage: boolean;
    op: string;
    keys: string[];
} | {
    value?: undefined;
    found?: undefined;
    keys?: undefined;
    storage: boolean;
    op: any;
}>;
