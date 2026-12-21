import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { Snippet } from '@/types/snippet';
import { configureRuntimeUrlResolver, getRuntimeUrlResolver, setRuntimeUrlResolver } from '@/lib/runtime-url';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useDirectoryStore } from './useDirectoryStore';
import { getSettingsSnippetsStore, selectSnippetsForDirectory, useSnippetsStore } from './useSnippetsStore';

const originalResolver = getRuntimeUrlResolver();
const originalFetch = globalThis.fetch;
const originalNow = Date.now;

const snippet = (name: string): Snippet => ({
  name,
  content: `${name} body`,
  aliases: [],
  filePath: `/snippets/${name}.md`,
  source: 'global',
});

type Handler = (request: Request) => Promise<Response> | Response;
let requests: Request[] = [];
let handle: Handler = () => Response.json([]);

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => { resolve = next; });
  return { promise, resolve };
};

beforeEach(() => {
  configureRuntimeUrlResolver({ apiBaseUrl: 'https://snippets.example' });
  requests = [];
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    requests.push(request);
    return handle(request);
  };
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  useSessionUIStore.setState({ currentSessionDirectory: null });
  useSnippetsStore.getState().resetForRuntimeSwitch();
  Date.now = originalNow;
  setRuntimeUrlResolver(originalResolver);
});

const listReads = () => requests.filter((request) => request.method === 'GET');
const expandCalls = () => requests.filter((request) => request.url.includes('/api/config/snippets/expand'));

const settleRequests = async () => {
  for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
};

