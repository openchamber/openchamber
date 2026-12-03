import { afterEach, beforeEach, describe, expect, jest, spyOn, test } from 'bun:test';
import type { Project } from '@/lib/opencode/model';
import { opencodeClient } from '@/lib/opencode/client';
import type { CatalogKind } from '@/lib/opencode/events';
import { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { recordDirectoryRequest } from '@/lib/directoryRequests';
import { useSpacesStore } from '@/lib/spaces/spaces-store';
import { useAgentsStore } from '@/stores/useAgentsStore';
import { useConfigStore } from '@/stores/useConfigStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useCommandsStore } from '@/stores/useCommandsStore';
import { useSkillsStore } from '@/stores/useSkillsStore';
import { useSkillsCatalogStore } from '@/stores/useSkillsCatalogStore';
import { useMcpConfigStore } from '@/stores/useMcpConfigStore';
import { usePluginsStore } from '@/stores/usePluginsStore';
import { ChildStoreManager } from './child-store';
import { useGlobalSyncStore } from './global-sync-store';
import { createEventRoutingIndex, handleEvent } from './sync-context';
import { emitConfigCatalogInvalidated, subscribeToConfigCatalogInvalidation } from './sync-refs';

const originalListAgents = opencodeClient.listAgents;
const originalListProjects = opencodeClient.listProjects;
const originalAgentLoad = useAgentsStore.getState().loadAgents;
const originalConfigLoad = useConfigStore.getState().loadAgents;
const originalConfigDirectory = useConfigStore.getState().activeDirectoryKey;
const originalRuntime = getRuntimeKey();
const originalBase = getRuntimeApiBaseUrl();
// The coalescing window in sync-catalog-refresh.ts.
const CATALOG_RELOAD_DEBOUNCE_MS = 250;
let childStores: ChildStoreManager;
let agentLoads: Array<string | null | undefined> = [];
let sdkReads: Array<string | null | undefined> = [];

const project = (id: string): Project => ({ id, worktree: `/workspace/${id}`, time: { created: 1, updated: 1 }, sandboxes: [] });
const deferred = <T>() => {
  let resolvePromise: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => { resolvePromise = resolve; });
  return { promise, resolve: resolvePromise };
};

beforeEach(() => {
  agentLoads = [];
  sdkReads = [];
  childStores = new ChildStoreManager();
  childStores.ensureChild('/workspace/project', { bootstrap: false });
  childStores.ensureChild('/workspace/unrelated', { bootstrap: false });
  recordDirectoryRequest('/workspace/project');
  useProjectsStore.setState({ projects: [{ id: 'ambient', path: '/workspace/ambient' }], activeProjectId: 'ambient' });
  useAgentsStore.setState({ loadAgents: async (directory) => { agentLoads.push(directory); return true; } });
  useConfigStore.setState({ loadAgents: async () => true, activeDirectoryKey: '/workspace/ambient' });
  opencodeClient.listAgents = async (directory) => { sdkReads.push(directory); return []; };
  useGlobalSyncStore.getState().actions.reset();
});

afterEach(() => {
  opencodeClient.listAgents = originalListAgents;
  opencodeClient.listProjects = originalListProjects;
  useAgentsStore.setState({ loadAgents: originalAgentLoad });
  useConfigStore.setState({ loadAgents: originalConfigLoad, activeDirectoryKey: originalConfigDirectory });
  switchRuntimeEndpoint({ apiBaseUrl: originalBase, runtimeKey: originalRuntime });
  childStores.disposeAll();
});

