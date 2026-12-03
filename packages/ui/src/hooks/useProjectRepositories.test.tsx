import React from 'react';
import { afterEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import type { GitStatus } from '@/lib/api/types';

type Answer = GitStatus | { error: string; code?: string } | 'never';
type StatusRead = { directory: string; mode: 'full' | 'light' };
type ServerState = { nested: string[]; gate: Promise<void> | null; discoveryFails: boolean };

const status = (branch: string, paths: string[] = []): GitStatus => ({
  current: branch, tracking: null, ahead: 0, behind: 0, isClean: paths.length === 0,
  files: paths.map((path) => ({ path, index: ' ', working_dir: path.endsWith('/') ? '?' : 'M' })),
});

// The server behind `fetch`: repository discovery, the repository probe and
// both status routes, answering from `answers` and recording every status read.
// A `never` answer stays open until the test ends, so no request outlives it.
// A read for another test's root, still on its way when that test ended, is
// refused at once: it must not wait behind answers this test holds back.
const createServer = (root: string) => {
  const answers = new Map<string, Answer>();
  const reads: StatusRead[] = [];
  const watchers = new Set<() => void>();
  const state: ServerState = { nested: [], gate: null, discoveryFails: false };
  const requests: string[] = [];
  let close = () => {};
  const closed = new Promise<void>((resolve) => { close = resolve; });

  const entryOf = (directory: string, mode: StatusRead['mode'], answer: Answer | undefined) => {
    if (answer === 'never') return null;
    if (answer === undefined) return { directory, error: 'No such repository on this server', code: null };
    if ('error' in answer) return { directory, error: answer.error, code: answer.code ?? null };
    return { directory, isGitRepository: true, status: mode === 'full' ? { ...answer, diffStats: { staged: {}, working: {} } } : answer };
  };

  const respond = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    const body: { directories?: string[]; mode?: string } = init?.body ? JSON.parse(String(init.body)) : {};
    requests.push(url.pathname);
    for (const watcher of [...watchers]) watcher();
    if (url.pathname === '/api/fs/git-dirs') {
      if (state.discoveryFails) return Response.json({ error: 'Access to directory denied' }, { status: 403 });
      return Response.json({ repositories: state.nested.map((path) => ({ path })), complete: true });
    }
    if (url.pathname === '/api/git/projects') {
      return Response.json({ projects: (body.directories ?? []).map((directory) => ({ directory, isGitRepository: answers.has(directory) })) });
    }
    const batch = url.pathname === '/api/git/status/batch';
    if (!batch && url.pathname !== '/api/git/status') return Response.json({});

    const directories = batch ? body.directories ?? [] : [url.searchParams.get('directory') ?? ''];
    if (!directories.every((directory) => directory === root || directory.startsWith(`${root}/`))) {
      return Response.json({ error: 'Another test asked' }, { status: 500 });
    }
    const mode = (batch ? body.mode : url.searchParams.get('mode')) === 'light' ? 'light' : 'full';
    const entries = directories.map((directory) => entryOf(directory, mode, answers.get(directory)));
    for (const directory of directories) reads.push({ directory, mode });
    for (const watcher of [...watchers]) watcher();
    if (state.gate) await state.gate;

    if (!batch) {
      const [entry] = entries;
      if (!entry) await closed;
      if (!entry) return Response.json({ error: 'The server went away' }, { status: 500 });
      return 'status' in entry ? Response.json(entry.status) : Response.json({ error: entry.error, code: entry.code }, { status: 500 });
    }
    const lines = entries.flatMap((entry) => (entry ? [`${JSON.stringify(entry)}\n`] : []));
    return new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        for (const line of lines) controller.enqueue(new TextEncoder().encode(line));
        if (lines.length === entries.length) controller.close();
        else void closed.then(() => controller.close());
      },
    }), { headers: { 'content-type': 'application/x-ndjson' } });
  };

  const untilReads = (settled: (reads: StatusRead[], requests: string[]) => boolean) => new Promise<void>((resolve) => {
    const check = () => {
      if (!settled(reads, requests)) return;
      watchers.delete(check);
      resolve();
    };
    watchers.add(check);
    check();
  });

  return { answers, reads, requests, state, respond, untilReads, close };
};

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const mount = async (root: string, prepare: (server: ReturnType<typeof createServer>) => void) => {
  const dom = new Window({ url: 'http://localhost' });
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location,
    localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node,
    Event: dom.Event, CustomEvent: dom.CustomEvent, IS_REACT_ACT_ENVIRONMENT: false,
  };
  // The DOM globals stay after the test: React finishes an unmount in a later
  // task, which still reads `window`.
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const server = createServer(root);
  prepare(server);
  // The stand-in stays installed after the test, so a read that is still on
  // its way is answered here and never reaches the network.
  globalThis.fetch = Object.assign(server.respond, globalThis.fetch);
  cleanups.push(server.close);

  const { createRoot } = await import('react-dom/client');
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../../web/src/api/index');
  const { useGitStore } = await import('@/stores/useGitStore');
  const { getRuntimeKey } = await import('@/lib/runtime-switch');
  const { sessionEvents } = await import('@/lib/sessionEvents');
  const { useProjectRepositories } = await import('./useProjectRepositories');

  useGitStore.getState().resetForRuntimeSwitch(getRuntimeKey());

  type Model = ReturnType<typeof useProjectRepositories>;
  const renders: Model[] = [];
  const renderWatchers = new Set<() => void>();
  const visibilityWatchers = new Set<(visible: boolean) => void>();
  function Harness({ visible }: { visible: boolean }) {
    renders.push(useProjectRepositories(root, { visible }));
    for (const watcher of [...renderWatchers]) watcher();
    // Runs after the hook's own effects for the same commit.
    React.useEffect(() => {
      for (const watcher of [...visibilityWatchers]) watcher(visible);
    }, [visible]);
    return null;
  }
  const latest = (): Model => {
    const model = renders.at(-1);
    if (!model) throw new Error('The hook has not rendered');
    return model;
  };
  const until = (settled: (model: Model) => boolean) => new Promise<void>((resolve) => {
    const check = () => {
      const model = renders.at(-1);
      if (!model || !settled(model)) return;
      renderWatchers.delete(check);
      resolve();
    };
    renderWatchers.add(check);
    check();
  });

  const container = document.createElement('div');
  document.body.append(container);
  const reactRoot = createRoot(container);
  const apis = createWebAPIs();
  const show = (visible: boolean) => new Promise<void>((resolve) => {
    const applied = (now: boolean) => {
      if (now !== visible) return;
      visibilityWatchers.delete(applied);
      resolve();
    };
    visibilityWatchers.add(applied);
    reactRoot.render(<RuntimeAPIContext.Provider value={apis}><Harness visible={visible} /></RuntimeAPIContext.Provider>);
  });
  cleanups.push(() => reactRoot.unmount());
  await show(true);

  const repository = (directory: string) => {
    const found = latest().repositories.find((entry) => entry.directory === directory);
    if (!found) throw new Error(`${directory} is not listed`);
    return found;
  };
  const directoriesOf = (repositories: Model['repositories']) => repositories.map((entry) => entry.directory);
  const everyRepositoryRead = (count: number) => (model: Model) => (
    model.repositories.length === count && model.repositories.every((entry) => entry.read.kind === 'read')
  );
  return { server, renders, latest, until, show, repository, directoriesOf, everyRepositoryRead, sessionEvents, useGitStore, git: apis.git };
};

