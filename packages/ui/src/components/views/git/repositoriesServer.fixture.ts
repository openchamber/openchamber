import type { GitStatus } from '@/lib/api/types';

type StatusFile = GitStatus['files'][number];
type RemoteRef = { remote: { name: string }; sourceRef: string; destinationRef: string; transportMode: string; forceWithLease?: { expectedRemoteSha: string } };
export type Posted = {
  route: string;
  directory: string | null;
  body: {
    paths?: string[]; path?: string; action?: string; mode?: string; message?: string; ref?: string; files?: string[]; stageFiles?: string[]; addAll?: boolean; directory?: string;
    operation?: string; fetchScope?: string; transportMode?: string; repositoryId?: string; bindingRevision?: number; configRevision?: string;
    pull?: { destinationRef: string }; fetch?: RemoteRef; push?: RemoteRef; configureUpstream?: boolean;
  };
};
export type Route = (request: { url: URL; directory: string | null; body: Posted['body']; posted: Posted[] }) => Response | undefined;


export const changed = (path: string): StatusFile => ({ path, index: ' ', working_dir: 'M' });
export const staged = (path: string): StatusFile => ({ path, index: 'M', working_dir: ' ' });

const patchOf = (path: string, added: string): string => [
  `diff --git a/${path} b/${path}`, 'index 1111111..2222222 100644', `--- a/${path}`, `+++ b/${path}`,
  '@@ -1,2 +1,3 @@', ' first line', `+${added}`, ' last line', '',
].join('\n');
// A light read answers without line counts, as the server's does.
const answerIn = (mode: string | null | undefined, { diffStats, ...light }: GitStatus): GitStatus => (mode === 'light' ? light : { ...light, diffStats });

// A full read counts the lines of every file, as the server's does.
const countsIn = (files: StatusFile[], held: (file: StatusFile) => string): Record<string, { insertions: number; deletions: number }> => (
  Object.fromEntries(files.filter((file) => held(file).trim() !== '' && held(file) !== '?').map((file) => [file.path, { insertions: 1, deletions: 0 }]))
);
export const countsOf = (files: StatusFile[]): NonNullable<GitStatus['diffStats']> => ({
  staged: countsIn(files, (file) => file.index), working: countsIn(files, (file) => file.working_dir),
});
const holding = (before: GitStatus, files: StatusFile[]): GitStatus => ({ ...before, files, diffStats: countsOf(files) });

export const status = (branch: string, files: StatusFile[] = []): GitStatus => ({
  current: branch, tracking: null, ahead: 0, behind: 0, isClean: files.length === 0, files, diffStats: countsOf(files),
});

const ENDPOINT = { displayUrl: 'https://example.com/team/repo.git', fingerprint: 'f'.repeat(43) };
const VERIFICATION = { status: 'unverified', reason: 'system-credentials' };

