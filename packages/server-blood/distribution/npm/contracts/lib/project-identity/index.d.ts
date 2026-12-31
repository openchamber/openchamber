import { type StorageAdopter } from './runtime.js';
export declare const createNodeProjectIdentityRuntime: ({ registryFilePath, projectsDirPath, adopters }: {
    registryFilePath: string;
    projectsDirPath: string;
    adopters: StorageAdopter[];
}) => {
    load: () => Promise<void>;
    reconcile: (projects: import("./runtime.js").IdentityProject[]) => Promise<void>;
    storageIdOf: (projectId: string) => string;
    identityOf: (projectId: string) => import("./identity.js").ProjectIdentity | null;
    projectIdsWithIdentity: (identityId: string) => string[];
    identityIds: () => string[];
    subscribe: (listener: () => void) => () => void;
    projectIds: () => string[];
};