const readsOf = (reads: StatusRead[], directory: string) => reads.filter((read) => read.directory === directory).map((read) => read.mode);
const count = (requests: string[], pathname: string) => requests.filter((request) => request === pathname).length;
const holdAnswers = (server: ReturnType<typeof createServer>) => {
  let release = () => {};
  server.state.gate = new Promise<void>((resolve) => { release = resolve; });
  return () => {
    server.state.gate = null;
    release();
  };
};

test('the first read covers every repository under the root', async () => {
  const root = '/first/work';
  const [api, web, cli] = [`${root}/api`, `${root}/web`, `${root}/tools/cli`];
  const stand = await mount(root, (server) => {
    server.state.nested = [api, web, cli];
    server.answers.set(root, status('main', ['readme.md', 'tools/cli/']));
    server.answers.set(api, status('feature', ['src/a.ts', 'src/b.ts']));
    server.answers.set(web, status('main'));
    server.answers.set(cli, status('trunk'));
  });

  await stand.until(stand.everyRepositoryRead(4));
  await stand.server.untilReads((reads) => readsOf(reads, api).includes('full'));

  const model = stand.latest();
  expect(model.discovery).toEqual({ kind: 'listed', completeness: 'complete' });
  expect(model.repositories.map((entry) => [entry.label, entry.branch, entry.files.length])).toEqual([
    ['work', 'main', 1], ['api', 'feature', 2], ['web', 'main', 0], ['tools/cli', 'trunk', 0],
  ]);
  expect(stand.directoriesOf(model.withFiles)).toEqual([root, api]);
  expect(stand.directoriesOf(model.withoutChanges)).toEqual([web, cli]);
  expect(model.withoutCleanRead).toEqual([]);
  expect(model.active?.directory).toBe(root);

  // The cost the reporter's 27 repositories depend on: a repository without
  // changes is only ever read light, and one with changes gets its full read.
  expect(readsOf(stand.server.reads, web)).toEqual(['light']);
  expect(readsOf(stand.server.reads, cli)).toEqual(['light']);
  expect(readsOf(stand.server.reads, api)).toEqual(['light', 'full']);
  expect(readsOf(stand.server.reads, root)).toEqual(['full']);
});