describe('snippet registry', () => {
  test('rules out an expansion only while the loaded list is fresh', async () => {
    useDirectoryStore.setState({ currentDirectory: '/repo-ttl' });
    const start = originalNow();
    Date.now = () => start;
    handle = (request) => (
      request.url.includes('/expand')
        ? Response.json({ text: 'release body' })
        : Response.json([snippet('deploy')])
    );
    expect(await useSnippetsStore.getState().loadSnippets()).toBe(true);

    // Fresh list without the token: no round trip.
    expect(await useSnippetsStore.getState().expandText('fix #42')).toBe('fix #42');
    expect(expandCalls()).toHaveLength(0);

    // Before: the list counted as complete forever, so a snippet added on disk
    // afterwards was never expanded. Past the load cache the server decides.
    Date.now = () => start + 6_000;
    expect(await useSnippetsStore.getState().expandText('#release')).toBe('release body');
    expect(expandCalls()).toHaveLength(1);
  });

  test('a change does not reuse a load started before it', async () => {
    useDirectoryStore.setState({ currentDirectory: '/repo-generation' });
    const staleRead = deferred<Response>();
    let reads = 0;
    handle = (request) => {
      if (request.method === 'POST') return Response.json({ ok: true });
      reads += 1;
      // The first read started before the change; it answers last, with the old list.
      return reads === 1 ? staleRead.promise : Response.json([snippet('deploy')]);
    };

    const earlyLoad = useSnippetsStore.getState().loadSnippets();
    expect(await useSnippetsStore.getState().createSnippet('deploy', 'deploy body')).toEqual({ ok: true });
    expect(listReads()).toHaveLength(2);
    expect(useSnippetsStore.getState().snippets.map((item) => item.name)).toEqual(['deploy']);

    staleRead.resolve(Response.json([]));
    expect(await earlyLoad).toBe(true);
    // Before: the create awaited the early read and published its empty list.
    expect(useSnippetsStore.getState().snippets.map((item) => item.name)).toEqual(['deploy']);
    expect(useSnippetsStore.getState().isLoading).toBe(false);
  });

  const names = () => useSnippetsStore.getState().snippets.map((item) => item.name);

  test('a server switch drops the list and the reads of the previous server', async () => {
    useDirectoryStore.setState({ currentDirectory: '/repo-switch' });
    const localRead = deferred<Response>();
    handle = (request) => (request.url.startsWith('https://remote.example') ? Response.json([snippet('remote')]) : localRead.promise);
    useSnippetsStore.setState({ snippets: [snippet('local')] });

    const earlyLoad = useSnippetsStore.getState().loadSnippets();
    configureRuntimeUrlResolver({ apiBaseUrl: 'https://remote.example' });
    useSnippetsStore.getState().resetForRuntimeSwitch();
    expect(names()).toEqual([]);

    expect(await useSnippetsStore.getState().loadSnippets()).toBe(true);
    localRead.resolve(Response.json([snippet('local')]));
    await earlyLoad;
    expect(names()).toEqual(['remote']);
  });

  test('a chat on a paired machine lists and expands the snippets of that machine', async () => {
    const machine = '/nodes/f0f00f5875a1/home/dev/app';
    const localRead = deferred<Response>();
    handle = (request) => {
      if (new URL(request.url).searchParams.get('directory') !== machine) return localRead.promise;
      return request.url.includes('/expand') ? Response.json({ text: 'machine body' }) : Response.json([snippet('machine')]);
    };
    useDirectoryStore.setState({ currentDirectory: '/repo-local' });
    const earlyLoad = useSnippetsStore.getState().loadSnippets();

    useSessionUIStore.setState({ currentSessionDirectory: machine });
    expect(await useSnippetsStore.getState().loadSnippets()).toBe(true);
    localRead.resolve(Response.json([snippet('local')]));
    await earlyLoad;
    expect(names()).toEqual(['machine']);
    expect(await useSnippetsStore.getState().expandText('#machine')).toBe('machine body');
  });

  test('a machine that does not answer never shows the list of another one', async () => {
    useDirectoryStore.setState({ currentDirectory: '/repo-offline' });
    handle = () => Response.json([snippet('local')]);
    expect(await useSnippetsStore.getState().loadSnippets()).toBe(true);

    useSessionUIStore.setState({ currentSessionDirectory: '/nodes/f0f00f5875a1/home/dev/app' });
    handle = () => new Response(null, { status: 502 });
    expect(await useSnippetsStore.getState().loadSnippets()).toBe(false);
    expect(names()).toEqual([]);
  });

  test('a rename moves the open snippet to its new name', async () => {
    useDirectoryStore.setState({ currentDirectory: '/repo-rename' });
    useSnippetsStore.setState({ snippets: [snippet('old-name')], selectedSnippetName: 'old-name' });
    handle = (request) => (
      request.method === 'PATCH'
        ? Response.json({ success: true, snippet: snippet('new-name') })
        : Response.json([snippet('new-name')])
    );

    expect(await useSnippetsStore.getState().updateSnippet('old-name', { name: 'new-name' })).toEqual({ ok: true });
    expect(useSnippetsStore.getState().selectedSnippetName).toBe('new-name');
  });

  test('a new snippet under a taken name leaves the existing one alone', async () => {
    useDirectoryStore.setState({ currentDirectory: '/repo-taken' });
    handle = (request) => (
      request.method === 'POST'
        ? Response.json({ error: 'Snippet "deploy" already exists' }, { status: 409 })
        : Response.json([snippet('deploy')])
    );

    expect(await useSnippetsStore.getState().createSnippet('deploy', 'other body')).toEqual({ ok: false, reason: 'taken' });
    // Before: a 409 fell through to a PATCH that overwrote the existing snippet.
    expect(requests.filter((request) => request.method === 'PATCH')).toHaveLength(0);
  });
  test('a stale load from directory A never publishes after switching to directory B even without a second load', async () => {
    useDirectoryStore.setState({ currentDirectory: '/repo-a' });
    const dirARead = deferred<Response>();
    handle = () => dirARead.promise;

    const loadA = useSnippetsStore.getState().loadSnippets();
    useDirectoryStore.setState({ currentDirectory: '/repo-b' });

    dirARead.resolve(Response.json([snippet('from-a')]));
    expect(await loadA).toBe(false);
    expect(names()).toEqual([]);
    expect(listReads()).toHaveLength(1);
  });

  test('a failed read for project B clears stale snippets from project A', async () => {
    useDirectoryStore.setState({ currentDirectory: '/repo-a' });
    handle = () => Response.json([snippet('from-a')]);
    expect(await useSnippetsStore.getState().loadSnippets()).toBe(true);
    expect(names()).toEqual(['from-a']);

    useDirectoryStore.setState({ currentDirectory: '/repo-b' });
    handle = () => new Response(null, { status: 500 });
    expect(await useSnippetsStore.getState().loadSnippets()).toBe(false);
    expect(names()).toEqual([]);
  });

  test('a write that outlives its server reports stale and refreshes nothing on the new one', async () => {
    const { switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
    const pending = deferred<void>();
    handle = async (request) => {
      if (request.method === 'GET') return Response.json([snippet('new-owner')]);
      await pending.promise;
      return Response.json({ success: true, snippet: snippet('a') });
    };
    try {
      switchRuntimeEndpoint({ apiBaseUrl: 'https://server-a.example', runtimeKey: 'host:server-a' });
      const { createSnippet, updateSnippet, deleteSnippet } = useSnippetsStore.getState();
      const writes = [createSnippet('a', 'body'), updateSnippet('a', { content: 'next' }), deleteSnippet('a')] as const;
      await settleRequests();
      expect(requests.filter((request) => request.method !== 'GET' && request.url.includes('/api/config/snippets/'))).toHaveLength(3);

      switchRuntimeEndpoint({ apiBaseUrl: 'https://server-b.example', runtimeKey: 'host:server-b' });
      pending.resolve();
      expect(await Promise.all(writes)).toEqual([{ ok: false, reason: 'stale' }, { ok: false, reason: 'stale' }, 'stale']);
      expect(listReads().filter((request) => request.url.includes('/api/config/snippets'))).toHaveLength(0);
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: 'url:default' });
    }
  });

  test('a save that outlives its chat succeeds without touching the list of the next chat', async () => {
    useDirectoryStore.setState({ currentDirectory: '/repo-b' });
    handle = () => Response.json([snippet('shared')]);
    await useSnippetsStore.getState().loadSnippets();

    useDirectoryStore.setState({ currentDirectory: '/repo-a' });
    const pending = deferred<Response>();
    handle = (request) => (request.method === 'PATCH' ? pending.promise : Response.json([snippet('shared')]));
    const update = useSnippetsStore.getState().updateSnippet('shared', { content: 'from A' });
    useDirectoryStore.setState({ currentDirectory: '/repo-b' });
    pending.resolve(Response.json({ snippet: { ...snippet('shared'), content: 'from A' } }));

    expect(await update).toEqual({ ok: true });
    expect(useSnippetsStore.getState().snippets.map((item) => item.content)).toEqual(['shared body']);
  });

  for (const write of ['update', 'delete'] as const) {
    test(`a list, a send and a preview started before ${write} never return the old snippet`, async () => {
      useDirectoryStore.setState({ currentDirectory: '/repo-overtaken' });
      const oldList = deferred<Response>();
      const oldBodies = [deferred<Response>(), deferred<Response>()];
      let written = false;
      let expansions = 0;
      const newText = write === 'update' ? 'new body' : '#deploy';
      handle = (request) => {
        if (request.method === 'PATCH' || request.method === 'DELETE') {
          written = true;
          return Response.json({ success: true });
        }
        if (request.url.includes('/expand')) return written ? Response.json({ text: newText }) : oldBodies[expansions++]!.promise;
        if (!written) return oldList.promise;
        // The refresh after the write fails, so only the overtaken read could mark the list fresh.
        return new Response(null, { status: 500 });
      };
      const store = useSnippetsStore.getState();
      const list = store.loadSnippets();
      const sent = store.expandText('#deploy');
      const preview = store.previewSnippet('#deploy');
      await settleRequests();
      expect(expansions).toBe(2);

      if (write === 'update') await store.updateSnippet('deploy', { content: 'new body' });
      else await store.deleteSnippet('deploy');
      oldList.resolve(Response.json([]));
      for (const body of oldBodies) body.resolve(Response.json({ text: 'old body' }));

      expect(await list).toBe(false);
      expect([await sent, await preview]).toEqual([newText, newText]);
      const before = expandCalls().length;
      expect(await store.expandText('#deploy')).toBe(newText);
      expect(expandCalls()).toHaveLength(before + 1);
    });
  }

  test('explicit directory isolates pinned side-chat snippets and expansion from the main chat', async () => {
    const dirA = '/repo-main';
    const dirB = '/nodes/f0f00f5875a1/home/dev/side';
    useDirectoryStore.setState({ currentDirectory: dirA });
    handle = (request) => {
      const dir = new URL(request.url).searchParams.get('directory');
      if (request.url.includes('/expand')) {
        return Response.json({ text: dir === dirB ? 'side expanded' : 'main expanded' });
      }
      return Response.json(dir === dirB ? [snippet('side-only')] : [snippet('main-only')]);
    };

    expect(await useSnippetsStore.getState().loadSnippets()).toBe(true);
    expect(names()).toEqual(['main-only']);

    // Side chat expands #side-only against dirB without being fooled by dirA's fresh cache.
    expect(await useSnippetsStore.getState().expandText('#side-only', dirB)).toBe('side expanded');
    expect(await useSnippetsStore.getState().loadSnippets(dirB)).toBe(true);
    // Main chat's flat snippets list is untouched by loading dirB.
    expect(names()).toEqual(['main-only']);
  });

  test('explicit pinned load joining an in-flight default load still resolves after main chat switches away', async () => {
    const dirA = '/repo-a';
    const dirB = '/repo-b';
    const readA = deferred<Response>();
    useDirectoryStore.setState({ currentDirectory: dirA });
    handle = () => readA.promise;

    const mainLoad = useSnippetsStore.getState().loadSnippets();
    const pinnedLoad = useSnippetsStore.getState().loadSnippets(dirA);

    useDirectoryStore.setState({ currentDirectory: dirB });
    readA.resolve(Response.json([snippet('from-a')]));

    expect(await pinnedLoad).toBe(true);
    expect(await mainLoad).toBe(false);
    expect(selectSnippetsForDirectory(useSnippetsStore.getState(), dirA).map((s) => s.name)).toEqual(['from-a']);
    expect(names()).toEqual([]);
  });

  test('explicit pinned cache hit does not clear isLoading for an in-flight main chat load', async () => {
    const dirA = '/repo-a';
    const dirB = '/repo-b';
    const readB = deferred<Response>();
    handle = (request) => {
      const dir = new URL(request.url).searchParams.get('directory');
      if (dir === dirA) return Response.json([snippet('from-a')]);
      return readB.promise;
    };

    expect(await useSnippetsStore.getState().loadSnippets(dirA)).toBe(true);
    useDirectoryStore.setState({ currentDirectory: dirB });
    const mainLoadB = useSnippetsStore.getState().loadSnippets();
    expect(useSnippetsStore.getState().isLoading).toBe(true);

    // Cache hit for pinned dirA must not clear main chat's loading spinner for dirB.
    expect(await useSnippetsStore.getState().loadSnippets(dirA)).toBe(true);
    expect(useSnippetsStore.getState().isLoading).toBe(true);

    readB.resolve(Response.json([snippet('from-b')]));
    expect(await mainLoadB).toBe(true);
    expect(useSnippetsStore.getState().isLoading).toBe(false);
  });
  test('abandoned default load clears isLoading when no newer default load is in flight', async () => {
    useDirectoryStore.setState({ currentDirectory: '/repo-a' });
    const readA = deferred<Response>();
    handle = () => readA.promise;

    const loadA = useSnippetsStore.getState().loadSnippets();
    expect(useSnippetsStore.getState().isLoading).toBe(true);

    useDirectoryStore.setState({ currentDirectory: '/repo-b' });
    readA.resolve(Response.json([snippet('from-a')]));
    expect(await loadA).toBe(false);
    expect(useSnippetsStore.getState().isLoading).toBe(false);
  });
});

test('the composer list follows its chat directory and a Settings write retires it', async () => {
  useDirectoryStore.setState({ currentDirectory: '/repo-composer' });
  handle = () => Response.json([snippet('deploy')]);
  await useSnippetsStore.getState().loadSnippets('/repo-composer');
  expect(selectSnippetsForDirectory(useSnippetsStore.getState(), '/repo-other')).toEqual([]);
  expect(await getSettingsSnippetsStore().getState().createSnippet('release', 'body')).toEqual({ ok: true });

  handle = () => Response.json({ text: 'release body' });
  expect(await useSnippetsStore.getState().expandText('#release', '/repo-composer')).toBe('release body');
});
