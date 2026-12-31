import type { GitConfigStamp, IdentityProbe } from './git-probe.js';
import { type ProjectIdentity } from './identity.js';
export interface IdentityProject {
    id: string;
    path: string;
}
export type StorageAdopter = (change: {
    projectId: string;
    source: string;
    target: string;
}) => Promise<void>;
export interface ProjectIdentityDependencies {
    registryFilePath: string;
    projectsDirPath: string;
    fsPromises: Pick<typeof import('node:fs/promises'), 'readFile' | 'writeFile' | 'rename' | 'rm' | 'mkdir' | 'stat' | 'lstat' | 'realpath' | 'readlink'>;
    path: Pick<typeof import('node:path'), 'join' | 'dirname'>;
    probe: (directory: string, projectId: string) => Promise<IdentityProbe>;
    statGitConfig: (configPath: string) => Promise<GitConfigStamp | null>;
    storageStemOf: (storageId: string) => string;
    adopters: StorageAdopter[];
    now?: () => number;
    warn?: (message: string) => void;
}
export declare const createProjectIdentityRuntime: (deps: ProjectIdentityDependencies) => {
    load: () => Promise<void>;
    reconcile: (projects: IdentityProject[]) => Promise<void>;
    storageIdOf: (projectId: string) => string;
    identityOf: (projectId: string) => ProjectIdentity | null;
    projectIdsWithIdentity: (identityId: string) => string[];
    identityIds: () => string[];
    subscribe: (listener: () => void) => () => void;
    projectIds: () => string[];
};
export type ProjectIdentityRuntime = ReturnType<typeof createProjectIdentityRuntime>;
