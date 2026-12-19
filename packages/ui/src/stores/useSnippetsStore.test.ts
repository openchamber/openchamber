import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { Snippet } from '@/types/snippet';
import { configureRuntimeUrlResolver, getRuntimeUrlResolver, setRuntimeUrlResolver } from '@/lib/runtime-url';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useDirectoryStore } from './useDirectoryStore';
import { useSnippetsStore } from './useSnippetsStore';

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
  Date.now = originalNow;
  setRuntimeUrlResolver(originalResolver);
});

const listReads = () => requests.filter((request) => request.method === 'GET');
const expandCalls = () => requests.filter((request) => request.url.includes('/api/config/snippets/expand'));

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
});