// A remote every repository of the project has: the binding, the remote list,
// branches, log, and network operations that are planned from the request, run
// once executed and succeed. Each planned operation is recorded under its kind.
export const remoteRoutes = (name: string): Route => {
  const plans = new Map<string, ReturnType<typeof planOf>>();
  const executed = new Set<string>();
  const planOf = (operationId: string, body: Posted['body']) => {
    const { directory: _directory, transportMode, fetch: fetched, push: pushed, configureUpstream, ...request } = body;
    const sync = fetched && pushed ? {
      fetch: { ...fetched.remote, sourceRef: fetched.sourceRef, destinationRef: fetched.destinationRef },
      push: { ...pushed.remote, sourceRef: pushed.sourceRef, destinationRef: pushed.destinationRef, forceWithLease: pushed.forceWithLease },
    } : null;
    return {
      operationId, runtimeIdentity: { id: 'runtime-one', platform: 'web' },
      transport: fetched && pushed
        ? { fetch: { mode: fetched.transportMode, verification: VERIFICATION }, push: { mode: pushed.transportMode, verification: VERIFICATION } }
        : { mode: transportMode, verification: VERIFICATION },
      target: { ...request, ...sync, force: body.fetchScope === 'remote' ? true : undefined, configureUpstream: configureUpstream || undefined },
      completedSteps: new Array<string>(), state: 'planned',
    };
  };
  return ({ url, directory, body, posted }) => {
    if (url.pathname === '/api/source-control/binding') {
      return Response.json({
        status: 'missing', revision: 0, binding: null,
        repository: { repositoryId: `repository ${directory}`, configRevision: 'config', bare: false, remotes: [{ name: 'origin', fetch: ENDPOINT, push: ENDPOINT }] },
      });
    }
    if (url.pathname === '/api/git/contributor-destinations') return Response.json({ kind: 'ordinary' });
    if (url.pathname === '/api/git/remotes') return Response.json([{ name: 'origin', fetchUrl: ENDPOINT.displayUrl, pushUrl: ENDPOINT.displayUrl }]);
    if (url.pathname === '/api/git/branches') return Response.json({ all: ['main'], current: 'main', branches: { main: { commit: 'abc1234' } } });
    if (url.pathname === '/api/git/log') return Response.json({ all: [], latest: null, total: 0 });
    if (url.pathname === '/api/git/network-operations') {
      const plan = planOf(`${name}-${plans.size + 1}`, body);
      plans.set(plan.operationId, plan);
      posted.push({ route: body.operation ?? 'operation', directory: body.directory ?? null, body });
      return Response.json(plan);
    }
    const plan = plans.get(/^\/api\/git\/network-operations\/([^/]+)/.exec(url.pathname)?.[1] ?? '');
    if (!plan) return undefined;
    if (url.pathname.endsWith('/execute')) executed.add(plan.operationId);
    if (!executed.has(plan.operationId)) return Response.json({ ...plan, state: 'running' });
    const steps = plan.target.operation === 'sync'
      ? [{ step: 'fetch', status: 'succeeded' }, { step: 'pull', status: 'skipped' }, { step: 'push', status: 'succeeded' }]
      : undefined;
    return Response.json({ ...plan, state: 'succeeded', completedSteps: ['validated', 'transferred'], stepResults: steps });
  };
};