test('a repository that cannot be read leaves the others readable, and reading it again recovers it', async () => {
  const root = '/failing/work';
  const [api, web, blocked] = [`${root}/api`, `${root}/web`, `${root}/blocked`];
  const stand = await mount(root, (server) => {
    server.state.nested = [api, web, blocked];
    server.answers.set(root, status('main'));
    server.answers.set(api, status('feature', ['src/a.ts']));
    server.answers.set(web, { error: 'spawn git EAGAIN' });
    server.answers.set(blocked, { error: 'fatal: detected dubious ownership', code: 'GIT_REPOSITORY_UNREADABLE' });
  });

  await stand.until((model) => model.repositories.length === 4
    && model.repositories.every((entry) => entry.read.kind !== 'pending')
    && stand.repository(api).files.length === 1);

  expect(stand.repository(web).read).toEqual({ kind: 'failed' });
  expect(stand.repository(blocked).read).toEqual({ kind: 'unreadable', message: 'fatal: detected dubious ownership' });
  expect(stand.repository(api)).toMatchObject({ read: { kind: 'read' }, branch: 'feature' });
  expect(stand.directoriesOf(stand.latest().withFiles)).toEqual([root, api]);
  expect(stand.directoriesOf(stand.latest().withoutCleanRead)).toEqual([web, blocked]);
  expect(stand.latest().withoutChanges).toEqual([]);

  stand.server.answers.set(web, status('main'));
  stand.latest().refresh(web);
  await stand.until(() => stand.repository(web).read.kind === 'read');

  expect(stand.directoriesOf(stand.latest().withoutChanges)).toEqual([web]);
  expect(stand.directoriesOf(stand.latest().withoutCleanRead)).toEqual([blocked]);
});

test('a refresh hint for the root without paths re-reads every repository', async () => {
  const root = '/hinted/work';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const stand = await mount(root, (server) => {
    server.state.nested = [api, web];
    server.answers.set(root, status('main'));
    server.answers.set(api, status('feature', ['src/a.ts']));
    server.answers.set(web, status('main'));
  });
  await stand.until(stand.everyRepositoryRead(3));
  await stand.server.untilReads((reads) => readsOf(reads, api).includes('full'));

  // An agent committed in `api` and edited a file in `web`.
  stand.server.answers.set(api, status('feature'));
  stand.server.answers.set(web, status('main', ['index.html']));
  stand.server.reads.length = 0;
  stand.sessionEvents.requestGitRefresh({ directory: root });
  await stand.until((model) => stand.directoriesOf(model.withFiles).join() === [root, web].join());

  expect(stand.directoriesOf(stand.latest().withoutChanges)).toEqual([api]);
  expect(new Set(stand.server.reads.map((read) => read.directory))).toEqual(new Set([root, api, web]));
});

