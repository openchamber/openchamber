import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { directoryEnvironment } from './test-support/directoryEnvironment';
import { switchRuntimeEndpoint } from '@/lib/runtime-switch';

const environment = directoryEnvironment({ home: '/workspace', fakeTimers: false });

import type { PluginEntry, PluginFile, RegistryResult } from './usePluginsStore';


const entry: PluginEntry = {
  id: 'config:user:plugin-a',
  spec: 'plugin-a',
  scope: 'user',
  kind: 'config',
  parsedKind: 'npm',
};

const file: PluginFile = {
  id: 'file:user:plugin.ts',
  fileName: 'plugin.ts',
  scope: 'user',
  kind: 'file',
};

const pluginListPayload = {
  entries: [entry],
  files: [file],
};

const okMutationPayload = {
  success: true,
  requiresReload: false,
  message: 'ok',
  reloadDelayMs: 800,
  reloadFailed: false,
};

const registryOk: RegistryResult = {
  kind: 'npm-ok',
  spec: 'plugin-a',
  name: 'plugin-a',
  currentVersion: null,
  latestVersion: '1.0.0',
  versions: ['1.0.0'],
  hasUpdate: false,
};

const jsonResponse = (body: unknown, init?: ResponseInit): Response =>
  new Response(JSON.stringify(body), {
    status: init?.status ?? 200,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });

type FetchCall = {
  input: RequestInfo | URL;
  init?: RequestInit;
};

const fetchCalls: FetchCall[] = [];
let queuedResponses: Response[] = [];

const handleFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  fetchCalls.push({ input, init });
  return queuedResponses.shift() ?? jsonResponse(pluginListPayload);
};
const fetchMock = mock(handleFetch);
environment.respond(async (url, init) => {
  if (url.pathname.startsWith('/api/config/plugins')) return fetchMock(`${url.pathname}${url.search}`, init);
  if (url.pathname === '/api/plugin') return Response.json({ data: [] });
  if (url.pathname === '/api/fs/home') return Response.json({ home: '/workspace', chatsRoot: '/workspace/chats' });
  if (url.pathname === '/api/location' || url.pathname === '/api/session') return Response.json({}, { status: 401 });
  throw new Error(`Unexpected request: ${url}`);
});
const { useProjectsStore } = await import('./useProjectsStore');
const { usePluginsStore } = await import('./usePluginsStore');
const selectProject = (path: string) => {
  useProjectsStore.setState({ projects: [{ id: path, path }], activeProjectId: path });
};

const queueFetchResponses = (responses: Response[]) => {
  queuedResponses = [...responses];
};

const resetStore = () => {
  usePluginsStore.setState({
    entries: [],
    loadedDirectory: undefined,
    loadedRuntimeKey: undefined,
    files: [],
    selectedId: null,
    isLoading: false,
    registryInfo: {},
    isLoadingRegistry: false,
    draft: null,
  });
};

const registryCalls = (): FetchCall[] => fetchCalls.filter((call) => String(call.input).includes('/api/config/plugins/registry'));

const registryParams = (callIndex = 0): URLSearchParams => (
  new URL(String(registryCalls()[callIndex]?.input), 'http://localhost').searchParams
);

const requestBody = (callIndex: number): unknown => {
  const init = fetchCalls[callIndex]?.init;
  return init?.body ? JSON.parse(String(init.body)) : undefined;
};

const flushPluginFollowUps = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};