// The server behind `fetch`: repository discovery, both status routes, stage,
// revert and commit. Staging moves a file to the index, and reverting drops it,
// in what the next status read answers, and a commit drops what was staged. A
// held path waits for the test to release it, with the answer the test gives or
// its usual one; a status route is also held by its mode alone, as
// `<path> full` or `<path> light`, and by its mode in one repository, as
// `<path> full /web`. `routes` answers what only one test needs.
// `requests` lists every request in order, as its path and its directory inside
// the root; `fileReads` lists the file diffs asked for, as repository and path,
// counted when asked, held or not.
export const createRepositoriesServer = (
  root: string, nested: string[], complete: boolean | undefined, statuses: Map<string, GitStatus>, hold: string[], routes: Route | undefined,
) => {
  const posted: Posted[] = [];
  const requests: string[] = [];
  const statusReads: string[] = [];
  const fileReads: string[] = [];
  const waiting = new Map<string, Array<(answer?: Response) => void>>();
  const release = (path: string, answer?: Response) => waiting.get(path)?.shift()?.(answer);
  const held = (path: string) => waiting.get(path)?.length ?? 0;
  const respond = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    const directory = url.searchParams.get('directory');
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    const inRoot = (candidate: string | null) => candidate === root || Boolean(candidate?.startsWith(`${root}/`));
    requests.push(`${url.pathname} ${(directory ?? '').slice(root.length)}`);
    if (url.pathname === '/api/git/file-diff') fileReads.push(`${(directory ?? '').slice(root.length) || '/'} ${url.searchParams.get('path') ?? ''}`);
    const inMode = `${url.pathname} ${url.searchParams.get('mode') ?? body.mode ?? 'full'}`;
    const heldAs = [url.pathname, inMode, `${inMode} ${(directory ?? '').slice(root.length)}`].find((name) => hold.includes(name));
    if (heldAs) {
      const answer = await new Promise<Response | undefined>((resolve) => {
        waiting.set(heldAs, [...(waiting.get(heldAs) ?? []), resolve]);
      });
      if (answer) return answer;
    }
    const routed = routes?.({ url, directory, body, posted });
    if (routed) return routed;
    const diffOf = (path: string) => patchOf(path, `changed in ${(directory ?? '').slice(root.length) || 'the root'}`);
    switch (url.pathname) {
      case '/api/git/diff':
        return Response.json({ diff: diffOf(url.searchParams.get('path') ?? ''), submodule: null });
      case '/api/git/file-diff': {
        const path = url.searchParams.get('path') ?? '';
        if (path.endsWith('/')) return Response.json({ error: 'A repository of its own', code: 'nested_repository' }, { status: 422 });
        const answer = statuses.get(directory ?? '')?.files.some((file) => file.path === path);
        if (!answer) return Response.json({ error: 'No such change', code: 'path_not_found' }, { status: 404 });
        return Response.json({ path, original: 'first line\n', modified: `first line\nchanged in ${(directory ?? '').slice(root.length) || 'the root'}\n`, isBinary: false });
      }
      case '/api/git/diffs':
        return Response.json({ diffs: (body.paths ?? []).map((path: string) => ({ path, diff: diffOf(path), submodule: null })) });
      case '/api/git/apply-hunk':
        posted.push({ route: 'hunk', directory, body });
        return Response.json({ success: true });
      case '/api/fs/git-dirs':
        return Response.json({ repositories: nested.map((path) => ({ path })), complete });
      case '/api/git/projects':
        return Response.json({ projects: (body.directories ?? []).map((entry: string) => ({ directory: entry, isGitRepository: statuses.has(entry) })) });
      case '/api/git/check':
        return Response.json(statuses.has(directory ?? ''));
      case '/api/git/status': {
        const answer = statuses.get(directory ?? '');
        if (!inRoot(directory) || !answer) return Response.json({ error: 'No such repository on this server' }, { status: 500 });
        statusReads.push(directory ?? '');
        return Response.json(answerIn(url.searchParams.get('mode'), answer));
      }
      case '/api/git/status/batch': {
        const directories: string[] = body.directories ?? [];
        if (!directories.every(inRoot)) return Response.json({ error: 'Another test asked' }, { status: 500 });
        const lines = directories.map((entry) => {
          const answer = statuses.get(entry);
          statusReads.push(entry);
          return `${JSON.stringify(answer ? { directory: entry, isGitRepository: true, status: answerIn(body.mode, answer) } : { directory: entry, error: 'No such repository on this server', code: null })}\n`;
        });
        return new Response(lines.join(''), { headers: { 'content-type': 'application/x-ndjson' } });
      }
      case '/api/git/stage': {
        posted.push({ route: 'stage', directory, body });
        const before = statuses.get(directory ?? '');
        if (before) {
          statuses.set(directory ?? '', holding(before, before.files.map((file) => ((body.paths ?? []).includes(file.path) ? { ...file, index: 'M', working_dir: ' ' } : file))));
        }
        return Response.json({ success: true });
      }
      case '/api/git/unstage': {
        posted.push({ route: 'unstage', directory, body });
        const before = statuses.get(directory ?? '');
        const moved = [...(body.paths ?? []), ...(body.path ? [body.path] : [])];
        if (before) {
          statuses.set(directory ?? '', holding(before, before.files.map((file) => (moved.includes(file.path) ? { ...file, index: ' ', working_dir: 'M' } : file))));
        }
        return Response.json({ success: true });
      }
      case '/api/git/revert': {
        posted.push({ route: 'revert', directory, body });
        const before = statuses.get(directory ?? '');
        if (before) statuses.set(directory ?? '', holding(before, before.files.filter((file) => file.path !== body.path)));
        return Response.json({ success: true });
      }
      case '/api/git/commit': {
        posted.push({ route: 'commit', directory, body });
        const before = statuses.get(directory ?? '');
        if (before) statuses.set(directory ?? '', holding(before, before.files.filter((file) => !(body.files ?? []).includes(file.path))));
        return Response.json({ success: true, commit: 'abc1234', branch: 'main', summary: { changes: 1, insertions: 1, deletions: 0 } });
      }
      default:
        return new Promise<Response>(() => {});
    }
  };
  return { posted, statusReads, fileReads, respond, release, held, requests, statuses };
};

