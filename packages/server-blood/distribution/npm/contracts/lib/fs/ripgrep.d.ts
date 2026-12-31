import type nodeFs from 'node:fs';
import type nodePath from 'node:path';
interface RipgrepResolverOptions {
    fs: Pick<typeof nodeFs, 'accessSync' | 'statSync' | 'constants'>;
    path: Pick<typeof nodePath, 'join' | 'delimiter'>;
    resourcesPath?: string | undefined;
    buildSearchPath?: () => string;
    loadPackagedBinaryPath?: () => Promise<string>;
}
export declare const createRipgrepResolver: ({ fs, path, resourcesPath, buildSearchPath, loadPackagedBinaryPath, }: RipgrepResolverOptions) => {
    resolveRipgrepBinary: () => Promise<string | null>;
};
export {};