test('a refresh hint with a path re-reads the repository that owns the path and the root that contains it', async () => {
  const root = '/scoped/work';
  const [api, web, cli] = [`${root}/api`, `${root}/web`, `${root}/cli`];
  const stand = await mount(root, (server) => {
    server.state.nested = [api, web, cli];
    for (const directory of [root, api, web, cli]) server.answers.set(directory, status('main'));
  });
  await stand.until(stand.everyRepositoryRead(4));

  stand.server.answers.set(api, status('main', ['src/a.ts']));
  stand.server.answers.set(web, status('main', ['index.html']));
  stand.server.reads.length = 0;
  stand.sessionEvents.requestGitRefresh({ directory: root, paths: ['api/src/a.ts'] });
  await stand.until(() => stand.repository(api).files.length === 1);

  // A second hint, for `cli`: every read the first hint caused was asked for
  // before this one answers.
  stand.server.answers.set(cli, status('next'));
  stand.sessionEvents.requestGitRefresh({ directory: cli });
  await stand.until(() => stand.repository(cli).branch === 'next');

  expect(new Set(stand.server.reads.map((read) => read.directory))).toEqual(new Set([root, api, cli]));
  expect(stand.repository(web).files).toEqual([]);
});

test('hints that arrive while hidden cost one read per repository on return', async () => {
  const root = '/hidden/work';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const stand = await mount(root, (server) => {
    server.state.nested = [api, web];
    server.answers.set(root, status('main'));
    server.answers.set(api, status('feature', ['src/a.ts']));
    server.answers.set(web, status('main'));
  });
  await stand.until(stand.everyRepositoryRead(3));
  await stand.server.untilReads((reads) => readsOf(reads, api).includes('full'));

  await stand.show(false);
  stand.server.reads.length = 0;
  stand.server.answers.set(api, status('feature', ['src/a.ts', 'src/b.ts']));
  for (let hint = 0; hint < 3; hint += 1) stand.sessionEvents.requestGitRefresh({ directory: root });
  await stand.show(true);
  await stand.until(() => stand.repository(api).files.length === 2);
  await stand.server.untilReads((reads) => [root, api, web].every((directory) => readsOf(reads, directory).length > 0));

  expect(readsOf(stand.server.reads, root)).toEqual(['full']);
  expect(readsOf(stand.server.reads, api)).toEqual(['full']);
  expect(readsOf(stand.server.reads, web)).toEqual(['light']);
});

test('a refresh hint during the first read of the root does not lose the root', async () => {
  const root = '/raced/work';
  const api = `${root}/api`;
  let release = () => {};
  const stand = await mount(root, (server) => {
    server.state.nested = [api];
    server.answers.set(root, status('main', ['readme.md']));
    server.answers.set(api, status('feature'));
    release = holdAnswers(server);
  });
  await stand.server.untilReads((reads) => readsOf(reads, root).length > 0);

  stand.sessionEvents.requestGitRefresh({ directory: root });
  release();
  await stand.until(stand.everyRepositoryRead(2));

  expect(stand.latest().rootIsGitRepo).toBe(true);
  expect(stand.repository(root).files.map((file) => file.path)).toEqual(['readme.md']);
});

test('a root whose read failed says so, and reading again recovers it', async () => {
  const root = '/broken/work';
  const api = `${root}/api`;
  const stand = await mount(root, (server) => {
    server.state.nested = [api];
    server.answers.set(root, { error: 'spawn git EAGAIN' });
    server.answers.set(api, status('feature'));
  });
  await stand.until((model) => model.rootRead.kind === 'failed');
  expect(stand.latest().repositories.map((entry) => entry.directory)).not.toContain(root);

  stand.server.answers.set(root, status('main'));
  stand.latest().refresh();
  await stand.until((model) => model.rootRead.kind === 'read' && stand.everyRepositoryRead(2)(model));

  expect(stand.directoriesOf(stand.latest().repositories)).toEqual([root, api]);
});

test('an unreadable root that was fixed on disk is read again on the next hint', async () => {
  const root = '/unsafe/work';
  const stand = await mount(root, (server) => {
    server.answers.set(root, { error: 'fatal: detected dubious ownership', code: 'GIT_REPOSITORY_UNREADABLE' });
  });
  await stand.until((model) => model.rootRead.kind === 'unreadable');
  expect(stand.latest().rootRead).toEqual({ kind: 'unreadable', message: 'fatal: detected dubious ownership' });

  stand.server.answers.set(root, status('main'));
  stand.sessionEvents.requestGitRefresh({ directory: root });
  await stand.until((model) => model.rootRead.kind === 'read');

  expect(stand.directoriesOf(stand.latest().repositories)).toEqual([root]);
});

