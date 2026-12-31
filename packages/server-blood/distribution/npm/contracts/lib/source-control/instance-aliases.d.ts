import fs from 'node:fs/promises';
import type { ProviderDescriptor } from './provider-contract.js';
export interface InstanceAliasSnapshot {
    version: number;
    providers: Record<string, Record<string, string[]>>;
}
interface InstanceAliasStoreOptions {
    filePath: string;
    fsImpl?: typeof fs;
    lockWaitMs?: number;
}
export declare const MAX_INSTANCE_ALIASES = 8;
export declare function normalizeInstanceAlias(form: ProviderDescriptor['instance']['form'], value: string): string;
export declare function instanceHostname(instance: string): string;
export declare function createInstanceAliasStore({ filePath, fsImpl, lockWaitMs }: InstanceAliasStoreOptions): Readonly<{
    list: () => Promise<Record<string, Record<string, string[]>>>;
    set: (provider: string, instance: string, aliases: string[], check?: (providers: InstanceAliasSnapshot['providers']) => void) => Promise<string[]>;
}>;
export {};
