import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { gitIdentityIdOf } from '../../project-identity/identity.js';
import { createAgentMemoryRuntime } from '../../agent-memory/runtime.js';
import { createProjectContextRuntime } from '../../project-context/runtime.js';
import { createProjectIdentityRuntime } from '../../project-identity/runtime.js';
import { createProjectConfigRuntime } from '../../projects/project-config.js';
import { projectConfigFileStemOf } from '../../projects/project-id.js';
import { createSyncEngine } from '../engine.js';
import { nodeCompression } from '../compression.js';
import type { SyncAdapter } from '../contracts.js';
import type { AccountSyncServices } from '../adapters/services.js';
import { createHttpSyncTransport } from '../transport.js';
import { startFakeSyncServer } from './fake-sync-server.js';
import { createTestKeys, newSharedKeyring } from './test-keys.js';

export const projectScope = gitIdentityIdOf('github.com/example/knowledge', '');
export const otherScope = gitIdentityIdOf('github.com/example/other', '');
export const globalMemory = { scope: 'global' } as const;
export const taskInput = {
  name: 'Report',
  schedule: { kind: 'daily', times: ['23:00'], timezone: 'UTC' },
  execution: { prompt: 'Summarize changes', useDefaults: true },
};

const makeMachine = (root: string, name: string) => {
  const homeDir = path.join(root, name);
  const projectsDirPath = path.join(homeDir, 'projects');
  const project = `path_${name}`;
  const projectFolder = path.join(homeDir, 'checkout');
  const deviceId = `device_knowledge_${name}_0000`;
  const dataDir = path.join(homeDir, 'data');
  let repoMode = false;
  let localOnly = false;
  const projectIdentityRuntime = createProjectIdentityRuntime({
    fsPromises, path, projectsDirPath, registryFilePath: path.join(homeDir, 'project-identities.json'),
    probe: async (directory) => ({
      status: 'resolved', gitConfig: null,
      identity: localOnly ? { kind: 'path', id: project }
        : path.basename(directory).startsWith('other-') ? { kind: 'git', id: otherScope, remote: { name: 'origin', url: 'github.com/example/other' }, subpath: '' }
          : { kind: 'git', id: projectScope, remote: { name: 'origin', url: 'github.com/example/knowledge' }, subpath: '' },
    }),
    adopters: [], storageStemOf: projectConfigFileStemOf, statGitConfig: async () => null,
  });
  const { storageIdOf } = projectIdentityRuntime;
  const projectContextRuntime = createProjectContextRuntime({
    fsPromises, path, projectsDirPath, storageIdOf,
    resolveNotesTodosFile: async () => repoMode ? path.join(projectFolder, '.openchamber', 'notes-todos.json') : null,
  });
  const projectConfigRuntime = createProjectConfigRuntime({ fsPromises, path, projectsDirPath, storageIdOf });
  const agentMemoryRuntime = createAgentMemoryRuntime({ fsPromises, path, projectsDirPath, userConfigRoot: homeDir, storageIdOf });
  const cancelledPrompts: string[] = [];
  const scheduledTasksRuntime: AccountSyncServices['scheduledTasksRuntime'] = {
    syncProject: (id) => projectConfigRuntime.listScheduledTasks(id), syncAllProjects: async () => {},
    cancelWaitingPrompt: async (_project, taskId) => { cancelledPrompts.push(String(taskId)); },
  };
  return {
    homeDir, project, projectFolder, deviceId, dataDir, projectIdentityRuntime, projectContextRuntime, projectConfigRuntime, agentMemoryRuntime, cancelledPrompts,
    scheduledTasksRuntime,
    attach: (pathOnly = false) => {
      localOnly = pathOnly;
      return projectIdentityRuntime.reconcile([{ id: project, path: projectFolder }]);
    },
    repoMode: (enabled: boolean) => { repoMode = enabled; },
  };
};
export type KnowledgeMachine = ReturnType<typeof makeMachine>;

export const knowledgePair = async (factory: (machine: KnowledgeMachine) => SyncAdapter[], attachB = true, now = Date.now) => {
  const root = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'oc-sync-knowledge-'));
  const server = await startFakeSyncServer();
  const shared = newSharedKeyring();
  const make = async (name: string, attached: boolean) => {
    const machine = makeMachine(root, name);
    if (attached) await machine.attach();
    const adapters = factory(machine);
    const token = server.addDevice(machine.deviceId);
    const beforeApply = new Map<string, () => Promise<void>>();
    const startEngine = (baseUrl: string) => createSyncEngine({
      dataDir: machine.dataDir, keys: createTestKeys(machine.deviceId, shared), adapters, now,
      transport: createHttpSyncTransport({ baseUrl, token: async () => token }),
      compression: nodeCompression, policy: () => ({ accountSync: true, accountSyncSecrets: false }), kindEnabled: () => true,
      checkpoint: async (point, namespace) => {
        const hook = point === 'apply-journaled' ? namespace : point;
        const action = beforeApply.get(hook);
        beforeApply.delete(hook);
        await action?.();
      },
    });
    const engine = startEngine(server.url);
    const adapter = (namespace: string) => {
      const found = adapters.find((entry) => entry.namespace === namespace);
      if (!found) throw new Error(`Unknown adapter ${namespace}`);
      return found;
    };
    const restart = (offline = false) => startEngine(offline ? 'http://127.0.0.1:9' : server.url);
    return { ...machine, adapter, engine, beforeApply, restart };
  };
  const stop = async () => {
    await server.close();
    await fsPromises.rm(root, { recursive: true, force: true });
  };
  try {
    const a = await make('a', true);
    const b = await make('b', attachB);
    return { a, b, server, shared, stop };
  } catch (error) {
    await stop();
    throw error;
  }
};
