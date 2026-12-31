import { z } from 'zod';
declare const SLOTS: Readonly<{
    signing: {
        readonly field: 'signingKey';
        readonly legacySettingsKey: 'relaySigningKey';
    };
    encryption: {
        readonly field: 'encryptionKey';
        readonly legacySettingsKey: 'relayEncryptionKey';
    };
}>;
export interface RelayPublicJwk {
    kty?: string | undefined;
    crv?: string | undefined;
    x?: string | undefined;
    y?: string | undefined;
}
export interface RelayJwkPair {
    privateJwk: JsonWebKey;
    publicJwk: RelayPublicJwk;
}
type RelayKeySlot = keyof typeof SLOTS;
declare const legacySettingsSchema: z.ZodObject<{
    relaySigningKey: z.ZodOptional<z.ZodUnknown>;
    relayEncryptionKey: z.ZodOptional<z.ZodUnknown>;
}, z.core.$loose>;
export type RelayLegacySettings = z.infer<typeof legacySettingsSchema>;
type RelayLegacyKeyFields = Pick<RelayLegacySettings, typeof SLOTS[RelayKeySlot]['legacySettingsKey']>;
interface RelaySettingsAccess {
    readSettingsStrict: () => Promise<RelayLegacyKeyFields>;
    removeLegacySettings?: (keys: (keyof RelayLegacyKeyFields)[]) => Promise<void>;
}
interface RelayKeyStoreDependencies extends RelaySettingsAccess {
    fsPromises: typeof import('node:fs/promises');
    path: typeof import('node:path');
    dataDir: string;
    logger?: Pick<Console, 'warn'>;
}
export type RelayKeyStore = ReturnType<typeof createRelayKeyStore>;
export declare const createRelayKeyStore: ({ fsPromises, path, dataDir, readSettingsStrict, removeLegacySettings, logger, }: RelayKeyStoreDependencies) => {
    getOrCreate: (slot: RelayKeySlot, generate: () => Promise<RelayJwkPair>) => Promise<RelayJwkPair>;
    reset: () => Promise<void>;
    generation: () => number;
};
export {};
