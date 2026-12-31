import { z } from 'zod';
import type { KeyAccess } from './contracts.js';
export declare const sharedKeyringSchema: z.ZodObject<{
    keyspace: z.ZodString;
    incarnation: z.ZodString;
    idKey: z.ZodString;
    keys: z.ZodRecord<z.ZodString, z.ZodString>;
    generation: z.ZodNumber;
}, z.core.$strip>;
export type SharedKeyring = z.infer<typeof sharedKeyringSchema>;
export declare const devSyncConfigSchema: z.ZodObject<{
    url: z.ZodString;
    token: z.ZodString;
    deviceId: z.ZodString;
    keyring: z.ZodObject<{
        keyspace: z.ZodString;
        incarnation: z.ZodString;
        idKey: z.ZodString;
        keys: z.ZodRecord<z.ZodString, z.ZodString>;
        generation: z.ZodNumber;
    }, z.core.$strip>;
}, z.core.$strip>;
export type DevSyncConfig = z.infer<typeof devSyncConfigSchema>;
export declare const DEV_SYNC_CONFIG_ENV = "OPENCHAMBER_ACCOUNT_SYNC_DEV_CONFIG";
export declare const readDevSyncConfig: (env?: NodeJS.ProcessEnv) => DevSyncConfig | null;
export declare const createKeyringKeyAccess: (deviceId: string, shared: SharedKeyring, reload?: () => SharedKeyring) => KeyAccess;
