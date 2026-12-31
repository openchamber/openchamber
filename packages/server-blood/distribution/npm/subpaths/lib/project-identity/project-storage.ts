import fsPromises from 'node:fs/promises';
import path from 'node:path';
import { createAgentMemoryRuntime } from '../agent-memory/runtime.js';
import { createProjectContextRuntime } from '../project-context/runtime.js';
import { createProjectConfigRuntime } from '../projects/project-config.js';
import { createNodeProjectIdentityRuntime } from './index.js';
import type * as API from '../../../contracts/lib/project-identity/project-storage.js';

export const composeProjectStorage: typeof API.composeProjectStorage = ({
  dataDir, projectsDirPath, onContextChanged, adoptEnvironment,
}) => {
  const projectIdentityRuntime = createNodeProjectIdentityRuntime({
    registryFilePath: path.join(dataDir, 'project-identities.json'), projectsDirPath,
    adopters: [
      ({ projectId, source, target }) => projectConfigRuntime.adoptPersonalSetup({
        projectID: projectId, sourceStorageID: source, targetStorageID: target,
      }),
      ({ projectId, source, target }) => projectContextRuntime.adoptProjectContext(source, target, projectId),
      ({ source, target }) => agentMemoryRuntime.adoptProjectMemory(source, target),
      ({ source, target }) => adoptEnvironment(source, target),
    ],
  });
  const storageIdOf = (id: string) => projectIdentityRuntime.storageIdOf(id);
  const projectIdsSharingStorage = (id: string) => {
    const ids = projectIdentityRuntime.projectIdsWithIdentity(storageIdOf(id));
    return ids.includes(id) ? ids : [id, ...ids];
  };
  const common = { fsPromises, path, projectsDirPath, storageIdOf };
  const projectConfigRuntime = createProjectConfigRuntime({
    ...common, switchNotesTodosStorage: (id, change) => projectContextRuntime.switchNotesTodosStorage(id, change),
  });
  const projectContextRuntime = createProjectContextRuntime({
    ...common, resolveSharedPlansDir: id => projectConfigRuntime.resolveSharedPlansDir(id),
    resolveNotesTodosFile: id => projectConfigRuntime.resolveNotesTodosFile(id),
    onChanged: id => projectIdsSharingStorage(id).forEach(onContextChanged),
    isStorageShared: id => projectIdsSharingStorage(id).length > 1,
  });
  const agentMemoryRuntime = createAgentMemoryRuntime({ ...common, userConfigRoot: dataDir });
  return {
    projectIdentityRuntime, projectConfigRuntime, projectContextRuntime, agentMemoryRuntime, storageIdOf, projectIdsSharingStorage,
    async startProjectIdentities(readProjects) {
      try {
        await projectIdentityRuntime.load();
        await projectIdentityRuntime.reconcile(await readProjects());
      } catch (error) {
        console.warn('[project-identity] Startup reconciliation failed:', error instanceof Error ? error.message : error);
      }
    },
  };
};