test('hints during a slow read cost one more read per repository and never show a failure', async () => {
  const root = '/slow/work';
  const [api, web] = [`${root}/api`, `${root}/web`];
  let release = () => {};
  const stand = await mount(root, (server) => {
    server.state.nested = [api, web];
    for (const directory of [root, api, web]) server.answers.set(directory, status('main'));
    release = holdAnswers(server);
  });
  await stand.server.untilReads((reads) => [api, web].every((directory) => readsOf(reads, directory).length > 0));

  for (let hint = 0; hint < 3; hint += 1) stand.sessionEvents.requestGitRefresh({ directory: root });
  release();
  await stand.server.untilReads((reads) => [api, web].every((directory) => readsOf(reads, directory).length >= 2));
  await stand.until(stand.everyRepositoryRead(3));
  // A last read of `web` alone: every read the hints caused was asked for before it answers.
  stand.server.answers.set(web, status('next'));
  stand.sessionEvents.requestGitRefresh({ directory: web });
  await stand.until(() => stand.repository(web).branch === 'next');

  expect(readsOf(stand.server.reads, api)).toEqual(['light', 'light']);
  expect(readsOf(stand.server.reads, web)).toEqual(['light', 'light', 'light']);
  const shown = stand.renders.flatMap((model) => [model.rootRead.kind, ...model.repositories.map((entry) => entry.read.kind)]);
  expect(shown).not.toContain('failed');
});

test('making a repository active persists the choice and reads it in full', async () => {
  const root = '/active/work';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const stand = await mount(root, (server) => {
    server.state.nested = [api, web];
    for (const directory of [root, api, web]) server.answers.set(directory, status('main'));
  });
  await stand.until(stand.everyRepositoryRead(3));
  expect(stand.latest().active?.directory).toBe(root);
  expect(readsOf(stand.server.reads, web)).toEqual(['light']);

  // A commit made `web` four ahead of where its branch started; only a full read reports that.
  stand.server.answers.set(web, { ...status('main'), ahead: 4, aheadBase: 'origin/main' });
  stand.latest().activate(web);
  stand.latest().activate(`${root}/elsewhere`);
  await stand.until(() => stand.repository(web).ahead === 4);

  expect(stand.latest().active?.directory).toBe(web);
  expect(stand.useGitStore.getState().nestedRepoSelection.get(root)).toBe(web);
  expect(readsOf(stand.server.reads, web)).toEqual(['light', 'full']);

  stand.latest().activate(root);
  await stand.until((model) => model.active?.directory === root);
  expect(stand.useGitStore.getState().nestedRepoSelection.has(root)).toBe(false);
});

test('a repository that leaves the list and comes back is read again', async () => {
  const root = '/returning/work';
  const [api, deep] = [`${root}/api`, `${root}/a/b/c/d/deep`];
  const stand = await mount(root, (server) => {
    server.state.nested = [api];
    for (const directory of [root, api, deep]) server.answers.set(directory, status('main'));
  });
  await stand.until(stand.everyRepositoryRead(2));

  // The repository picker can select a repository deeper than discovery lists.
  stand.useGitStore.getState().selectNestedRepo(root, deep);
  await stand.until(stand.everyRepositoryRead(3));
  stand.latest().activate(root);
  await stand.until((model) => model.repositories.length === 2);

  stand.server.answers.set(deep, status('main', ['notes.md']));
  stand.useGitStore.getState().selectNestedRepo(root, deep);
  await stand.until((model) => model.repositories.length === 3 && stand.repository(deep).files.length === 1);

  expect(stand.directoriesOf(stand.latest().withFiles)).toEqual([root, deep]);
});

test('a repository whose read failed, dropped by discovery and listed again, is read again', async () => {
  const root = '/relisted/work';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const stand = await mount(root, (server) => {
    server.state.nested = [api, web];
    server.answers.set(root, status('main'));
    server.answers.set(api, status('main'));
    server.answers.set(web, { error: 'spawn git EAGAIN' });
  });
  await stand.until((model) => model.repositories.length === 3 && stand.repository(web).read.kind === 'failed');

  stand.server.state.nested = [api];
  stand.latest().retryDiscovery();
  await stand.until((model) => model.repositories.length === 2);

  stand.server.answers.set(web, status('main'));
  stand.server.state.nested = [api, web];
  const rendersBeforeRelisting = stand.renders.length;
  stand.latest().retryDiscovery();
  await stand.until((model) => model.repositories.length === 3 && stand.repository(web).read.kind === 'read');

  const shownSinceRelisted = stand.renders.slice(rendersBeforeRelisting).flatMap((model) => model.repositories.map((entry) => entry.read.kind));
  expect(shownSinceRelisted).not.toContain('failed');
});

