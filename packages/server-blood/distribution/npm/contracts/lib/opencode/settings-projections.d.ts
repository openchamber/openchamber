import type { Application, Request } from '../shared/http-contracts.js';
import type { OpenCodeRouteDependencies } from './routes.js';
type Storage = Pick<OpenCodeRouteDependencies<{
    opencodeBinary?: unknown;
} | null, unknown>, 'readSettingsFromDiskMigrated' | 'persistSettings'>;
type SettingsOptions = NonNullable<Parameters<Storage['readSettingsFromDiskMigrated']>[0]>;
export declare function registerSettingsProjections(app: Application, storage: Storage, settingsSurfaceOf: (req: Request) => Exclude<SettingsOptions['surface'], undefined>): void;
export {};