describe('usePluginsStore', () => {
  beforeEach(() => {
    selectProject('/workspace/project');
    resetStore();
    fetchCalls.length = 0;
    queuedResponses = [];
  });

  test('loadPlugins calls config plugins endpoint once and populates entries/files', async () => {
    queueFetchResponses([jsonResponse(pluginListPayload), jsonResponse({ results: [registryOk] })]);

    const result = await usePluginsStore.getState().loadPlugins();
    await flushPluginFollowUps();

    expect(result).toBe(true);
    expect(fetchCalls).toHaveLength(2);
    expect(fetchCalls[0]?.input).toBe('/api/config/plugins?directory=%2Fworkspace%2Fproject');
    expect(usePluginsStore.getState().entries).toEqual([entry]);
    expect(usePluginsStore.getState().files).toEqual([file]);
    expect(usePluginsStore.getState().isLoading).toBe(false);
  });

  for (const status of [200, 500]) {
    test(`stale project response (${status}) cannot replace current catalog or loading state`, async () => {
      const pending = new Map<string, (response: Response) => void>();
      fetchMock.mockImplementation((input) => new Promise<Response>((resolve) => {
        pending.set(String(input), resolve);
      }));
      const finish = async (directory: string, response: Response) => {
        await environment.settle();
        const resolve = pending.get(`/api/config/plugins?directory=${encodeURIComponent(directory)}`);
        if (!resolve) throw new Error('Expected pending plugin request');
        resolve(response);
      };
      try {
        selectProject('/project-a');
        const first = usePluginsStore.getState().loadPlugins({ force: true });
        selectProject('/project-b');
        const second = usePluginsStore.getState().loadPlugins({ force: true });
        await finish('/project-a', jsonResponse(pluginListPayload, { status }));
        expect(await first).toBe(false);
        expect(usePluginsStore.getState().isLoading).toBe(true);
        await finish('/project-b', jsonResponse({ entries: [{ ...entry, spec: 'plugin-b' }], files: [] }));
        expect(await second).toBe(true);
        expect(usePluginsStore.getState().loadedDirectory).toBe('/project-b');
        expect(usePluginsStore.getState().entries[0]?.spec).toBe('plugin-b');
        expect(usePluginsStore.getState().isLoading).toBe(false);

        selectProject('/project-a');
        const late = usePluginsStore.getState().loadPlugins({ force: true });
        selectProject('/project-b');
        const current = usePluginsStore.getState().loadPlugins({ force: true });
        await finish('/project-b', jsonResponse({ entries: [{ ...entry, spec: 'current-b' }], files: [] }));
        expect(await current).toBe(true);
        await finish('/project-a', jsonResponse(pluginListPayload, { status }));
        expect(await late).toBe(false);
        expect(usePluginsStore.getState().loadedDirectory).toBe('/project-b');
        expect(usePluginsStore.getState().entries[0]?.spec).toBe('current-b');
        expect(usePluginsStore.getState().isLoading).toBe(false);
      } finally {
        fetchMock.mockImplementation(handleFetch);
      }
    });

  }

  test('runtime roundtrip with the same directory reloads the owning catalog within TTL', async () => {
    switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime-a.test' });
    try {
      queueFetchResponses([jsonResponse(pluginListPayload)]);
      await usePluginsStore.getState().loadPlugins({ force: true });
      expect(usePluginsStore.getState().loadedRuntimeKey).toBe('url:https://runtime-a.test');
      switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime-b.test' });
      queueFetchResponses([jsonResponse({ entries: [{ ...entry, spec: 'from-b' }], files: [] })]);
      await usePluginsStore.getState().loadPlugins({ force: true });
      expect(usePluginsStore.getState().loadedRuntimeKey).toBe('url:https://runtime-b.test');
      switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime-a.test' });
      queueFetchResponses([jsonResponse(pluginListPayload), jsonResponse({ results: [] })]);
      await usePluginsStore.getState().loadPlugins();
      await flushPluginFollowUps();
      expect(usePluginsStore.getState().loadedRuntimeKey).toBe('url:https://runtime-a.test');
      expect(usePluginsStore.getState().entries).toEqual([entry]);
      expect(fetchCalls).toHaveLength(4);
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: 'https://local.test' });
    }
  });

  test('second loadPlugins within TTL reuses cached store data', async () => {
    queueFetchResponses([jsonResponse(pluginListPayload), jsonResponse({ results: [registryOk] })]);

    await usePluginsStore.getState().loadPlugins();
    await usePluginsStore.getState().loadPlugins();
    await flushPluginFollowUps();

    expect(fetchCalls).toHaveLength(2);
  });

  test('force loadPlugins bypasses TTL cache', async () => {
    queueFetchResponses([jsonResponse(pluginListPayload), jsonResponse({ results: [registryOk] }), jsonResponse(pluginListPayload)]);

    await usePluginsStore.getState().loadPlugins();
    await usePluginsStore.getState().loadPlugins({ force: true });

    expect(fetchCalls).toHaveLength(3);
  });

  test('createEntry posts spec and scope in request body', async () => {
    queueFetchResponses([jsonResponse(okMutationPayload), jsonResponse(pluginListPayload)]);

    const result = await usePluginsStore.getState().createEntry({ spec: 'a', scope: 'user' });

    expect(result.ok).toBe(true);
    expect(fetchCalls[0]?.input).toBe('/api/config/plugins/entry?directory=%2Fworkspace%2Fproject');
    expect(fetchCalls[0]?.init?.method).toBe('POST');
    expect(requestBody(0)).toEqual({ spec: 'a', scope: 'user' });
  });

  test('createEntry includes options when provided', async () => {
    queueFetchResponses([jsonResponse(okMutationPayload), jsonResponse(pluginListPayload)]);

    await usePluginsStore.getState().createEntry({ spec: 'a', options: { enabled: true }, scope: 'project' });

    expect(requestBody(0)).toEqual({ spec: 'a', options: { enabled: true }, scope: 'project' });
  });

  test('updateEntry patches entry id path', async () => {
    queueFetchResponses([jsonResponse(okMutationPayload), jsonResponse(pluginListPayload)]);

    const result = await usePluginsStore.getState().updateEntry('entry-id', { spec: 'b' });

    expect(result.ok).toBe(true);
    expect(fetchCalls[0]?.input).toBe('/api/config/plugins/entry/entry-id?directory=%2Fworkspace%2Fproject');
    expect(fetchCalls[0]?.init?.method).toBe('PATCH');
    expect(requestBody(0)).toEqual({ spec: 'b' });
  });

  for (const [spec, savedSpec] of [
    ['plugin-a@2.0.0', 'plugin-a@2.0.0'],
    ['https://github.com/acme/plugin', 'git+https://github.com/acme/plugin'],
  ] as const) {
    test(`updateEntry keeps the entry selected when its id changes to ${savedSpec}`, async () => {
      const renamed: PluginEntry = { ...entry, id: `config:user:${savedSpec}`, spec: savedSpec };
      usePluginsStore.setState({ entries: [entry], selectedId: entry.id });
      queueFetchResponses([
        jsonResponse(okMutationPayload),
        jsonResponse({ entries: [renamed], files: [] }),
        jsonResponse({ results: [] }),
      ]);

      const result = await usePluginsStore.getState().updateEntry(entry.id, { spec });
      await environment.settle();

      expect(result.ok).toBe(true);
      expect(usePluginsStore.getState().selectedId).toBe(renamed.id);
    });
  }

  test('deleteEntry deletes entry id, invalidates cache, reloads, and clears selected id', async () => {
    queueFetchResponses([jsonResponse(pluginListPayload), jsonResponse({ results: [registryOk] }), jsonResponse(okMutationPayload), jsonResponse({ entries: [], files: [file] })]);
    await usePluginsStore.getState().loadPlugins();
    usePluginsStore.getState().setSelected(entry.id);

    const result = await usePluginsStore.getState().deleteEntry(entry.id);

    expect(result.ok).toBe(true);
    expect(fetchCalls[2]?.input).toBe(`/api/config/plugins/entry/${encodeURIComponent(entry.id)}?directory=%2Fworkspace%2Fproject`);
    expect(fetchCalls[2]?.init?.method).toBe('DELETE');
    expect(fetchCalls[3]?.input).toBe('/api/config/plugins?directory=%2Fworkspace%2Fproject');
    expect(usePluginsStore.getState().entries).toEqual([]);
    expect(usePluginsStore.getState().selectedId).toBeNull();
  });

  test('createFile posts file name, content, and scope', async () => {
    queueFetchResponses([jsonResponse(okMutationPayload), jsonResponse(pluginListPayload)]);

    const result = await usePluginsStore.getState().createFile({ fileName: 'plugin.ts', content: 'export {}', scope: 'user' });

    expect(result.ok).toBe(true);
    expect(fetchCalls[0]?.input).toBe('/api/config/plugins/file?directory=%2Fworkspace%2Fproject');
    expect(fetchCalls[0]?.init?.method).toBe('POST');
    expect(requestBody(0)).toEqual({ fileName: 'plugin.ts', content: 'export {}', scope: 'user' });
  });

  test('failed mutation returns ok false and leaves plugins unchanged', async () => {
    usePluginsStore.setState({ entries: [entry], files: [file] });
    queueFetchResponses([jsonResponse({ error: 'boom' }, { status: 500 })]);

    const result = await usePluginsStore.getState().createEntry({ spec: 'bad', scope: 'user' });

    expect(result).toEqual({ ok: false });
    expect(usePluginsStore.getState().entries).toEqual([entry]);
    expect(usePluginsStore.getState().files).toEqual([file]);
  });

  test('a spec the server refuses comes back as invalidSpec', async () => {
    queueFetchResponses([jsonResponse({ error: 'OpenCode cannot load plugin "x y"', code: 'UNLOADABLE_SPEC' }, { status: 400 })]);

    const result = await usePluginsStore.getState().createEntry({ spec: 'x y', scope: 'user' });

    expect(result).toEqual({ ok: false, invalidSpec: true });
  });

  test('getById returns entries and files by id', () => {
    usePluginsStore.setState({ entries: [entry], files: [file] });

    expect(usePluginsStore.getState().getById(entry.id)).toEqual(entry);
    expect(usePluginsStore.getState().getById(file.id)).toEqual(file);
  });

  test('readFile fetches plugin file content', async () => {
    queueFetchResponses([jsonResponse({ fileName: 'plugin.ts', scope: 'user', content: 'export {}' })]);

    const result = await usePluginsStore.getState().readFile(file.id);

    expect(fetchCalls[0]?.input).toBe(`/api/config/plugins/file/${encodeURIComponent(file.id)}?directory=%2Fworkspace%2Fproject`);
    expect(result).toEqual({ fileName: 'plugin.ts', scope: 'user', content: 'export {}' });
  });

  test('loadRegistryInfo derives specs from entries and stores registry results', async () => {
    usePluginsStore.setState({ entries: [{ ...entry, spec: 'foo@1' }] });
    queueFetchResponses([
      jsonResponse({
        results: [{ kind: 'npm-ok', spec: 'foo@1', name: 'foo', currentVersion: '1', latestVersion: '2', hasUpdate: true, versions: ['1', '2'] }],
      }),
    ]);

    await usePluginsStore.getState().loadRegistryInfo();

    expect(registryParams().getAll('spec')).toEqual(['foo@1']);
    expect(usePluginsStore.getState().registryInfo['foo@1']?.kind).toBe('npm-ok');
    expect(usePluginsStore.getState().isLoadingRegistry).toBe(false);
  });

  test('loadRegistryInfo asks for a path entry by its resolved path', async () => {
    const pathEntry: PluginEntry = {
      ...entry,
      id: 'config:user:relative',
      spec: '../plugins/memory',
      parsedKind: 'path',
      resolvedPath: '/workspace/plugins/memory',
    };
    usePluginsStore.setState({ entries: [pathEntry] });
    queueFetchResponses([
      jsonResponse({
        results: [{ kind: 'path-ok', spec: '/workspace/plugins/memory', absolutePath: '/workspace/plugins/memory' }],
      }),
    ]);

    await usePluginsStore.getState().loadRegistryInfo();

    expect(registryParams().getAll('spec')).toEqual(['/workspace/plugins/memory']);
    expect(usePluginsStore.getState().registryInfo['/workspace/plugins/memory']?.kind).toBe('path-ok');
  });

  test('loadRegistryInfo keeps a resolved path with punctuation in one parameter', async () => {
    const pathKey = '/workspace/plugins/name, with space';
    usePluginsStore.setState({
      entries: [{ ...entry, id: 'config:user:punctuated', spec: '../plugins/name, with space', parsedKind: 'path', resolvedPath: pathKey }],
    });
    queueFetchResponses([
      jsonResponse({ results: [{ kind: 'path-ok', spec: pathKey, absolutePath: pathKey }] }),
    ]);

    await usePluginsStore.getState().loadRegistryInfo();

    expect(registryParams().getAll('spec')).toEqual([pathKey]);
    expect(usePluginsStore.getState().registryInfo[pathKey]?.kind).toBe('path-ok');
  });

  test('loadRegistryInfo force adds refresh flag', async () => {
    queueFetchResponses([jsonResponse({ results: [] })]);

    await usePluginsStore.getState().loadRegistryInfo({ specs: ['foo@1'], force: true });

    expect(String(fetchCalls[0]?.input)).toContain('refresh=true');
  });

  test('loadRegistryInfo sends each explicit spec as its own parameter', async () => {
    queueFetchResponses([jsonResponse({ results: [] })]);

    await usePluginsStore.getState().loadRegistryInfo({ specs: ['x@1', 'y@2'] });

    expect(registryParams().getAll('spec')).toEqual(['x@1', 'y@2']);
  });

  test('loadRegistryInfo skips empty specs and clears loading flag', async () => {
    usePluginsStore.setState({ isLoadingRegistry: true });

    const result = await usePluginsStore.getState().loadRegistryInfo({ specs: [] });

    expect(result).toBe(true);
    expect(fetchCalls).toHaveLength(0);
    expect(usePluginsStore.getState().isLoadingRegistry).toBe(false);
  });

  test('loadRegistryInfo reports a failed request without clearing prior registry data', async () => {
    usePluginsStore.setState({ registryInfo: { [entry.spec]: registryOk } });
    queueFetchResponses([jsonResponse({ error: 'registry unavailable' }, { status: 500 })]);

    const result = await usePluginsStore.getState().loadRegistryInfo({ specs: [entry.spec] });

    expect(result).toBe(false);
    expect(usePluginsStore.getState().registryInfo).toEqual({ [entry.spec]: registryOk });
    expect(usePluginsStore.getState().isLoadingRegistry).toBe(false);
  });

  test('loadPlugins success triggers registry load without blocking result', async () => {
    queueFetchResponses([jsonResponse(pluginListPayload), jsonResponse({ results: [registryOk] })]);

    const result = await usePluginsStore.getState().loadPlugins();
    await flushPluginFollowUps();

    expect(result).toBe(true);
    expect(fetchCalls[0]?.input).toBe('/api/config/plugins?directory=%2Fworkspace%2Fproject');
    expect(registryCalls()).toHaveLength(1);
  });

  test('createEntry success refreshes registry for new spec with force', async () => {
    queueFetchResponses([jsonResponse(okMutationPayload), jsonResponse(pluginListPayload), jsonResponse({ results: [] })]);

    const result = await usePluginsStore.getState().createEntry({ spec: 'new-plugin@1', scope: 'user' });
    await flushPluginFollowUps();

    expect(result.ok).toBe(true);
    expect(registryCalls()).toHaveLength(1);
    expect(registryParams().getAll('spec')).toEqual(['new-plugin@1']);
    expect(registryParams().get('refresh')).toBe('true');
  });

  test('createEntry refreshes the new entry in its own scope', async () => {
    const spec = '../plugins/shared';
    const userEntry: PluginEntry = {
      ...entry,
      id: 'config:user:shared',
      spec,
      parsedKind: 'path',
      resolvedPath: '/config/plugins/shared',
      scope: 'user',
    };
    const projectEntry: PluginEntry = {
      ...entry,
      id: 'config:project:shared',
      spec,
      parsedKind: 'path',
      resolvedPath: '/project/.opencode/plugins/shared',
      scope: 'project',
    };
    usePluginsStore.setState({ entries: [userEntry] });
    queueFetchResponses([
      jsonResponse(okMutationPayload),
      jsonResponse({ entries: [userEntry, projectEntry], files: [] }),
      jsonResponse({ results: [{ kind: 'path-ok', spec: projectEntry.resolvedPath, absolutePath: projectEntry.resolvedPath }] }),
    ]);

    const result = await usePluginsStore.getState().createEntry({ spec, scope: 'project' });
    await flushPluginFollowUps();

    expect(result.ok).toBe(true);
    expect(registryParams().getAll('spec')).toEqual([projectEntry.resolvedPath]);
  });

  test('updateEntry success refreshes changed spec with force', async () => {
    usePluginsStore.setState({ entries: [entry] });
    queueFetchResponses([jsonResponse(okMutationPayload), jsonResponse(pluginListPayload), jsonResponse({ results: [] })]);

    const result = await usePluginsStore.getState().updateEntry(entry.id, { spec: 'plugin-b@2' });
    await flushPluginFollowUps();

    expect(result.ok).toBe(true);
    expect(registryCalls()).toHaveLength(1);
    expect(registryParams().getAll('spec')).toEqual(['plugin-b@2']);
    expect(registryParams().get('refresh')).toBe('true');
  });

  test('updateEntry refreshes the updated entry in its own scope', async () => {
    const nextSpec = './plugins/next';
    const projectEntry: PluginEntry = {
      ...entry,
      id: 'config:project:shared',
      spec: './plugins/shared',
      parsedKind: 'path',
      resolvedPath: '/project/.opencode/plugins/shared',
      scope: 'project',
    };
    const userEntry: PluginEntry = {
      ...entry,
      id: 'config:user:next',
      spec: nextSpec,
      parsedKind: 'path',
      resolvedPath: '/config/plugins/next',
      scope: 'user',
    };
    const updatedProjectEntry: PluginEntry = {
      ...projectEntry,
      spec: nextSpec,
      resolvedPath: '/project/.opencode/plugins/next',
    };
    usePluginsStore.setState({ entries: [projectEntry, userEntry] });
    queueFetchResponses([
      jsonResponse(okMutationPayload),
      jsonResponse({ entries: [userEntry, updatedProjectEntry], files: [] }),
      jsonResponse({ results: [{ kind: 'path-ok', spec: updatedProjectEntry.resolvedPath, absolutePath: updatedProjectEntry.resolvedPath }] }),
    ]);

    const result = await usePluginsStore.getState().updateEntry(projectEntry.id, { spec: nextSpec });
    await flushPluginFollowUps();

    expect(result.ok).toBe(true);
    expect(registryParams().getAll('spec')).toEqual([updatedProjectEntry.resolvedPath]);
  });

  test('updateEntry success refreshes existing spec when spec unchanged', async () => {
    usePluginsStore.setState({ entries: [entry] });
    queueFetchResponses([jsonResponse(okMutationPayload), jsonResponse(pluginListPayload), jsonResponse({ results: [] })]);

    const result = await usePluginsStore.getState().updateEntry(entry.id, { options: { enabled: true } });
    await flushPluginFollowUps();

    expect(result.ok).toBe(true);
    expect(registryParams().getAll('spec')).toEqual(['plugin-a']);
  });

  test('deleteEntry success removes deleted spec from registryInfo', async () => {
    usePluginsStore.setState({ entries: [entry], registryInfo: { [entry.spec]: registryOk } });
    queueFetchResponses([jsonResponse(okMutationPayload), jsonResponse({ entries: [], files: [] })]);

    const result = await usePluginsStore.getState().deleteEntry(entry.id);

    expect(result.ok).toBe(true);
    expect(usePluginsStore.getState().registryInfo[entry.spec]).toBe(undefined);
  });

  test('deleteEntry keeps a registry key a remaining entry still uses', async () => {
    const sharedPath = '/config/plugins/shared';
    const userEntry: PluginEntry = {
      ...entry,
      id: 'config:user:shared',
      spec: '../plugins/shared',
      parsedKind: 'path',
      resolvedPath: sharedPath,
      scope: 'user',
    };
    const projectEntry: PluginEntry = {
      ...entry,
      id: 'config:project:shared',
      spec: sharedPath,
      parsedKind: 'path',
      resolvedPath: sharedPath,
      scope: 'project',
    };
    usePluginsStore.setState({
      entries: [userEntry, projectEntry],
      registryInfo: {
        [sharedPath]: { kind: 'path-missing', spec: sharedPath, absolutePath: sharedPath },
      },
    });
    queueFetchResponses([jsonResponse(okMutationPayload), jsonResponse({ entries: [projectEntry], files: [] })]);

    const result = await usePluginsStore.getState().deleteEntry(userEntry.id);

    expect(result.ok).toBe(true);
    expect(usePluginsStore.getState().registryInfo[sharedPath]?.kind).toBe('path-missing');
  });

  test('updateToLatest updates npm-ok entry to latest version', async () => {
    usePluginsStore.setState({
      entries: [{ ...entry, id: 'X', spec: 'foo@1' }],
      registryInfo: {
        'foo@1': { kind: 'npm-ok', spec: 'foo@1', name: 'foo', currentVersion: '1', latestVersion: '2', versions: ['1', '2'], hasUpdate: true },
      },
    });
    queueFetchResponses([jsonResponse(okMutationPayload), jsonResponse(pluginListPayload), jsonResponse({ results: [] })]);

    const result = await usePluginsStore.getState().updateToLatest('X');

    expect(result.ok).toBe(true);
    expect(fetchCalls[0]?.input).toBe('/api/config/plugins/entry/X?directory=%2Fworkspace%2Fproject');
    expect(requestBody(0)).toEqual({ spec: 'foo@2' });
  });

  test('updateToLatest returns ok false when hasUpdate is false', async () => {
    usePluginsStore.setState({ entries: [entry], registryInfo: { [entry.spec]: registryOk } });

    const result = await usePluginsStore.getState().updateToLatest(entry.id);

    expect(result).toEqual({ ok: false });
    expect(fetchCalls).toHaveLength(0);
  });

  test('updateToLatest returns ok false for missing package registry result', async () => {
    usePluginsStore.setState({
      entries: [entry],
      registryInfo: { [entry.spec]: { kind: 'npm-missing-package', spec: entry.spec, name: entry.spec, error: 'missing' } },
    });

    const result = await usePluginsStore.getState().updateToLatest(entry.id);

    expect(result).toEqual({ ok: false });
    expect(fetchCalls).toHaveLength(0);
  });

  test('loadRegistryInfo chunks long spec lists into multiple registry requests', async () => {
    const entries = Array.from({ length: 50 }, (_, index): PluginEntry => ({
      ...entry,
      id: `config:user:plugin-${index}`,
      spec: `plugin-${index}-${'x'.repeat(20)}@1.0.0`,
    }));
    usePluginsStore.setState({ entries });
    queueFetchResponses([jsonResponse({ results: [] }), jsonResponse({ results: [] })]);

    await usePluginsStore.getState().loadRegistryInfo();

    expect(registryCalls()).toHaveLength(2);
  });
});