test('a failed discovery is not an empty list, and asking again lists the repositories', async () => {
  const root = '/undiscovered/work';
  const api = `${root}/api`;
  const stand = await mount(root, (server) => {
    server.state.discoveryFails = true;
    server.state.nested = [api];
    server.answers.set(root, status('main'));
    server.answers.set(api, status('feature', ['src/a.ts']));
  });
  await stand.until((model) => model.discovery.kind === 'failed' && model.rootRead.kind === 'read');
  expect(stand.directoriesOf(stand.latest().repositories)).toEqual([root]);

  stand.server.state.discoveryFails = false;
  stand.latest().retryDiscovery();
  await stand.until(stand.everyRepositoryRead(2));

  expect(stand.latest().discovery).toEqual({ kind: 'listed', completeness: 'complete' });
  expect(stand.directoriesOf(stand.latest().withFiles)).toEqual([root, api]);
});

test('a refresh that fails keeps the status the repository had', async () => {
  const root = '/kept/work';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const stand = await mount(root, (server) => {
    server.state.nested = [api, web];
    server.answers.set(root, status('main'));
    server.answers.set(api, status('feature', ['src/a.ts']));
    server.answers.set(web, status('main'));
  });
  await stand.until(stand.everyRepositoryRead(3));
  await stand.server.untilReads((reads) => readsOf(reads, api).includes('full'));

  stand.server.answers.set(api, { error: 'spawn git EAGAIN' });
  stand.server.answers.set(web, status('next'));
  stand.server.reads.length = 0;
  stand.sessionEvents.requestGitRefresh({ directory: root });
  await stand.until(() => stand.repository(web).branch === 'next');
  await stand.server.untilReads((reads) => readsOf(reads, api).length > 0);
  stand.server.answers.set(web, status('last'));
  stand.sessionEvents.requestGitRefresh({ directory: web });
  await stand.until(() => stand.repository(web).branch === 'last');

  expect(stand.repository(api)).toMatchObject({ read: { kind: 'read' }, branch: 'feature' });
  expect(stand.repository(api).files.map((file) => file.path)).toEqual(['src/a.ts']);
});

test('a root whose worktree is still being created gets no status request until the creation ends', async () => {
  const root = '/created/work';
  const api = `${root}/api`;
  const { clearWorktreeBootstrapState, markWorktreeBootstrapPending } = await import('@/lib/worktrees/worktreeBootstrap');
  markWorktreeBootstrapPending(root);
  cleanups.push(() => clearWorktreeBootstrapState(root));
  const stand = await mount(root, (server) => {
    server.state.nested = [api];
    server.answers.set(root, status('main'));
    server.answers.set(api, status('feature', ['src/a.ts']));
  });

  // Discovery does not wait for the creation. Two rounds of it pass, the second
  // asked for by hand, and neither a probe nor a status read goes out meanwhile.
  await stand.until((model) => model.discovery.kind === 'listed');
  stand.latest().retryDiscovery();
  stand.latest().refresh();
  await stand.server.untilReads((_, requests) => count(requests, '/api/fs/git-dirs') >= 2);
  await stand.until((model) => model.repositories.length === 1);
  expect(stand.server.reads).toEqual([]);
  expect(count(stand.server.requests, '/api/git/projects')).toBe(0);
  expect(stand.latest().rootRead).toEqual({ kind: 'pending' });
  expect(stand.repository(api).read).toEqual({ kind: 'pending' });

  clearWorktreeBootstrapState(root);
  await stand.until(stand.everyRepositoryRead(2));

  expect(stand.directoriesOf(stand.latest().withFiles)).toEqual([root, api]);
});

