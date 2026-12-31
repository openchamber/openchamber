import { z } from 'zod';
import type fs from 'node:fs/promises';
import type nodePath from 'node:path';
import type nodeCrypto from 'node:crypto';
import type { Application, QueryValue } from '../shared/http-contracts.js';
import type { SettingsDocument } from '../settings/settings-helpers.js';
export interface ProviderLogo {
    mime: string;
    updatedAt: number;
}
declare const logoSettingsUpdateSchema: z.ZodObject<{
    customProviderLogos: z.ZodRecord<z.ZodString, z.ZodUnknown>;
}, z.core.$strip>;
export type ProviderLogoSettingsUpdate = z.infer<typeof logoSettingsUpdateSchema>;
export interface ProviderLogoDependencies {
    fsPromises: Pick<typeof fs, 'readdir' | 'unlink' | 'readFile' | 'mkdir' | 'writeFile'>;
    path: Pick<typeof nodePath, 'join'>;
    crypto: Pick<typeof nodeCrypto, 'createHash'>;
    openchamberDataDir: string;
    readSettingsFromDiskMigrated: () => Promise<SettingsDocument>;
    persistResolvedSettings: (resolve: (current: SettingsDocument) => ProviderLogoSettingsUpdate) => Promise<SettingsDocument>;
}
export declare const PROVIDER_LOGO_MIMES: readonly string[];
export declare const PROVIDER_LOGO_MAX_BYTES: number;
export declare const themedLogoSvg: (data: Buffer, theme: QueryValue | undefined) => string | null;
export declare const registerProviderLogoRoutes: (app: Application, dependencies: ProviderLogoDependencies) => void;
export {};
