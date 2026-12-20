import fsPromises from 'node:fs/promises';
import path from 'node:path';
import { createProjectConfigRuntime } from '../projects/project-config.js';
import { createProjectContextRuntime } from '../project-context/runtime.js';
import { createAgentMemoryRuntime } from '../agent-memory/runtime.js';
import { createNodeProjectIdentityRuntime } from './index.js';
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

export const composeProjectStorage = ({ dataDir, projectsDirPath, onContextChanged, adoptEnvironment }: {
  dataDir: string;
  projectsDirPath: string;
  onContextChanged: (projectId: string) => void;
  adoptEnvironment: (source: string, target: string) => Promise<void>;
}): ProjectStorage => {
  const projectIdentityRuntime = createNodeProjectIdentityRuntime({
    registryFilePath: path.join(dataDir, 'project-identities.json'),
    projectsDirPath,
    adopters: [
      ({ projectId, source, target }) => projectConfigRuntime.adoptPersonalSetup({ projectID: projectId, sourceStorageID: source, targetStorageID: target }),
      ({ projectId, source, target }) => projectContextRuntime.adoptProjectContext(source, target, projectId),
      ({ source, target }) => agentMemoryRuntime.adoptProjectMemory(source, target),
      ({ source, target }) => adoptEnvironment(source, target),
    ],
  });
  const storageIdOf = (projectId: string) => projectIdentityRuntime.storageIdOf(projectId);
  const projectIdsSharingStorage = (projectId: string) => {
    const sharing = projectIdentityRuntime.projectIdsWithIdentity(storageIdOf(projectId));
    return sharing.includes(projectId) ? sharing : [projectId, ...sharing];
  };

  const projectConfigRuntime = createProjectConfigRuntime({
    fsPromises,
    path,
    projectsDirPath,
    switchNotesTodosStorage: (projectId, change) => projectContextRuntime.switchNotesTodosStorage(projectId, change),
    storageIdOf,
  });
  const projectContextRuntime = createProjectContextRuntime({
    fsPromises,
    path,
    projectsDirPath,
    resolveSharedPlansDir: (projectId) => projectConfigRuntime.resolveSharedPlansDir(projectId),
    resolveNotesTodosFile: (projectId) => projectConfigRuntime.resolveNotesTodosFile(projectId),
    onChanged: (projectId) => projectIdsSharingStorage(projectId).forEach(onContextChanged),
    storageIdOf,
    isStorageShared: (projectId) => projectIdsSharingStorage(projectId).length > 1,
  });
  const agentMemoryRuntime = createAgentMemoryRuntime({ fsPromises, path, projectsDirPath, userConfigRoot: dataDir, storageIdOf });

  const startProjectIdentities = async (readProjects: () => Promise<IdentityProject[]>) => {
    try {
      await projectIdentityRuntime.load();
      await projectIdentityRuntime.reconcile(await readProjects());
    } catch (error) {
      console.warn('[project-identity] Startup reconciliation failed:', error instanceof Error ? error.message : error);
    }
  };

  return {
    projectIdentityRuntime, projectConfigRuntime, projectContextRuntime, agentMemoryRuntime,
    storageIdOf, projectIdsSharingStorage, startProjectIdentities,
  };
};