test('a read that joins the failing read of another surface ends as failed, and reading again recovers it', async () => {
  const root = '/joined/work';
  const { clearWorktreeBootstrapState, markWorktreeBootstrapPending } = await import('@/lib/worktrees/worktreeBootstrap');
  markWorktreeBootstrapPending(root);
  cleanups.push(() => clearWorktreeBootstrapState(root));
  const stand = await mount(root, (server) => {
    server.answers.set(root, { error: 'spawn git EAGAIN' });
  });
  await stand.until((model) => model.discovery.kind === 'listed');

  // The worktree is ready, and the Git panel reads it the moment it is: a
  // forced read that reports its own failure, which this hook's read joins.
  clearWorktreeBootstrapState(root);
  const panelRead = stand.useGitStore.getState().fetchStatus(root, stand.git, { force: true, silent: true, throwOnError: true })
    .then(() => 'answered', () => 'failed');
  await stand.until((model) => model.rootRead.kind === 'failed');
  expect(await panelRead).toBe('failed');

  stand.server.answers.set(root, status('main', ['a.ts', 'b.ts']));
  stand.latest().refresh();
  await stand.until((model) => model.rootRead.kind === 'read');

  expect(stand.repository(root).files.map((file) => file.path)).toEqual(['a.ts', 'b.ts']);
});

test('a read superseded by the forced read of another surface is never shown as a failure', async () => {
  const root = '/superseded/work';
  let releaseFirstRead = () => {};
  const stand = await mount(root, (server) => {
    server.answers.set(root, status('main', ['a.ts']));
    releaseFirstRead = holdAnswers(server);
  });
  await stand.server.untilReads((reads) => readsOf(reads, root).length === 1);

  // The Git panel forces its own read of the fresh worktree. This hook's read
  // answers first and the store drops it; the panel's read is still on its way.
  const releasePanelRead = holdAnswers(stand.server);
  const panelRead = stand.useGitStore.getState().fetchStatus(root, stand.git, { force: true, silent: true, throwOnError: true })
    .then(() => 'answered', () => 'failed');
  await stand.server.untilReads((reads) => readsOf(reads, root).length === 2);
  releaseFirstRead();
  stand.server.state.gate = null;
  await stand.useGitStore.getState().ensureNestedRepos(root, { force: true });
  await stand.useGitStore.getState().ensureNestedRepos(root, { force: true });
  releasePanelRead();
  await stand.until((model) => model.rootRead.kind === 'read');
  expect(await panelRead).toBe('answered');

  expect(stand.renders.map((model) => model.rootRead.kind)).not.toContain('failed');
  expect(stand.repository(root).files.map((file) => file.path)).toEqual(['a.ts']);
});

test('a re-read owed when the surface hides is paid by the read on return', async () => {
  const root = '/hiding/work';
  const [api, web] = [`${root}/api`, `${root}/web`];
  let release = () => {};
  const stand = await mount(root, (server) => {
    server.state.nested = [api, web];
    for (const directory of [root, api, web]) server.answers.set(directory, status('main'));
    release = holdAnswers(server);
  });
  await stand.server.untilReads((reads) => [api, web].every((directory) => readsOf(reads, directory).length > 0));

  stand.sessionEvents.requestGitRefresh({ directory: root });
  await stand.show(false);
  release();
  await stand.until(stand.everyRepositoryRead(3));
  await stand.show(true);
  await stand.server.untilReads((reads) => [api, web].every((directory) => readsOf(reads, directory).length >= 2));
  // A last read of `web` alone: every read owed before it was asked for first.
  stand.server.answers.set(web, status('next'));
  stand.sessionEvents.requestGitRefresh({ directory: web });
  await stand.until(() => stand.repository(web).branch === 'next');

  expect(readsOf(stand.server.reads, api)).toEqual(['light', 'light']);
});

for (const again of ['refresh', 'return'] as const) {
  test(`a repository whose read does not come back is read again on ${again}, and the late answer changes nothing`, async () => {
    const root = `/stuck-${again}/work`;
    const [api, web] = [`${root}/api`, `${root}/web`];
    const stand = await mount(root, (server) => {
      server.state.nested = [api, web];
      for (const directory of [root, api, web]) server.answers.set(directory, status('main'));
    });
    await stand.until(stand.everyRepositoryRead(3));

    // A read of `api` goes out and does not come back.
    const releaseStuckAnswer = holdAnswers(stand.server);
    stand.server.answers.set(api, status('stuck'));
    stand.sessionEvents.requestGitRefresh({ directory: api });
    await stand.server.untilReads((reads) => readsOf(reads, api).length === 2);
    stand.server.state.gate = null;

    stand.server.answers.set(api, status('fresh'));
    if (again === 'refresh') stand.latest().refresh(api);
    else {
      await stand.show(false);
      await stand.show(true);
    }
    await stand.until(() => stand.repository(api).branch === 'fresh');

    releaseStuckAnswer();
    stand.server.answers.set(web, status('next'));
    stand.sessionEvents.requestGitRefresh({ directory: web });
    await stand.until(() => stand.repository(web).branch === 'next');

    expect(stand.repository(api)).toMatchObject({ branch: 'fresh', read: { kind: 'read' } });
    expect(stand.renders.flatMap((model) => model.repositories.map((entry) => entry.branch))).not.toContain('stuck');
  });
}