describe('catalog refresh routing', () => {
  test('one config burst refreshes each Settings resource once per affected directory', () => {
    const config = spyOn(opencodeClient, 'getConfig').mockResolvedValue({});
    const providers = spyOn(useConfigStore.getState(), 'loadProviders').mockResolvedValue(undefined);
    const commands = spyOn(useCommandsStore.getState(), 'loadCommands').mockResolvedValue(true);
    const skills = spyOn(useSkillsStore.getState(), 'loadSkills').mockResolvedValue(true);
    const catalog = spyOn(useSkillsCatalogStore.getState(), 'loadCatalog').mockResolvedValue(true);
    const mcp = spyOn(useMcpConfigStore.getState(), 'loadMcpConfigs').mockResolvedValue(true);
    const plugins = spyOn(usePluginsStore.getState(), 'loadPlugins').mockResolvedValue(true);
    const spies = [config, providers, commands, skills, catalog, mcp, plugins];
    const settingsDirectory = '/workspace/settings-only';
    const invalidations: string[] = [];
    const unsubscribeSettings = subscribeToConfigCatalogInvalidation(settingsDirectory, () => invalidations.push(settingsDirectory));
    const unsubscribeUnrelated = subscribeToConfigCatalogInvalidation('/workspace/unrelated', () => invalidations.push('/workspace/unrelated'));
    jest.useFakeTimers();
    try {
      const handleCatalog = (directory: string, kind: CatalogKind) =>
        handleEvent(directory, { type: 'catalog.updated', properties: { kind } }, childStores, createEventRoutingIndex(), getRuntimeKey());
      for (const kind of ['config', 'agent', 'provider', 'model', 'plugin', 'skill', 'command'] as const) {
        handleCatalog('/workspace/project', kind);
      }
      recordDirectoryRequest(settingsDirectory);
      handleCatalog(settingsDirectory, 'config');
      handleCatalog(settingsDirectory, 'config');
      jest.advanceTimersByTime(CATALOG_RELOAD_DEBOUNCE_MS);
      const affected = ['/workspace/ambient', '/workspace/project', settingsDirectory];
      expect(agentLoads.sort()).toEqual(affected);
      expect(commands.mock.calls.map(([directory]) => directory).sort()).toEqual(affected);
      expect(providers.mock.calls.map(([options]) => options?.directory).sort()).toEqual(affected);
      for (const resource of [config, skills, catalog, mcp, plugins]) expect(resource).toHaveBeenCalledTimes(1);
      expect(invalidations).toEqual([settingsDirectory]);
    } finally {
      unsubscribeSettings();
      unsubscribeUnrelated();
      jest.useRealTimers();
      for (const spy of spies) spy.mockRestore();
    }
  });

  test('a config event reaches a Settings list whose directory is spelled differently', () => {
    const calls: string[] = [];
    const unsubscribe = subscribeToConfigCatalogInvalidation('C:/repo', () => calls.push('repo'));
    try {
      emitConfigCatalogInvalidated(new Set(['c:\\repo\\']));
      expect(calls).toEqual(['repo']);
    } finally {
      unsubscribe();
    }
  });

  test('an open-directory event refreshes its Settings list without reading unrelated locations', () => {
    jest.useFakeTimers();
    try {
      handleEvent('/workspace/project', { type: 'catalog.updated', properties: { kind: 'agent' } }, childStores, createEventRoutingIndex(), getRuntimeKey());
      jest.advanceTimersByTime(CATALOG_RELOAD_DEBOUNCE_MS);
      expect(agentLoads).toContain('/workspace/project');
      expect(agentLoads).not.toContain('/workspace/unrelated');
      expect(sdkReads).toEqual([]);
    } finally {
      jest.useRealTimers();
    }
  });

  test('a directory this app never opened is not re-read after a catalog event', () => {
    const config = spyOn(opencodeClient, 'getConfig').mockResolvedValue({});
    const commands = spyOn(useCommandsStore.getState(), 'loadCommands').mockResolvedValue(true);
    const providers = spyOn(useConfigStore.getState(), 'loadProviders').mockResolvedValue(undefined);
    childStores.ensureChild('/workspace/never-opened', { bootstrap: false });
    jest.useFakeTimers();
    try {
      handleEvent('/workspace/never-opened', { type: 'catalog.updated', properties: { kind: 'config' } }, childStores, createEventRoutingIndex(), getRuntimeKey());
      jest.advanceTimersByTime(CATALOG_RELOAD_DEBOUNCE_MS);
      expect(agentLoads).not.toContain('/workspace/never-opened');
      expect(commands.mock.calls.map(([directory]) => directory)).not.toContain('/workspace/never-opened');
      expect(providers.mock.calls.map(([options]) => options?.directory)).not.toContain('/workspace/never-opened');
      expect(config.mock.calls.map(([directory]) => directory)).not.toContain('/workspace/never-opened');
    } finally {
      jest.useRealTimers();
      for (const spy of [config, commands, providers]) spy.mockRestore();
    }
  });

  test('a directory opened in this app is re-read after a catalog event', () => {
    const config = spyOn(opencodeClient, 'getConfig').mockResolvedValue({});
    jest.useFakeTimers();
    try {
      handleEvent('/workspace/project', { type: 'catalog.updated', properties: { kind: 'config' } }, childStores, createEventRoutingIndex(), getRuntimeKey());
      jest.advanceTimersByTime(CATALOG_RELOAD_DEBOUNCE_MS);
      expect(agentLoads).toContain('/workspace/project');
      expect(config.mock.calls.map(([directory]) => directory)).toContain('/workspace/project');
    } finally {
      jest.useRealTimers();
      config.mockRestore();
    }
  });

  test('a space whose host project was opened is re-read after its catalog event', () => {
    const space = '0123456789ab';
    const spaceDirectory = `/spaces/${space}/project`;
    const previous = useSpacesStore.getState().spaces;
    useSpacesStore.setState({ spaces: new Map([[space, { id: space, name: 'quick-falcon', state: 'complete', projectDirectory: '/workspace/project', directory: spaceDirectory }]]) });
    jest.useFakeTimers();
    try {
      handleEvent(spaceDirectory, { type: 'catalog.updated', properties: { kind: 'agent' } }, childStores, createEventRoutingIndex(), getRuntimeKey());
      jest.advanceTimersByTime(CATALOG_RELOAD_DEBOUNCE_MS);
      expect(agentLoads).toContain(spaceDirectory);
    } finally {
      jest.useRealTimers();
      useSpacesStore.setState({ spaces: previous });
    }
  });

  test('a directory opened on another server counts as never opened after a switch', () => {
    switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime-b.test', runtimeKey: 'runtime-b' });
    jest.useFakeTimers();
    try {
      handleEvent('/workspace/project', { type: 'catalog.updated', properties: { kind: 'agent' } }, childStores, createEventRoutingIndex(), getRuntimeKey());
      jest.advanceTimersByTime(CATALOG_RELOAD_DEBOUNCE_MS);
      expect(agentLoads).not.toContain('/workspace/project');
    } finally {
      jest.useRealTimers();
    }
  });

  test('a queued catalog batch is discarded after a runtime switch', () => {
    jest.useFakeTimers();
    try {
      handleEvent('/workspace/project', { type: 'catalog.updated', properties: { kind: 'agent' } }, childStores, createEventRoutingIndex(), getRuntimeKey());
      switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime-b.test', runtimeKey: 'runtime-b' });
      jest.advanceTimersByTime(CATALOG_RELOAD_DEBOUNCE_MS);
      expect(agentLoads).toEqual([]);
      expect(sdkReads).toEqual([]);
    } finally {
      jest.useRealTimers();
    }
  });

  test('a project catalog response cannot publish after its runtime changes', async () => {
    const response = deferred<Project[]>();
    const started = deferred<void>();
    const retained = [project('runtime-b')];
    opencodeClient.listProjects = () => { started.resolve(); return response.promise; };
    useGlobalSyncStore.getState().actions.set({ projects: retained });
    handleEvent('global', { type: 'catalog.updated', properties: { kind: 'project' } }, childStores, createEventRoutingIndex(), getRuntimeKey());
    await started.promise;
    switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime-b.test', runtimeKey: 'runtime-b' });
    response.resolve([project('runtime-a')]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(useGlobalSyncStore.getState().projects).toBe(retained);
  });

  test('a reconnected SDK rejects an older project response even when the runtime key stays the same', async () => {
    const response = deferred<Project[]>();
    const started = deferred<void>();
    const retained = [project('current-runtime')];
    opencodeClient.listProjects = () => { started.resolve(); return response.promise; };
    useGlobalSyncStore.getState().actions.set({ projects: retained });
    handleEvent('global', { type: 'catalog.updated', properties: { kind: 'project' } }, childStores, createEventRoutingIndex(), getRuntimeKey());
    await started.promise;
    opencodeClient.reconnectToRuntimeBaseUrl();
    response.resolve([project('obsolete-sdk')]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(useGlobalSyncStore.getState().projects).toBe(retained);
  });
});
