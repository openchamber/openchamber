import type { listWorktreeArchives, resolvePrimaryWorktreeRoot } from '../git/index.js';
import type { DirectoryValidation } from '../projects/contracts.js';
import type { SessionPayload } from './routes.js';
import type { MetadataDecider, SessionMetadata } from './session-metadata-store.js';
type Project = {
    path: string;
};
export declare const createExtensionSessionLinks: (deps: {
    dataDir: string | null | undefined;
    chatsRoot: string | null;
    readSession: (id: string) => Promise<{
        time: {
            archived?: number | null;
        };
        location?: {
            directory?: string;
        };
    } | null>;
    hasPendingMove: (id: string) => Promise<boolean>;
    readProjects: () => Promise<Project[]>;
    validateDirectoryPath: (directory: string) => Promise<DirectoryValidation>;
    registeredProjectPathFor: (directory: string, projects: Project[]) => Promise<string | null>;
    listWorktreeArchives: typeof listWorktreeArchives;
    resolvePrimaryWorktreeRoot: typeof resolvePrimaryWorktreeRoot;
    updateMetadata: (id: string, decide: MetadataDecider, directory: string) => Promise<{
        metadata: SessionMetadata | undefined;
    }>;
}) => (id: string, payload: SessionPayload) => Promise<{
    metadata: {
        [x: string]: unknown;
    } | undefined;
}>;
export {};
