import type { RepositoryRemote } from '../projects/repository-identity.js';
export interface NodeProject {
    projectId?: string;
    directory: string;
    name: string;
    icon?: string;
    color?: string;
    identity: string | null;
    identityUnread: boolean;
    prefix?: string;
    defaultBranch: string | null;
    worktreesUnread?: boolean;
    worktrees: {
        directory: string;
        branch: string | null;
        title?: string;
        pinnedAt?: number;
        pinList?: string;
    }[];
}
export interface NodeProjectsDependencies {
    readProjects: () => Promise<{
        id?: string;
        path: string;
        label: string | null;
        icon?: string;
        color?: string;
    }[]>;
    readRemotes: (directory: string) => Promise<RepositoryRemote[]>;
    readPrefix: (directory: string) => Promise<string | undefined>;
    readDefaultBranch: (directory: string) => Promise<string | null>;
    readWorktrees: (directory: string) => Promise<{
        path: string;
        branch: string;
        title?: string;
        pinnedAt?: number;
        pinList?: string;
    }[]>;
}
export declare function createNodeProjectsReader(dependencies: NodeProjectsDependencies): () => Promise<NodeProject[]>;
