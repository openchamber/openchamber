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
  useSnippetsStore.getState().resetForRuntimeSwitch();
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

  test('a stale create, update, or delete after a runtime or directory switch returns stale and never refreshes the new owner', async () => {
    useDirectoryStore.setState({ currentDirectory: '/repo-a' });
    const pendingCreate = deferred<Response>();
    const pendingUpdate = deferred<Response>();
    const pendingDelete = deferred<Response>();
    handle = (request) => {
      if (request.method === 'POST') return pendingCreate.promise;
      if (request.method === 'PATCH') return pendingUpdate.promise;
      if (request.method === 'DELETE') return pendingDelete.promise;
      return Response.json([snippet('new-owner')]);
    };

    const createPromise = useSnippetsStore.getState().createSnippet('a', 'body');
    const updatePromise = useSnippetsStore.getState().updateSnippet('a', { content: 'next' });
    const deletePromise = useSnippetsStore.getState().deleteSnippet('a');

    useDirectoryStore.setState({ currentDirectory: '/repo-b' });
    pendingCreate.resolve(Response.json({ ok: true }));
    pendingUpdate.resolve(Response.json({ success: true, snippet: snippet('a') }));
    pendingDelete.resolve(Response.json({ success: true }));

    expect(await createPromise).toEqual({ ok: false, reason: 'stale' });
    expect(await updatePromise).toEqual({ ok: false, reason: 'stale' });
    expect(await deletePromise).toBe('stale');
    expect(listReads()).toHaveLength(0);
  });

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

  test('worktree sessions resolve project snippets from their registered project checkout root', async () => {
    const { useProjectsStore } = await import('./useProjectsStore');
    const priorProjects = useProjectsStore.getState().projects;
    const priorWorktrees = useSessionUIStore.getState().availableWorktreesByProject;
    try {
      useProjectsStore.setState({ projects: [{ id: 'p1', path: '/repo-root', addedAt: 1 }] });
      useSessionUIStore.setState({
        currentSessionDirectory: '/worktrees/feat-1',
        availableWorktreesByProject: new Map([
          ['/repo-root', [{ path: '/worktrees/feat-1', projectDirectory: '/repo-root', branch: 'feat-1', label: 'feat-1' }]],
        ]),
      });
      handle = async (request) => {
        const dir = new URL(request.url).searchParams.get('directory');
        if (request.url.includes('/expand')) {
          const body: { text: string } = await request.json();
          return Response.json({ text: dir === '/repo-root' ? body.text.replace('#proj-snip', 'root snippet body') : body.text });
        }
        return Response.json(dir === '/repo-root' ? [{ ...snippet('proj-snip'), source: 'project' }] : []);
      };

      expect(await useSnippetsStore.getState().loadSnippets()).toBe(true);
      expect(names()).toEqual(['proj-snip']);
      expect(await useSnippetsStore.getState().expandText('#proj-snip')).toBe('proj-snip body');
    } finally {
      useProjectsStore.setState({ projects: priorProjects });
      useSessionUIStore.setState({ availableWorktreesByProject: priorWorktrees });
    }
  });
  test('paired machine worktree sessions resolve project snippets on that machine without leaking to local projects', async () => {
    const { useNodesStore } = await import('@/lib/locations/nodes-store');
    const priorNodes = useNodesStore.getState();
    const nodeId = 'f0f00f5875a1';
    const projectDir = `/nodes/${nodeId}/home/dev/app`;
    const worktreeDir = `/nodes/${nodeId}/home/dev/.worktrees/feat-remote`;
    try {
      useNodesStore.getState().applyMarks([{
        id: nodeId,
        name: 'Remote Box',
        serverId: null,
        state: 'complete',
        conflicts: 0,
        reach: 'online',
        route: 'direct',
        slots: null,
        projectsKnown: true,
        projects: [{
          directory: projectDir,
          path: '/home/dev/app',
          name: 'app',
          identity: null,
          hubProjectDirectory: null,
          hubProjectDirectories: [],
          worktrees: [worktreeDir],
          chosenWorktrees: [],
        }],
      }]);
      handle = async (request) => {
        const dir = new URL(request.url).searchParams.get('directory');
        if (request.url.includes('/expand')) {
          const body: { text: string } = await request.json();
          return Response.json({ text: dir === projectDir ? body.text.replace('#remote-proj', 'remote root snippet') : body.text });
        }
        return Response.json(dir === projectDir ? [{ ...snippet('remote-proj'), source: 'project' }] : []);
      };

      expect(await useSnippetsStore.getState().loadSnippets(worktreeDir)).toBe(true);
      expect(await useSnippetsStore.getState().expandText('#remote-proj', worktreeDir)).toBe('remote-proj body');
    } finally {
      useNodesStore.setState(priorNodes);
    }
  });
  test('worktree sessions merge worktree-only, root-only, overridden, and global snippets for list and expansion', async () => {
    const { useProjectsStore } = await import('./useProjectsStore');
    const priorProjects = useProjectsStore.getState().projects;
    const priorWorktrees = useSessionUIStore.getState().availableWorktreesByProject;
    try {
      useProjectsStore.setState({ projects: [{ id: 'p1', path: '/repo-root', addedAt: 1 }] });
      useSessionUIStore.setState({
        currentSessionDirectory: '/worktrees/feat-1',
        availableWorktreesByProject: new Map([
          ['/repo-root', [{ path: '/worktrees/feat-1', projectDirectory: '/repo-root', branch: 'feat-1', label: 'feat-1' }]],
        ]),
      });
      handle = async (request) => {
        const dir = new URL(request.url).searchParams.get('directory');
        if (request.url.includes('/expand')) {
          const body: { text: string } = await request.json();
          let text = body.text;
          if (dir === '/worktrees/feat-1') {
            text = text.replace(/#wt-only/g, 'WT_ONLY').replace(/#shared/g, 'WT_SHARED');
          } else if (dir === '/repo-root') {
            text = text.replace(/#root-only/g, 'ROOT_ONLY').replace(/#shared/g, 'ROOT_SHARED');
          }
          return Response.json({ text });
        }
        if (dir === '/worktrees/feat-1') {
          return Response.json([
            { ...snippet('wt-only'), content: 'WT_ONLY', source: 'project', filePath: '/worktrees/feat-1/.opencode/snippets/wt-only.md' },
            { ...snippet('shared'), content: 'WT_SHARED', source: 'project', filePath: '/worktrees/feat-1/.opencode/snippets/shared.md' },
            snippet('global-snip'),
          ]);
        }
        if (dir === '/repo-root') {
          return Response.json([
            { ...snippet('root-only'), content: 'ROOT_ONLY', source: 'project', filePath: '/repo-root/.opencode/snippets/root-only.md' },
            { ...snippet('shared'), content: 'root shared', source: 'project', filePath: '/repo-root/.opencode/snippets/shared.md' },
            snippet('global-snip'),
          ]);
        }
        return Response.json([]);
      };

      expect(await useSnippetsStore.getState().loadSnippets()).toBe(true);
      expect(names()).toEqual(['global-snip', 'root-only', 'shared', 'wt-only']);
      expect(useSnippetsStore.getState().snippets.find((item) => item.name === 'shared')?.content).toBe('WT_SHARED');
      expect(await useSnippetsStore.getState().expandText('#wt-only #root-only #shared')).toBe('WT_ONLY ROOT_ONLY WT_SHARED');
    } finally {
      useProjectsStore.setState({ projects: priorProjects });
      useSessionUIStore.setState({ availableWorktreesByProject: priorWorktrees });
    }
  });

  test('explicit pinned load joining an in-flight default load still resolves after main chat switches away', async () => {
    const { selectSnippetsForDirectory } = await import('./useSnippetsStore');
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
  test('worktree precedence puts worktree project > root project > global, handles root expand failure, and chains root -> worktree expansion', async () => {
    const { useProjectsStore } = await import('./useProjectsStore');
    const priorProjects = useProjectsStore.getState().projects;
    const priorWorktrees = useSessionUIStore.getState().availableWorktreesByProject;
    let failRootExpand = false;
    try {
      useProjectsStore.setState({ projects: [{ id: 'p1', path: '/repo-root', addedAt: 1 }] });
      useSessionUIStore.setState({
        currentSessionDirectory: '/worktrees/feat-1',
        availableWorktreesByProject: new Map([
          ['/repo-root', [{ path: '/worktrees/feat-1', projectDirectory: '/repo-root', branch: 'feat-1', label: 'feat-1' }]],
        ]),
      });
      handle = async (request) => {
        const dir = new URL(request.url).searchParams.get('directory');
        if (request.url.includes('/expand')) {
          const body: { text: string } = await request.json();
          if (dir === '/repo-root') {
            if (failRootExpand) return new Response(null, { status: 500 });
            return Response.json({ text: body.text.replace(/#root-chains/g, 'ROOT -> #wt-target') });
          }
          return Response.json({ text: body.text.replace(/#wt-target/g, 'WT_TARGET').replace(/#wt-ok/g, 'WT_OK') });
        }
        if (dir === '/worktrees/feat-1') {
          return Response.json([
            { ...snippet('wt-target'), content: 'WT_TARGET', source: 'project', filePath: '/worktrees/feat-1/.opencode/snippets/wt-target.md' },
            // Global snippet with the same name as a project-root snippet must NOT mask the project-root snippet.
            { ...snippet('deploy'), content: 'global deploy', source: 'global', filePath: '/global/deploy.md' },
          ]);
        }
        if (dir === '/repo-root') {
          return Response.json([
            { ...snippet('deploy'), content: 'root project deploy', source: 'project', filePath: '/repo-root/.opencode/snippets/deploy.md' },
            { ...snippet('root-chains'), content: 'ROOT -> #wt-target', source: 'project', filePath: '/repo-root/.opencode/snippets/root-chains.md' },
          ]);
        }
        return Response.json([]);
      };

      expect(await useSnippetsStore.getState().loadSnippets()).toBe(true);
      expect(useSnippetsStore.getState().snippets.find((item) => item.name === 'deploy')).toMatchObject({
        content: 'root project deploy',
        source: 'project',
      });

      // Chained expansion: root snippet expands to reference #wt-target, which expands in follow-up worktree pass.
      expect(await useSnippetsStore.getState().expandText('#root-chains')).toBe('ROOT -> WT_TARGET');

      // Root expansion failure preserves the successful worktree expansion instead of throwing.
      failRootExpand = true;
      expect(await useSnippetsStore.getState().expandText('#wt-target #unknown')).toBe('WT_TARGET #unknown');
    } finally {
      useProjectsStore.setState({ projects: priorProjects });
      useSessionUIStore.setState({ availableWorktreesByProject: priorWorktrees });
    }
  });

  test('updateSnippet and deleteSnippet route to the snippet owning directory in a merged worktree+root list', async () => {
    const { useProjectsStore } = await import('./useProjectsStore');
    const priorProjects = useProjectsStore.getState().projects;
    const priorWorktrees = useSessionUIStore.getState().availableWorktreesByProject;
    const mutationDirs: Array<{ method: string; dir: string | null }> = [];
    try {
      useProjectsStore.setState({ projects: [{ id: 'p1', path: '/repo-root', addedAt: 1 }] });
      useSessionUIStore.setState({
        currentSessionDirectory: '/worktrees/feat-1',
        availableWorktreesByProject: new Map([
          ['/repo-root', [{ path: '/worktrees/feat-1', projectDirectory: '/repo-root', branch: 'feat-1', label: 'feat-1' }]],
        ]),
      });
      handle = (request) => {
        const dir = new URL(request.url).searchParams.get('directory');
        if (request.method === 'PATCH' || request.method === 'DELETE') {
          mutationDirs.push({ method: request.method, dir });
          return Response.json({ success: true, snippet: { ...snippet('root-only'), source: 'project' } });
        }
        if (dir === '/repo-root') return Response.json([{ ...snippet('root-only'), source: 'project' }]);
        return Response.json([]);
      };

      expect(await useSnippetsStore.getState().loadSnippets()).toBe(true);
      expect(await useSnippetsStore.getState().updateSnippet('root-only', { content: 'updated' })).toEqual({ ok: true });
      expect(await useSnippetsStore.getState().deleteSnippet('root-only')).toBe('deleted');
      expect(mutationDirs).toEqual([
        { method: 'PATCH', dir: '/repo-root' },
        { method: 'DELETE', dir: '/repo-root' },
      ]);
    } finally {
      useProjectsStore.setState({ projects: priorProjects });
      useSessionUIStore.setState({ availableWorktreesByProject: priorWorktrees });
    }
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
  test('worktree expansion and preview follow worktree project > root project > global and resolve alias collisions', async () => {
    const { useProjectsStore } = await import('./useProjectsStore');
    const priorProjects = useProjectsStore.getState().projects;
    const priorWorktrees = useSessionUIStore.getState().availableWorktreesByProject;
    try {
      useProjectsStore.setState({ projects: [{ id: 'p1', path: '/repo-root', addedAt: 1 }] });
      useSessionUIStore.setState({
        currentSessionDirectory: '/worktrees/feat-1',
        availableWorktreesByProject: new Map([
          ['/repo-root', [{ path: '/worktrees/feat-1', projectDirectory: '/repo-root', branch: 'feat-1', label: 'feat-1' }]],
        ]),
      });
      handle = (request) => {
        const dir = new URL(request.url).searchParams.get('directory');
        if (dir === '/worktrees/feat-1') {
          return Response.json([
            { ...snippet('wt'), content: 'WT BODY', source: 'project', filePath: '/worktrees/feat-1/.opencode/snippets/wt.md' },
            { ...snippet('other'), content: 'WT ALIAS OWNER', aliases: ['aliasroot', '-bad', 'good-alias'], source: 'project', filePath: '/worktrees/feat-1/.opencode/snippets/other.md' },
            { ...snippet('deploy'), content: 'GLOBAL DEPLOY', source: 'global', filePath: '/global/deploy.md' },
          ]);
        }
        if (dir === '/repo-root') {
          return Response.json([
            { ...snippet('deploy'), content: 'ROOT BODY', source: 'project', filePath: '/repo-root/.opencode/snippets/deploy.md' },
            { ...snippet('root-uses-wt'), content: 'ROOT -> #wt', source: 'project', filePath: '/repo-root/.opencode/snippets/root-uses-wt.md' },
            { ...snippet('aliasroot'), content: 'ROOT CANONICAL', source: 'project', filePath: '/repo-root/.opencode/snippets/aliasroot.md' },
            { ...snippet('wt'), content: 'GLOBAL WT', source: 'global', filePath: '/global/wt.md' },
          ]);
        }
        return Response.json([]);
      };

      expect(await useSnippetsStore.getState().loadSnippets()).toBe(true);
      // Canonical names are reserved before aliases (matching server): root canonical `aliasroot` is preserved.
      expect(names()).toEqual(['aliasroot', 'deploy', 'other', 'root-uses-wt', 'wt']);
      // Colliding alias `aliasroot` and invalid alias `-bad` are stripped from `other`, keeping valid `good-alias`.
      expect(useSnippetsStore.getState().snippets.find((item) => item.name === 'other')?.aliases).toEqual(['good-alias']);
      // (a) Global `deploy` does not mask root project `deploy`.
      expect(await useSnippetsStore.getState().expandText('#deploy')).toBe('ROOT BODY');
      // (b) Root snippet referencing `#wt` expands worktree project `wt` over global `wt`.
      expect(await useSnippetsStore.getState().expandText('#root-uses-wt')).toBe('ROOT -> WT BODY');
      // Canonical `aliasroot` wins over `other`'s colliding alias; valid alias expands `other`; invalid `-bad` is ignored.
      expect(await useSnippetsStore.getState().expandText('#aliasroot')).toBe('ROOT CANONICAL');
      expect(await useSnippetsStore.getState().expandText('#good-alias')).toBe('WT ALIAS OWNER');
      expect(await useSnippetsStore.getState().expandText('#-bad')).toBe('#-bad');
      // previewSnippet uses the same worktree > root > global resolution.
      expect(await useSnippetsStore.getState().previewSnippet('#deploy + #root-uses-wt')).toBe('ROOT BODY + ROOT -> WT BODY');
    } finally {
      useProjectsStore.setState({ projects: priorProjects });
      useSessionUIStore.setState({ availableWorktreesByProject: priorWorktrees });
    }
  });

  test('updating a global snippet to project scope from a worktree routes PATCH to the project checkout root', async () => {
    const { useProjectsStore } = await import('./useProjectsStore');
    const priorProjects = useProjectsStore.getState().projects;
    const priorWorktrees = useSessionUIStore.getState().availableWorktreesByProject;
    const patchDirs: Array<string | null> = [];
    try {
      useProjectsStore.setState({ projects: [{ id: 'p1', path: '/repo-root', addedAt: 1 }] });
      useSessionUIStore.setState({
        currentSessionDirectory: '/worktrees/feat-1',
        availableWorktreesByProject: new Map([
          ['/repo-root', [{ path: '/worktrees/feat-1', projectDirectory: '/repo-root', branch: 'feat-1', label: 'feat-1' }]],
        ]),
      });
      handle = (request) => {
        const dir = new URL(request.url).searchParams.get('directory');
        if (request.method === 'PATCH') {
          patchDirs.push(dir);
          return Response.json({ success: true, snippet: { ...snippet('promote-me'), source: 'project' } });
        }
        return Response.json([snippet('promote-me')]);
      };

      expect(await useSnippetsStore.getState().loadSnippets()).toBe(true);
      expect(await useSnippetsStore.getState().updateSnippet('promote-me', { scope: 'project' })).toEqual({ ok: true });
      expect(patchDirs).toEqual(['/repo-root']);
    } finally {
      useProjectsStore.setState({ projects: priorProjects });
      useSessionUIStore.setState({ availableWorktreesByProject: priorWorktrees });
    }
  });
});