test('a read left behind for a newer one does not report its own failure', async () => {
  const root = '/outrun/work';
  const api = `${root}/api`;
  const stand = await mount(root, (server) => {
    server.answers.set(root, status('main'));
    server.answers.set(api, { error: 'spawn git EAGAIN' });
  });
  await stand.until((model) => model.rootRead.kind === 'read' && model.discovery.kind === 'listed');

  // `api` appears, and its first read is slow and will fail.
  const releaseFirstRead = holdAnswers(stand.server);
  stand.server.state.nested = [api];
  stand.latest().retryDiscovery();
  await stand.server.untilReads((reads) => readsOf(reads, api).length === 1);

  // The user asks again before it answers; the server has recovered.
  const releaseSecondRead = holdAnswers(stand.server);
  stand.server.answers.set(api, status('feature'));
  stand.latest().refresh(api);
  await stand.server.untilReads((reads) => readsOf(reads, api).length === 2);
  releaseFirstRead();
  stand.server.state.gate = null;
  await stand.useGitStore.getState().ensureNestedRepos(root, { force: true });
  await stand.useGitStore.getState().ensureNestedRepos(root, { force: true });
  releaseSecondRead();
  await stand.until(() => stand.repository(api).read.kind === 'read');

  const shown = stand.renders.flatMap((model) => model.repositories.filter((entry) => entry.directory === api).map((entry) => entry.read.kind));
  expect(shown).not.toContain('failed');
});

test('a runtime switch shows nothing the previous runtime answered, and shows the failures of the new one', async () => {
  const root = '/switched/work';
  const [api, web, cli] = [`${root}/api`, `${root}/web`, `${root}/cli`];
  const stand = await mount(root, (server) => {
    server.state.nested = [api, web, cli];
    for (const directory of [root, api, web, cli]) server.answers.set(directory, status('before'));
  });
  await stand.until(stand.everyRepositoryRead(4));

  const { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
  const previous = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() };
  cleanups.push(() => switchRuntimeEndpoint(previous));

  // A refresh of `web` is in flight when the user switches to another server.
  const releaseOldAnswers = holdAnswers(stand.server);
  stand.server.reads.length = 0;
  stand.sessionEvents.requestGitRefresh({ directory: web });
  await stand.server.untilReads((reads) => readsOf(reads, web).length > 0);

  const rendersBeforeSwitch = stand.renders.length;
  switchRuntimeEndpoint({ apiBaseUrl: 'http://localhost', runtimeKey: 'another-server' });
  stand.useGitStore.getState().resetForRuntimeSwitch('another-server');
  stand.server.state.gate = null;
  stand.server.reads.length = 0;
  for (const directory of [root, api]) stand.server.answers.set(directory, status('after'));
  stand.server.answers.set(web, 'never');
  stand.server.answers.set(cli, { error: 'spawn git EAGAIN' });

  // The new server is already being asked about `web` when the old server's
  // answers come in.
  await stand.server.untilReads((reads) => readsOf(reads, web).length > 0);
  releaseOldAnswers();
  await stand.until((model) => model.repositories.length === 4 && stand.repository(api).branch === 'after' && stand.repository(root).branch === 'after');
  stand.server.answers.set(api, status('later'));
  stand.sessionEvents.requestGitRefresh({ directory: api });
  await stand.until(() => stand.repository(api).branch === 'later');

  const shownAfterSwitch = stand.renders.slice(rendersBeforeSwitch).flatMap((model) => model.repositories.map((entry) => entry.branch));
  expect(shownAfterSwitch).not.toContain('before');
  const webSinceSwitch = stand.renders.slice(rendersBeforeSwitch)
    .flatMap((model) => model.repositories.filter((entry) => entry.directory === web).map((entry) => entry.read.kind));
  expect(webSinceSwitch).not.toContain('failed');
  expect(stand.repository(web).read).toEqual({ kind: 'pending' });
  // `cli` cannot be read on the new server, and that failure is its own.
  await stand.until(() => stand.repository(cli).read.kind === 'failed');
});
