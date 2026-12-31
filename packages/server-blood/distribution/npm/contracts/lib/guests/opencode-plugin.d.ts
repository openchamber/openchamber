import type fs from 'node:fs/promises';
type PluginFiles = Pick<typeof fs, 'realpath' | 'stat' | 'readFile'>;
export type OpenCodePluginDelivery = 'file' | 'restart' | 'none' | 'remote';
export declare const openCodePluginDelivery: ({ external, origin, ownsConfigFile }: {
    external: boolean;
    origin: string | null;
    ownsConfigFile: boolean;
}) => OpenCodePluginDelivery;
export declare const resolveOpenCodePluginFolder: (fsPromises: PluginFiles, packageRoot: string, relativePath: string) => Promise<string | null>;
export {};
