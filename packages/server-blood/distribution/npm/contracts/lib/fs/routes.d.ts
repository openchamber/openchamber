import { type RemovalRouteDependencies } from './removal-routes.js';
import type nodeFsPromises from 'node:fs/promises';
import type nodePath from 'node:path';
import type nodeOs from 'node:os';
import type { spawn as nodeSpawn } from 'node:child_process';
import { type StartGit } from '../git-process/index.js';
import type { Application } from '../shared/http-contracts.js';
import type { EnvironmentRuntime } from '../environment/runtime.js';
import type { createNetworkOperations } from '../git/network-operations.js';
interface DirectoryNormalizer {
    (value: string): string;
    <Value>(value: Value): Value | string;
}
export interface FsRouteDependencies extends Pick<RemovalRouteDependencies, 'resolveProjectDirectory' | 'openCodeSharesFilesystem'> {
    os: Pick<typeof nodeOs, 'homedir'>;
    path: typeof nodePath;
    fsPromises: typeof nodeFsPromises;
    spawn: typeof nodeSpawn;
    startGit?: StartGit;
    platform?: NodeJS.Platform;
    crypto: Pick<Crypto, 'randomUUID'>;
    normalizeDirectoryPath: DirectoryNormalizer;
    buildAugmentedPath: () => string;
    resolveGitBinaryForSpawn: () => string;
    resolveRipgrepBinary?: () => Promise<string | null>;
    openchamberUserConfigRoot: string;
    managedChatsRoot?: string;
    cloneRepository?: ReturnType<typeof createNetworkOperations>['cloneRepository'];
    environmentRuntime?: EnvironmentRuntime | null;
    projectRealpath?: (value: string) => Promise<string>;
}
export declare const registerFsRoutes: (app: Application, dependencies: FsRouteDependencies) => void;
export {};