// A GitHub account that is signed in, for the pull request mode. Returns the undo.
export const connectGitHub = async (): Promise<() => void> => {
  const account = { provider: 'github', instance: 'github.com', accountId: 'github.com#7' };
  const user = { provider: 'github', instance: 'github.com', id: '7', username: 'octocat' };
  const { getSourceControlAuthKey, useSourceControlAuthStore } = await import('@/stores/useSourceControlAuthStore');
  const { useSourceControlProviderRegistry } = await import('@/lib/source-control/providers/registry');
  const { githubLikeDescriptor } = await import('@/lib/source-control/providers/descriptor.fixture');
  const github = githubLikeDescriptor();
  const before = { auth: useSourceControlAuthStore.getState().entries, providers: useSourceControlProviderRegistry.getState() };
  useSourceControlAuthStore.setState({ entries: { [getSourceControlAuthKey(account)]: {
    status: {
      provider: 'github', instance: 'github.com', status: 'connected', connected: true, user,
      accounts: [{ id: account.accountId, credentialId: account.accountId, credentialRevision: 1, providerUserId: account.accountId, providerUserStatus: 'available', user, current: true, source: 'oauth', status: 'valid' }],
    },
    isLoading: false, hasChecked: true,
  } } });
  useSourceControlProviderRegistry.setState({ ordered: [github], byId: new Map([[github.id, github]]), status: 'ready', holdsList: true });
  return () => {
    useSourceControlAuthStore.setState({ entries: before.auth });
    useSourceControlProviderRegistry.setState(before.providers);
  };
};

// What the Branch, Commit and pull request modes read: every repository is bound
// to GitHub under an id of its own, sits on the branch `branchOf` names and was cut from `main`.
export const comparisonRoutes = (branchOf: (directory: string | null) => string): Route => ({ url, directory }) => {
  const repositoryId = `repository ${directory}`;
  const endpoint = { displayUrl: 'https://github.com/team/project', fingerprint: 'fetch' };
  switch (url.pathname) {
    case '/api/source-control/binding': return Response.json({
      status: 'bound', revision: 4,
      repository: { supported: true, repositoryId, configRevision: 'config', bare: false, remotes: [{ name: 'origin', fetch: endpoint, push: endpoint }] },
      binding: {
        repositoryId, configRevision: 'config', revision: 4, state: 'bound', remotes: [], auxiliary: [],
        providers: [{ provider: 'github', instance: 'github.com', accountId: 'github.com#7', primaryRemote: 'origin', readiness: 'ready', endpoint }],
      },
    });
    case '/api/git/branch-base': return Response.json({ base: 'main' });
    case '/api/git/branches': {
      const current = branchOf(directory);
      return Response.json({ all: ['main', current], current, branches: { main: { commit: 'abc1234' }, [current]: { commit: 'def5678' } } });
    }
    case '/api/git/range-files': return Response.json({ files: [{ path: 'src/index.ts', status: 'M' }] });
    case '/api/git/log': return Response.json({ all: [], latest: null, total: 0 });
    case '/api/source-control/github/pulls/list': return Response.json({ items: [], page: 1, hasMore: false });
    default: return undefined;
  }
};
