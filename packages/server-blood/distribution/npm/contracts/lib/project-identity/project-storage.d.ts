import { createProjectConfigRuntime } from '../projects/project-config.js';
import { createProjectContextRuntime } from '../project-context/runtime.js';
import { createAgentMemoryRuntime } from '../agent-memory/runtime.js';
import type { IdentityProject, ProjectIdentityRuntime } from './runtime.js';
interface ProjectStorage {
    projectIdentityRuntime: ProjectIdentityRuntime;
    projectConfigRuntime: ReturnType<typeof createProjectConfigRuntime>;
    projectContextRuntime: ReturnType<typeof createProjectContextRuntime>;
    agentMemoryRuntime: ReturnType<typeof createAgentMemoryRuntime>;
    storageIdOf: (projectId: string) => string;
    projectIdsSharingStorage: (projectId: string) => string[];
    startProjectIdentities: (readProjects: () => Promise<IdentityProject[]>) => Promise<void>;
}
export declare const composeProjectStorage: ({ dataDir, projectsDirPath, onContextChanged, adoptEnvironment }: {
    dataDir: string;
    projectsDirPath: string;
    onContextChanged: (projectId: string) => void;
    adoptEnvironment: (source: string, target: string) => Promise<void>;
}) => ProjectStorage;
export {};
