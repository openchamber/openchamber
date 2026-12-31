import { describe, expect, test } from 'bun:test';
import { z } from 'zod';
import {
  cancelNetworkOperation,
  executeNetworkOperation,
  getNetworkOperation,
  abortMerge,
  abortRebase,
  applyGitStash,
  checkoutBranch,
  checkoutCommit,
  checkIsGitRepository,
  cherryPick,
  continueMerge,
  continueRebase,
  createBranch,
  createGitCommit,
  deleteGitBranch,
  dropGitStash,
  getGitBranches,
  getGitDiff,
  getGitDiffs,
  getGitFileDiff,
  getGitRangeDiff,
  getGitRangeFiles,
  getGitCommitDiff,
  getCommitFiles,
  getGitLog,
  getGitStatus,
  getGitWorktreeBootstrapStatus,
  gitRemoteListSchema,
  gitFetch,
  gitNetworkOperationSchema,
  planNetworkOperation,
  gitPush,
  issueContributorDestination,
  listGitWorktrees,
  merge,
  prefetchProjectStatuses,
  popGitStash,
  rebase,
  removeRemote,
  renameBranch,
  resetToCommit,
  revertCommit,
  stageGitFile,
  stageGitFiles,
  stashGitChanges,
  unstageGitFile,
  unstageGitFiles,
  validateWorktreeDirectory,
} from './gitApiHttp';
import { gitIdentitySummarySchema } from './api/git-identity';
import { GitRepositoryUnreadableError } from './gitRepositoryUnreadable';
import {
  GitNetworkOperationRequestError,
  type GitNetworkOperation,
  type GitNetworkOperationPlan,
  type GitNetworkOperationRequest,
  type GitNetworkOperationStep,
} from './api/types';
import { listGitDirectories } from './gitDirectories';
import { getRuntimeApiBaseUrl, switchRuntimeEndpoint } from './runtime-switch';
import { markAmbiguousTransportFailure } from './relay/transport-error';

const diffsRequestSchema = z.object({ paths: z.array(z.string()), staged: z.boolean(), context: z.number().optional() });

const ENDPOINT_FINGERPRINT = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const DESTINATION_FINGERPRINT = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

describe('renderer Git DTO contracts', () => {
  test('accepts only redacted remote display URLs', () => {
    expect(gitRemoteListSchema.parse([{
      name: 'origin',
      fetchUrl: 'https://example.com/team/repo.git',
      pushUrl: 'git@example.com:team/repo.git',
    }])).toHaveLength(1);
    for (const url of [
      'https://token@example.com/team/repo.git',
      'https://example.com/team/repo.git?token=secret',
      'https://example.com/team/repo.git#secret',
      'https://token:secret@',
    ]) {
      expect(gitRemoteListSchema.safeParse([{ name: 'origin', fetchUrl: url, pushUrl: '' }]).success).toBe(false);
    }
  });

  test('rejects transport configuration from author summaries', () => {
    expect(gitIdentitySummarySchema.parse({ userName: 'Author', userEmail: 'author@example.com' }))
      .toEqual({ userName: 'Author', userEmail: 'author@example.com' });
    expect(gitIdentitySummarySchema.safeParse({
      userName: 'Author',
      userEmail: 'author@example.com',
      sshCommand: 'ssh -i /private/key',
    }).success).toBe(false);
  });
});

describe('remote Fetch operation contract', () => {
  const request: GitNetworkOperationRequest = {
    operation: 'fetch', fetchScope: 'remote', directory: '/repo-remote-fetch',
    repositoryId: 'repository-one', bindingRevision: 2, configRevision: 'config-one',
    remote: { name: 'upstream', endpoint: { displayUrl: 'https://example.com/team/repo.git', fingerprint: ENDPOINT_FINGERPRINT } },
    transportMode: 'system',
  };
  const plan = {
    operationId: 'remote-fetch-one', runtimeIdentity: { id: 'runtime-one', platform: 'web' },
    transport: { mode: 'system', verification: { status: 'unverified', reason: 'system-credentials' } },
    target: {
      operation: 'fetch', fetchScope: 'remote', repositoryId: request.repositoryId, bindingRevision: request.bindingRevision,
      configRevision: request.configRevision, remote: request.remote, force: true,
    },
    completedSteps: [], state: 'planned',
  };

  test('preserves remote Fetch lifecycle metadata in the shared public parser', () => {
    expect(gitNetworkOperationSchema.parse(plan)).toEqual(plan);
    const completion = { ...plan, state: 'succeeded', completedSteps: ['validated', 'transferred'] };
    expect(gitNetworkOperationSchema.parse(completion)).toEqual(completion);
    const partial = {
      ...completion, state: 'partial', error: { code: 'TRANSPORT_FAILED', message: 'Safe failure' },
    };
    expect(gitNetworkOperationSchema.parse(partial)).toEqual(partial);
    for (const extra of [{ sourceRef: 'refs/*' }, { destinationRef: 'refs/*' }, { refspec: '+refs/*:refs/*' }, { force: 'yes' }]) {
      expect(gitNetworkOperationSchema.safeParse({ ...plan, target: { ...plan.target, ...extra } }).success).toBe(false);
    }
  });

  test('takes a plain-HTTP remote the server plans, on loopback or a private network only', () => {
    const withRemote = (displayUrl: string) => ({
      ...plan, target: { ...plan.target, remote: { ...plan.target.remote, endpoint: { ...plan.target.remote.endpoint, displayUrl } } },
    });
    for (const displayUrl of ['http://127.0.0.1:3000/team/repo.git', 'http://localhost/team/repo.git', 'http://192.168.1.20:3000/team/repo.git', 'http://nas.lan/team/repo.git']) {
      expect(gitNetworkOperationSchema.safeParse(withRemote(displayUrl)).success).toBe(true);
    }
    for (const displayUrl of ['http://git.example.com/team/repo.git', 'http://93.184.216.34/team/repo.git']) {
      expect(gitNetworkOperationSchema.safeParse(withRemote(displayUrl)).success).toBe(false);
    }
  });

  test('accepts revision 0 for a repository that was never bound (implicit System path)', () => {
    const remote = request.remote;
    const ref = 'refs/heads/main';
    const targets = [
      { ...plan.target, bindingRevision: 0 },
      { operation: 'push', repositoryId: 'r', bindingRevision: 0, configRevision: 'c', remote, sourceRef: ref, destinationRef: ref },
      { operation: 'pull', repositoryId: 'r', bindingRevision: 0, configRevision: 'c', remote, sourceRef: ref, destinationRef: ref },
      { operation: 'delete-remote-branch', repositoryId: 'r', bindingRevision: 0, configRevision: 'c', remote, destinationRef: ref },
      {
        operation: 'sync', repositoryId: 'r', bindingRevision: 0, configRevision: 'c',
        fetch: { ...remote, sourceRef: ref, destinationRef: 'refs/remotes/upstream/main' },
        pull: { destinationRef: ref },
        push: { ...remote, sourceRef: ref, destinationRef: ref },
      },
    ];
    for (const target of targets) {
      const transport = target.operation === 'sync' ? { fetch: plan.transport, push: plan.transport } : plan.transport;
      expect(gitNetworkOperationSchema.safeParse({ ...plan, transport, target }).success).toBe(true);
    }
    expect(gitNetworkOperationSchema.safeParse({ ...plan, target: { ...plan.target, bindingRevision: -1 } }).success).toBe(false);
  });

  test('parses anonymous metadata without an actor, credential, or System verification', () => {
    const anonymous = { ...plan, transport: { mode: 'anonymous', verification: { status: 'anonymous' } } };
    expect(gitNetworkOperationSchema.parse(anonymous)).toEqual(anonymous);
    for (const extra of [{ actor: { kind: 'ssh-key', fingerprint: `SHA256:${'a'.repeat(43)}` } },
      { credentialId: 'private' }, { verification: { status: 'verified', method: 'credential' } },
      { verification: { status: 'unverified', reason: 'system-credentials' } }]) {
      expect(gitNetworkOperationSchema.safeParse({ ...anonymous, transport: { ...anonymous.transport, ...extra } }).success).toBe(false);
    }
  });

  test('sends remote scope without refs and validates the returned remote authority before execution', async () => {
    installWindowMock();
    const calls: FetchCall[] = [];
    // SAFETY: This fetch double implements the request arguments and always returns a Response.
    globalThis.fetch = (async (input, init) => {
      calls.push({ input, init });
      return Response.json(String(input).endsWith('/execute')
        ? { ...plan, state: 'succeeded', completedSteps: ['validated', 'transferred'] } : plan);
    }) as typeof fetch;
    try {
      expect(calls).toHaveLength(0);
      const planned = await planNetworkOperation(request);
      expect(calls).toHaveLength(1);
      expect(calls[0].init?.body).toBe(JSON.stringify(request));
      expect((await executeNetworkOperation(planned.operationId)).state).toBe('succeeded');
      expect(calls).toHaveLength(2);
      expect(String(calls[1].input)).toBe('/api/git/network-operations/remote-fetch-one/execute');
    } finally {
      restoreMocks();
    }
  });
});
import type { GitStatus } from './api/types';
import { sessionEvents } from './sessionEvents';
import { gitPushScopeKey, subscribeGitPush } from './gitPushEvents';
import { getRuntimeKey } from './runtime-switch';
import { GitPathUnavailableError } from './api/git-path-diff';
import { onIdleClock } from '@/test/idle-clock';

type FetchCall = {
  input: RequestInfo | URL;
  init?: RequestInit;
};

const previousFetch = globalThis.fetch;
const previousWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');

test('only a confirmed successful push invalidates published PR snapshots', async () => {
  const events: string[] = [];
  const unsubscribe = subscribeGitPush((scope) => { events.push(scope); });
  installWindowMock();
  try {
    globalThis.fetch = Object.assign(async () => Response.json({ error: 'Rejected' }, { status: 500 }), previousFetch);
    await expect(gitPush('/repo')).rejects.toThrow('Rejected');
    expect(events).toEqual([]);
    globalThis.fetch = Object.assign(async () => Response.json({ success: false }), previousFetch);
    await gitPush('/repo');
    expect(events).toEqual([]);
    globalThis.fetch = Object.assign(async () => Response.json({ success: true }), previousFetch);
    await gitPush('/repo');
    expect(events).toEqual([gitPushScopeKey('/repo', getRuntimeKey())]);
    await gitFetch('/repo');
    expect(events).toHaveLength(1);
  } finally {
    unsubscribe();
    restoreMocks();
  }
});

const installFetchMock = () => {
  const calls: FetchCall[] = [];
  globalThis.fetch = (async (input, init) => {
    calls.push({ input, init });
    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
  return calls;
};

const installWindowMock = () => {
  const events = new EventTarget();
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      location: { origin: 'http://localhost:3000' },
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
      dispatchEvent: events.dispatchEvent.bind(events),
    },
  });
};

const restoreMocks = () => {
  globalThis.fetch = previousFetch;
  if (previousWindowDescriptor) {
    Object.defineProperty(globalThis, 'window', previousWindowDescriptor);
  } else {
    delete (globalThis as { window?: Window }).window;
  }
};

const captureError = async (callback: () => Promise<void>): Promise<unknown> => {
  try {
    await callback();
    return null;
  } catch (error) {
    return error;
  }
};

const networkOperation = (
  state: GitNetworkOperation['state'],
  operation: 'push' | 'fetch' | 'pull' | 'sync' | 'clone' = 'push',
  operationId = 'operation-one',
 ) => {
  const base = {
    operationId,
    runtimeIdentity: { id: 'runtime-one', platform: 'web' },
    transport: operation === 'sync' ? {
      fetch: { mode: 'managed', verification: { status: 'verified', method: 'credential' } },
      push: { mode: 'managed', verification: { status: 'verified', method: 'credential' } },
    } : {
      mode: 'managed',
      verification: { status: 'verified', method: 'credential' },
    },
    target: operation === 'clone' ? {
      operation: 'clone',
      remote: { displayUrl: 'https://example.com/team/repo.git', fingerprint: ENDPOINT_FINGERPRINT },
      destination: { displayName: 'repo', fingerprint: DESTINATION_FINGERPRINT },
    } : operation === 'sync' ? {
      operation: 'sync',
      repositoryId: 'repository-one',
      bindingRevision: 2,
      configRevision: 'config-one',
      fetch: {
        name: 'upstream',
        endpoint: { displayUrl: 'https://example.com/team/repo.git', fingerprint: ENDPOINT_FINGERPRINT },
        sourceRef: 'refs/heads/main',
        destinationRef: 'refs/remotes/upstream/main',
      },
      pull: { destinationRef: 'refs/heads/main' },
      push: {
        name: 'origin',
        endpoint: { displayUrl: 'https://example.com/team/repo.git', fingerprint: ENDPOINT_FINGERPRINT },
        sourceRef: 'refs/heads/main',
        destinationRef: 'refs/heads/main',
      },
    } : {
      operation,
      repositoryId: 'repository-one',
      bindingRevision: 2,
      configRevision: 'config-one',
      remote: {
        name: 'origin',
        endpoint: { displayUrl: 'https://example.com/team/repo.git', fingerprint: ENDPOINT_FINGERPRINT },
      },
      sourceRef: 'refs/heads/main',
      destinationRef: 'refs/heads/main',
    },
    completedSteps: state === 'planned' ? [] : ['validated'],
    stepResults: operation === 'sync' && state !== 'planned' && state !== 'running' ? [
      { step: 'fetch', status: 'succeeded' },
      { step: 'pull', status: 'succeeded' },
      { step: 'push', status: state === 'succeeded' ? 'succeeded' : 'failed' },
    ] : undefined,
  };
  if (state === 'failed' || state === 'partial' || state === 'cancelled' || state === 'outcome-unknown' || state === 'conflicted') {
    const code = {
      failed: 'TRANSPORT_FAILED',
      partial: 'TRANSPORT_FAILED',
      cancelled: 'CANCELLED',
      'outcome-unknown': 'OUTCOME_UNKNOWN',
      conflicted: 'CONFLICT',
    }[state];
    return {
      ...base,
      state,
      error: { code, message: 'Safe failure' },
    };
  }
  return { ...base, state };
};

const pushRequest: GitNetworkOperationRequest = {
  operation: 'push',
  directory: '/repo-network',
  repositoryId: 'repository-one',
  bindingRevision: 2,
  configRevision: 'config-one',
  remote: {
    name: 'origin',
    endpoint: { displayUrl: 'https://example.com/team/repo.git', fingerprint: ENDPOINT_FINGERPRINT },
  },
  sourceRef: 'refs/heads/main',
  destinationRef: 'refs/heads/main',
  transportMode: 'managed',
};

const systemPushRequest: GitNetworkOperationRequest = {
  ...pushRequest,
  transportMode: 'system',
};

const syncRequest: GitNetworkOperationRequest = {
  operation: 'sync',
  directory: '/repo-network',
  repositoryId: 'repository-one',
  bindingRevision: 2,
  configRevision: 'config-one',
  fetch: {
    remote: {
      name: 'upstream',
      endpoint: { displayUrl: 'https://example.com/team/repo.git', fingerprint: ENDPOINT_FINGERPRINT },
    },
    sourceRef: 'refs/heads/main',
    destinationRef: 'refs/remotes/upstream/main',
    transportMode: 'managed',
  },
  pull: { destinationRef: 'refs/heads/main' },
  push: {
    remote: {
      name: 'origin',
      endpoint: { displayUrl: 'https://example.com/team/repo.git', fingerprint: ENDPOINT_FINGERPRINT },
    },
    sourceRef: 'refs/heads/main',
    destinationRef: 'refs/heads/main',
    transportMode: 'managed',
  },
};

describe('gitApiHttp worktree bootstrap', () => {
  for (const [code, status] of [
    ['GIT_LFS_CLIENT_MISSING', 'client-missing'],
    ['CHECKOUT_TOO_LARGE', 'invalid'],
  ] as const) test(`preserves structured ${code} hydration failures`, async () => {
    installWindowMock();
    try {
      const failure = {
        status: 'failed', phase: 'directory-created', error: 'Worktree setup failed',
        errorCode: code, updatedAt: 12,
        hydration: {
          status, submodules: [{ path: 'vendor/ready', status: 'succeeded' }],
          lfs: [{ path: '.', status, error: { code, message: 'Worktree setup failed' } }],
        },
      };
      // SAFETY: This test double accepts every fetch call and always returns a Response.
      globalThis.fetch = (async () => Response.json(failure)) as typeof fetch;

      expect(await getGitWorktreeBootstrapStatus('/repository')).toEqual(failure);
    } finally {
      restoreMocks();
    }
  });

  // A bootstrap code the server records but this schema does not list makes
  // `.parse` throw, and the failure toast then shows the validation dump
  // instead of the server's sentence.
  for (const code of ['PATH_LENGTH_LIMIT', 'BRANCH_NAME_CONFLICT'] as const) test(`accepts a ${code} bootstrap failure`, async () => {
    installWindowMock();
    try {
      const failure = {
        status: 'failed', phase: 'directory-created',
        error: 'Git could not create the worktree branch: its name clashes with an existing branch.',
        errorCode: code, updatedAt: 12,
      };
      // SAFETY: This test double accepts every fetch call and always returns a Response.
      globalThis.fetch = (async () => Response.json(failure)) as typeof fetch;

      expect(await getGitWorktreeBootstrapStatus('/repository')).toEqual(failure);
    } finally {
      restoreMocks();
    }
  });
});

test('nested repository discovery scopes the workspace to the requested root and reads whether the walk was complete', async () => {
  installWindowMock();
  const root = '/projects/plugin collection';
  const repositories = [`${root}/first`, `${root}/second`];
  let complete: boolean | undefined;
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost');
    expect(url.pathname).toBe('/api/fs/git-dirs');
    expect(url.searchParams.get('path')).toBe(root);
    if (url.searchParams.get('directory') !== root) {
      return Response.json({ error: 'Path is outside of active workspace' }, { status: 400 });
    }
    return Response.json({
      repositories: repositories.map((path, index) => ({
        path,
        kind: index === 0 ? 'submodule' : 'nested',
        lastActivity: index === 0 ? 1700000000000 : null,
      })),
      complete,
    });
  }, previousFetch);
  try {
    const entries = new Map([
      [repositories[0]!, { path: repositories[0]!, kind: 'submodule' as const, lastActivity: 1700000000000 }],
      [repositories[1]!, { path: repositories[1]!, kind: 'nested' as const, lastActivity: null }],
    ]);
    complete = true;
    expect(await listGitDirectories(root)).toEqual({ repositories, completeness: 'complete', entries });
    complete = false;
    expect(await listGitDirectories(root)).toEqual({ repositories, completeness: 'incomplete', entries });
    // An older server answers without the field: that is neither of the two.
    complete = undefined;
    expect(await listGitDirectories(root)).toEqual({ repositories, completeness: 'unknown', entries });
  } finally {
    restoreMocks();
  }
});

describe('gitApiHttp index mutations', () => {
  test('sends bulk stage payloads as paths, each by its exact name', async () => {
    installWindowMock();
    const calls = installFetchMock();
    try {
      await stageGitFiles('/repo', ['note', 'note ', ' lead', '  ']);

      expect(calls).toHaveLength(1);
      expect(String(calls[0].input)).toBe('/api/git/stage?directory=%2Frepo');
      expect(calls[0].init?.method).toBe('POST');
      expect(JSON.parse(String(calls[0].init?.body))).toEqual({ paths: ['note', 'note ', ' lead', '  '] });
    } finally {
      restoreMocks();
    }
  });

  test('sends bulk unstage payloads as paths, each by its exact name', async () => {
    installWindowMock();
    const calls = installFetchMock();
    try {
      await unstageGitFiles('/repo', ['note', 'note ', ' lead', '  ']);

      expect(calls).toHaveLength(1);
      expect(String(calls[0].input)).toBe('/api/git/unstage?directory=%2Frepo');
      expect(calls[0].init?.method).toBe('POST');
      expect(JSON.parse(String(calls[0].init?.body))).toEqual({ paths: ['note', 'note ', ' lead', '  '] });
    } finally {
      restoreMocks();
    }
  });

  test('single-file helpers use the bulk paths payload shape', async () => {
    installWindowMock();
    const calls = installFetchMock();
    try {
      await stageGitFile('/repo', 'a.ts');
      await unstageGitFile('/repo', 'b.ts');

      expect(JSON.parse(String(calls[0].init?.body))).toEqual({ paths: ['a.ts'] });
      expect(JSON.parse(String(calls[1].init?.body))).toEqual({ paths: ['b.ts'] });
    } finally {
      restoreMocks();
    }
  });

  test('rejects empty bulk path lists before fetching', async () => {
    installWindowMock();
    const calls = installFetchMock();
    try {
      const stageError = await captureError(() => stageGitFiles('/repo', ['', '']));
      const unstageError = await captureError(() => unstageGitFiles('/repo', []));

      expect(stageError).toBeInstanceOf(Error);
      expect((stageError as Error).message).toBe('path is required to stage git changes');
      expect(unstageError).toBeInstanceOf(Error);
      expect((unstageError as Error).message).toBe('path is required to unstage git changes');
      expect(calls).toHaveLength(0);
    } finally {
      restoreMocks();
    }
  });
});

describe('gitApiHttp branch comparisons', () => {
  test('sends commit hashes and rename paths without trimming and rejects incomplete commit lists', async () => {
    installWindowMock();
    const urls: URL[] = [];
    globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost');
      urls.push(url);
      return Response.json(url.pathname.endsWith('/commit-diff') ? { diff: 'commit patch' } : { files: [{ path: 'incomplete' }] });
    }, previousFetch);
    try {
      const hash = 'a'.repeat(40);
      expect(await getGitCommitDiff('/repo', { hash, path: ' new\nfile.ts', previousPath: 'old.ts', contextLines: 20 }))
        .toEqual({ diff: 'commit patch' });
      expect(urls[0].pathname).toBe('/api/git/commit-diff');
      expect(urls[0].searchParams.get('hash')).toBe(hash);
      expect(urls[0].searchParams.get('path')).toBe(' new\nfile.ts');
      expect(urls[0].searchParams.get('previousPath')).toBe('old.ts');
      expect(urls[0].searchParams.get('context')).toBe('20');
      await expect(getCommitFiles('/repo', hash)).rejects.toThrow();
      await expect(getGitLog('/repo', { maxCount: 50, to: 'refs/heads/feature' })).rejects.toThrow();
      expect(urls[2].searchParams.get('maxCount')).toBe('50');
      expect(urls[2].searchParams.get('to')).toBe('refs/heads/feature');
      expect(urls[2].searchParams.has('all')).toBe(false);
    } finally {
      restoreMocks();
    }
  });

  test('sends the exact selected refs and working-tree option to both range endpoints', async () => {
    installWindowMock();
    const urls: URL[] = [];
    globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost');
      urls.push(url);
      return Response.json(url.pathname.endsWith('/range-files')
        ? { files: [{ path: 'new.ts', status: 'A' }] }
        : { diff: 'current patch' });
    }, previousFetch);
    try {
      const options = { base: 'refs/heads/parent', head: 'child', includeWorkingTree: true };
      expect(await getGitRangeDiff('/repo', options)).toEqual({ diff: 'current patch' });
      expect(await getGitRangeFiles('/repo', options)).toEqual([{ path: 'new.ts', status: 'A' }]);
      expect(urls).toHaveLength(2);
      for (const url of urls) {
        expect(url.searchParams.get('base')).toBe('refs/heads/parent');
        expect(url.searchParams.get('head')).toBe('child');
        expect(url.searchParams.get('includeWorkingTree')).toBe('true');
      }
    } finally {
      restoreMocks();
    }
  });

  test('rejects malformed file lists and preserves the server ref error', async () => {
    installWindowMock();
    globalThis.fetch = Object.assign(async () => Response.json({ files: [{ path: 'new.ts' }] }), previousFetch);
    const options = { base: 'missing', head: 'child', includeWorkingTree: true };
    try {
      await expect(getGitRangeFiles('/repo', options)).rejects.toThrow();
      globalThis.fetch = Object.assign(async () => Response.json({ error: 'Fetch the selected ref first.' }, { status: 500 }), previousFetch);
      await expect(getGitRangeDiff('/repo', options)).rejects.toThrow('Fetch the selected ref first.');
      await expect(getGitRangeFiles('/repo', options)).rejects.toThrow('Fetch the selected ref first.');
    } finally {
      restoreMocks();
    }
  });

  test('reports a status path that no longer resolves as unavailable, not as a failed request', async () => {
    installWindowMock();
    try {
      for (const [status, code] of [[404, 'path_not_found'], [422, 'nested_repository']] as const) {
        globalThis.fetch = Object.assign(async () => Response.json({ error: `unavailable: ${code}`, code }, { status }), previousFetch);
        for (const request of [() => getGitDiff('/repo', { path: 'nested/' }), () => getGitFileDiff('/repo', { path: 'nested/' })]) {
          const error = await captureError(async () => { await request(); });
          expect(error instanceof GitPathUnavailableError ? [error.reason, error.message] : error).toEqual([code, `unavailable: ${code}`]);
        }
      }
      // A 404 without the route's body is some other failure.
      globalThis.fetch = Object.assign(async () => new Response('Not Found', { status: 404, statusText: 'Not Found' }), previousFetch);
      const error = await captureError(async () => { await getGitDiff('/repo', { path: 'file.ts' }); });
      expect(error instanceof GitPathUnavailableError).toBe(false);
      expect(error instanceof Error ? error.message : error).toBe('Failed to get git diff: Not Found');
    } finally {
      restoreMocks();
    }
  });

  test('rejects non-repository reads with the message shown by diff error views', async () => {
    installWindowMock();
    globalThis.fetch = Object.assign(async () => Response.json({ code: 'not_repository', error: 'This directory is not a Git repository.' }, { status: 409 }), previousFetch);
    try {
      for (const request of [
        () => getGitDiff('/plain', { path: 'file.ts' }),
        () => getGitFileDiff('/plain', { path: 'file.ts' }),
        () => getGitDiffs('/plain', { paths: ['z.ts', 'a.ts'] }),
      ]) {
        await expect(request()).rejects.toThrow('This directory is not a Git repository.');
      }
    } finally {
      restoreMocks();
    }
  });

  test('reads many paths in requests of at most 1000 and keeps each entry in order', async () => {
    installWindowMock();
    const bodies: Array<z.infer<typeof diffsRequestSchema>> = [];
    try {
      globalThis.fetch = Object.assign(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const body = diffsRequestSchema.parse(JSON.parse(String(init?.body)));
        bodies.push(body);
        return Response.json({ diffs: body.paths.map((path) => path === 'gone.ts'
          ? { path, error: 'Path not found', code: 'path_not_found' }
          : { path, diff: `patch ${path}` }) });
      }, previousFetch);
      const paths = [...Array.from({ length: 1001 }, (_, index) => `f${index}.ts`), 'gone.ts'];
      const entries = await getGitDiffs('/repo', { paths, staged: true, contextLines: 3 });
      expect(bodies.map((body) => body.paths.length)).toEqual([1000, 2]);
      expect(bodies[0]).toMatchObject({ staged: true, context: 3 });
      expect(entries.map((entry) => entry.path)).toEqual(paths);
      expect(entries[0]).toEqual({ path: 'f0.ts', ok: true, diff: { diff: 'patch f0.ts', submodule: null } });
      expect(entries.at(-1)).toEqual({ path: 'gone.ts', ok: false, error: 'Path not found', reason: 'path_not_found' });

      globalThis.fetch = Object.assign(async () => new Response('Not Found', { status: 404, statusText: 'Not Found' }), previousFetch);
      await expect(getGitDiffs('/repo', { paths: ['a.ts'] })).rejects.toThrow('Failed to get git diffs: Not Found');
    } finally {
      restoreMocks();
    }
  });

  test('carries submodule state and treats its absence from an older server as an ordinary path', async () => {
    installWindowMock();
    const submodule = { headCommit: 'a'.repeat(40), indexCommit: 'a'.repeat(40), worktreeCommit: 'a'.repeat(40), hasTrackedChanges: false, hasUntrackedFiles: true, hasConflict: false };
    try {
      globalThis.fetch = Object.assign(async () => Response.json({ diff: '', submodule }), previousFetch);
      expect(await getGitDiff('/repo', { path: 'sub' })).toEqual({ diff: '', submodule });
      globalThis.fetch = Object.assign(async () => Response.json({ diff: 'patch' }), previousFetch);
      expect(await getGitDiff('/repo', { path: 'file.ts' })).toEqual({ diff: 'patch', submodule: null });
      globalThis.fetch = Object.assign(async () => Response.json({ original: 'a', modified: 'b', path: 'file.ts', isBinary: false }), previousFetch);
      expect(await getGitFileDiff('/repo', { path: 'file.ts' })).toEqual({ original: 'a', modified: 'b', path: 'file.ts', isBinary: false, submodule: null });
    } finally {
      restoreMocks();
    }
  });
});

describe('gitApiHttp status cache', () => {
  test('a Git refresh hint invalidates the cached status before listeners fetch', async () => {
    installWindowMock();
    let statusRequestCount = 0;
    globalThis.fetch = async () => {
      statusRequestCount += 1;
      return jsonResponse(statusPayload({ behind: statusRequestCount }));
    };

    try {
      const directory = '/repo-cache-tool-mutation';
      const first = await getGitStatus(directory);
      sessionEvents.requestGitRefresh({ directory });
      const afterMutation = await getGitStatus(directory);

      expect(first.behind).toBe(1);
      expect(afterMutation.behind).toBe(2);
      expect(statusRequestCount).toBe(2);
    } finally {
      restoreMocks();
    }
  });

  test('invalidates cached status after fetch', async () => {
    installWindowMock();
    const calls: FetchCall[] = [];
    let statusRequestCount = 0;
    // SAFETY: This test double implements the fetch arguments and always returns a Response.
    globalThis.fetch = (async (input, init) => {
      calls.push({ input, init });
      const url = String(input);
      if (url.startsWith('/api/git/status')) {
        statusRequestCount += 1;
        return new Response(JSON.stringify({
          current: 'main',
          tracking: 'origin/main',
          ahead: 0,
          behind: statusRequestCount === 1 ? 0 : 2,
          files: [],
          isClean: true,
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    try {
      const directory = '/repo-cache-fetch';
      const first = await getGitStatus(directory);
      const cached = await getGitStatus(directory);
      await gitFetch(directory, { remote: 'origin' });
      const afterFetch = await getGitStatus(directory);

      expect(first.behind).toBe(0);
      expect(cached.behind).toBe(0);
      expect(afterFetch.behind).toBe(2);
      expect(statusRequestCount).toBe(2);
      expect(calls.map((call) => String(call.input))).toEqual([
        '/api/git/status?directory=%2Frepo-cache-fetch',
        '/api/git/fetch?directory=%2Frepo-cache-fetch',
        '/api/git/status?directory=%2Frepo-cache-fetch',
      ]);
    } finally {
      restoreMocks();
    }
  });

  test('fresh status bypasses an unexpired cached snapshot', async () => {
    installWindowMock();
    let statusRequestCount = 0;
    globalThis.fetch = (async () => {
      statusRequestCount += 1;
      return jsonResponse(statusPayload({ behind: statusRequestCount }));
    }) as typeof fetch;

    try {
      const directory = '/repo-cache-fresh';
      const first = await getGitStatus(directory);
      const cached = await getGitStatus(directory);
      const fresh = await getGitStatus(directory, { fresh: true });

      expect(first.behind).toBe(1);
      expect(cached.behind).toBe(1);
      expect(fresh.behind).toBe(2);
      expect(statusRequestCount).toBe(2);
    } finally {
      restoreMocks();
    }
  });

  test('fresh status cannot be replaced in cache by an older in-flight response', async () => {
    installWindowMock();
    const statusResolvers: Array<(response: Response) => void> = [];
    // SAFETY: the mock accepts the same arguments as fetch and always returns
    // a pending Response promise controlled by this test.
    globalThis.fetch = (async () => new Promise<Response>((resolve) => {
      statusResolvers.push(resolve);
    })) as typeof fetch;

    try {
      const directory = '/repo-cache-fresh-race';
      const older = getGitStatus(directory);
      await new Promise((resolve) => setTimeout(resolve, 0));
      const fresh = getGitStatus(directory, { fresh: true });
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(statusResolvers).toHaveLength(2);
      statusResolvers[1](jsonResponse(statusPayload({ current: 'fresh' })));
      statusResolvers[0](jsonResponse(statusPayload({ current: 'stale' })));

      expect((await fresh).current).toBe('fresh');
      expect((await older).current).toBe('stale');
      expect((await getGitStatus(directory)).current).toBe('fresh');
      expect(statusResolvers).toHaveLength(2);
    } finally {
      restoreMocks();
    }
  });
});

const statusPayload = (overrides: Partial<GitStatus> = {}): GitStatus => ({
  current: 'main',
  tracking: null,
  ahead: 0,
  behind: 0,
  files: [],
  isClean: true,
  ...overrides,
});

const jsonResponse = <T>(payload: T) => new Response(JSON.stringify(payload), {
  status: 200,
  headers: { 'Content-Type': 'application/json' },
});

const installStatusMutationFetchMock = () => {
  // SAFETY: `statusUrls` starts empty and only ever receives request URLs, which
  // are strings; the annotation names that element type up front.
  const mock = {
    statusUrls: [] as string[],
    behind: 0,
  };
  // SAFETY: the mock receives only the (input, init) pair production code passes
  // and always resolves to a Response, so it honours the fetch contract; the
  // assertion supplies the overload signatures a plain arrow function cannot.
  globalThis.fetch = (async (input) => {
    const url = String(input);
    if (url.startsWith('/api/git/status')) {
      mock.statusUrls.push(url);
      return jsonResponse(statusPayload({ behind: mock.behind }));
    }
    return jsonResponse({ success: true });
  }) as typeof fetch;
  return mock;
};

/**
 * Seeds the status cache, performs the mutation, and asserts the next status
 * read issues a fresh request that observes the post-mutation state instead of
 * serving the pre-mutation cache entry.
 */
const expectStatusInvalidatedBy = async <T>(
  directory: string,
  mutate: () => Promise<T>
): Promise<void> => {
  const mock = installStatusMutationFetchMock();

  const seeded = await getGitStatus(directory);
  expect(seeded.behind).toBe(0);

  mock.behind = 2;
  const cached = await getGitStatus(directory);
  expect(cached.behind).toBe(0);
  expect(mock.statusUrls).toHaveLength(1);

  await mutate();

  const refreshed = await getGitStatus(directory);
  expect(refreshed.behind).toBe(2);
  expect(mock.statusUrls).toHaveLength(2);
};

describe('gitApiHttp post-mutation status invalidation (#2281)', () => {
  test('checkout and branch mutations invalidate cached status', async () => {
    installWindowMock();
    try {
      await expectStatusInvalidatedBy('/repo-2281-checkout', () => checkoutBranch('/repo-2281-checkout', 'feature'));
      await expectStatusInvalidatedBy('/repo-2281-create-branch', () => createBranch('/repo-2281-create-branch', 'feature/new'));
      await expectStatusInvalidatedBy('/repo-2281-rename-branch', () => renameBranch('/repo-2281-rename-branch', 'old', 'new'));
      await expectStatusInvalidatedBy('/repo-2281-delete-branch', () => deleteGitBranch('/repo-2281-delete-branch', { branch: 'feature/old' }));
    } finally {
      restoreMocks();
    }
  });

  test('stash lifecycle mutations invalidate cached status', async () => {
    installWindowMock();
    try {
      await expectStatusInvalidatedBy('/repo-2281-stash', () => stashGitChanges('/repo-2281-stash', { message: 'WIP' }));
      await expectStatusInvalidatedBy('/repo-2281-stash-apply', () => applyGitStash('/repo-2281-stash-apply', { ref: 'stash@{0}' }));
      await expectStatusInvalidatedBy('/repo-2281-stash-pop', () => popGitStash('/repo-2281-stash-pop', { ref: 'a'.repeat(40) }));
      await expectStatusInvalidatedBy('/repo-2281-stash-drop', () => dropGitStash('/repo-2281-stash-drop', { ref: 'a'.repeat(40) }));
    } finally {
      restoreMocks();
    }
  });

  for (const [action, mutate] of [['apply', applyGitStash], ['pop', popGitStash]] as const) {
    for (const failure of ['transport rejection', 'server error', 'truncated success body']) {
      test(`stash ${action} invalidates cached status after a ${failure} without retrying`, async () => {
        installWindowMock();
        try {
          const directory = `/repo-stash-${action}-${failure}`;
          await expectStatusInvalidatedBy(directory, async () => {
            const statusFetch = globalThis.fetch;
            let attempts = 0;
            globalThis.fetch = async (input, init) => {
              if (!String(input).startsWith(`/api/git/stash/${action}?`)) return statusFetch(input, init);
              attempts += 1;
              if (failure === 'transport rejection') throw new Error('Stash reply lost');
              if (failure === 'truncated success body') {
                let sentPrefix = false;
                const body = new ReadableStream<Uint8Array>({
                  pull(controller) {
                    if (sentPrefix) {
                      controller.error(new Error('Stash response body interrupted'));
                      return;
                    }
                    controller.enqueue(new TextEncoder().encode('{"success":'));
                    sentPrefix = true;
                  },
                });
                return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
              }
              return Response.json({ error: 'Stash operation failed' }, { status: 500 });
            };
            await expect(mutate(directory, { ref: 'a'.repeat(40) })).rejects.toThrow();
            expect(attempts).toBe(1);
          });
        } finally {
          restoreMocks();
        }
      });
    }
  }

  test('merge and rebase lifecycle mutations invalidate cached status', async () => {
    installWindowMock();
    try {
      await expectStatusInvalidatedBy('/repo-2281-merge', () => merge('/repo-2281-merge', { branch: 'feature' }));
      await expectStatusInvalidatedBy('/repo-2281-merge-abort', () => abortMerge('/repo-2281-merge-abort'));
      await expectStatusInvalidatedBy('/repo-2281-merge-continue', () => continueMerge('/repo-2281-merge-continue'));
      await expectStatusInvalidatedBy('/repo-2281-rebase', () => rebase('/repo-2281-rebase', { onto: 'main' }));
      await expectStatusInvalidatedBy('/repo-2281-rebase-abort', () => abortRebase('/repo-2281-rebase-abort'));
      await expectStatusInvalidatedBy('/repo-2281-rebase-continue', () => continueRebase('/repo-2281-rebase-continue'));
    } finally {
      restoreMocks();
    }
  });

  test('history mutations invalidate cached status', async () => {
    installWindowMock();
    try {
      await expectStatusInvalidatedBy('/repo-2281-checkout-commit', () => checkoutCommit('/repo-2281-checkout-commit', 'abc123'));
      await expectStatusInvalidatedBy('/repo-2281-cherry-pick', () => cherryPick('/repo-2281-cherry-pick', 'abc123'));
      await expectStatusInvalidatedBy('/repo-2281-revert-commit', () => revertCommit('/repo-2281-revert-commit', 'abc123'));
      await expectStatusInvalidatedBy('/repo-2281-reset', () => resetToCommit('/repo-2281-reset', 'abc123', 'mixed'));
    } finally {
      restoreMocks();
    }
  });

  test('remote-side mutations invalidate cached status', async () => {
    installWindowMock();
    try {
      await expectStatusInvalidatedBy('/repo-2281-remove-remote', () => removeRemote('/repo-2281-remove-remote', { remote: 'origin' }));
    } finally {
      restoreMocks();
    }
  });

  test('a failed mutation does not invalidate cached status', async () => {
    installWindowMock();
    const statusUrls: string[] = [];
    // SAFETY: see installStatusMutationFetchMock - the mock honours the fetch
    // contract; the assertion supplies its overload signatures.
    globalThis.fetch = (async (input) => {
      const url = String(input);
      if (url.startsWith('/api/git/status')) {
        statusUrls.push(url);
        return jsonResponse(statusPayload());
      }
      return new Response(JSON.stringify({ error: 'checkout failed' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    try {
      const directory = '/repo-2281-failed-checkout';
      await getGitStatus(directory);

      const error = await captureError(async () => {
        await checkoutBranch(directory, 'feature');
      });
      expect(error).toBeInstanceOf(Error);
      // SAFETY: the assertion above established that `error` is an Error.
      expect((error as Error).message).toBe('checkout failed');

      await getGitStatus(directory);
      expect(statusUrls).toHaveLength(1);
    } finally {
      restoreMocks();
    }
  });

  test('a status request admitted before a mutation cannot satisfy the post-mutation refresh', async () => {
    installWindowMock();
    const statusResolvers: Array<(response: Response) => void> = [];
    const statusUrls: string[] = [];
    // SAFETY: see installStatusMutationFetchMock - the mock honours the fetch
    // contract; the assertion supplies its overload signatures.
    globalThis.fetch = (async (input) => {
      const url = String(input);
      if (url.startsWith('/api/git/status')) {
        statusUrls.push(url);
        return new Promise<Response>((resolve) => {
          statusResolvers.push(resolve);
        });
      }
      return jsonResponse({ success: true });
    }) as typeof fetch;

    try {
      const directory = '/repo-2281-deferred';
      const preMutationRead = getGitStatus(directory);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(statusUrls).toHaveLength(1);

      await checkoutBranch(directory, 'feature');

      const postMutationRead = getGitStatus(directory);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(statusUrls).toHaveLength(2);

      statusResolvers[1](jsonResponse(statusPayload({ current: 'feature' })));
      statusResolvers[0](jsonResponse(statusPayload({ current: 'main' })));

      const [preMutationStatus, postMutationStatus] = await Promise.all([preMutationRead, postMutationRead]);
      expect(preMutationStatus.current).toBe('main');
      expect(postMutationStatus.current).toBe('feature');

      // The late pre-mutation response must not repopulate the cache.
      const cachedRead = await getGitStatus(directory);
      expect(cachedRead.current).toBe('feature');
      expect(statusUrls).toHaveLength(2);
    } finally {
      restoreMocks();
    }
  });
});

describe('gitApiHttp network operations', () => {
  test('serializes plan and execute routes and invalidates status only after successful execute', async () => {
    installWindowMock();
    const calls: FetchCall[] = [];
    let statusRequestCount = 0;
    // SAFETY: This test double implements the fetch arguments and always returns a Response.
    globalThis.fetch = (async (input, init) => {
      calls.push({ input, init });
      const url = String(input);
      if (url.startsWith('/api/git/status')) {
        statusRequestCount += 1;
        return Response.json({
          current: 'main', tracking: null, ahead: 0, behind: statusRequestCount, files: [], isClean: true,
        });
      }
      if (url.endsWith('/execute')) return Response.json(networkOperation('succeeded', 'push', 'operation-success'));
      return Response.json(networkOperation('planned', 'push', 'operation-success'));
    }) as typeof fetch;

    try {
      await getGitStatus(pushRequest.directory);
      const plan = await planNetworkOperation(pushRequest);
      await executeNetworkOperation(plan.operationId);
      const status = await getGitStatus(pushRequest.directory);

      expect(status.behind).toBe(2);
      expect(String(calls[1].input)).toBe('/api/git/network-operations');
      expect(calls[1].init?.method).toBe('POST');
      expect(JSON.parse(String(calls[1].init?.body))).toEqual(pushRequest);
      expect(String(calls[2].input)).toBe('/api/git/network-operations/operation-success/execute');
    } finally {
      restoreMocks();
    }
  });

  test("a fork destination for a machine's checkout is asked of that machine, naming the folder by the machine's own path", async () => {
    installWindowMock();
    const calls: FetchCall[] = [];
    // SAFETY: This test double implements the fetch arguments and always returns a Response.
    globalThis.fetch = (async (input, init) => {
      calls.push({ input, init });
      return Response.json({ error: 'stop here', code: 'NOT_FOUND' }, { status: 404 });
    }) as typeof fetch;
    const key = '/nodes/f0f00f5875a1/home/me/repo-network';
    try {
      await issueContributorDestination({
        directory: key, repositoryId: 'repository-one', bindingRevision: 2, configRevision: 'config-one', provenanceRevision: 1,
        remote: pushRequest.remote, sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/main', transportMode: 'managed',
      }).catch(() => undefined);
      expect(new Headers(calls[0]?.init?.headers).get('x-opencode-directory')).toBe(encodeURIComponent(key));
      expect(JSON.parse(String(calls[0]?.init?.body)).directory).toBe('/home/me/repo-network');
    } finally {
      restoreMocks();
    }
  });

  test("a start folder in a machine worktree is checked on that machine, with the paths in the body for the hub to translate", async () => {
    installWindowMock();
    const calls: FetchCall[] = [];
    // SAFETY: This test double implements the fetch arguments and always returns a Response.
    globalThis.fetch = (async (input, init) => {
      calls.push({ input, init });
      return Response.json({ valid: true, insideWorktreeRoot: true, resolvedWorktreeRoot: null, resolvedCwd: null });
    }) as typeof fetch;
    const root = '/nodes/f0f00f5875a1/home/me/.wt/fix';
    try {
      await validateWorktreeDirectory(`${root}/backend`, root);
      expect(new Headers(calls[0]?.init?.headers).get('x-opencode-directory')).toBe(encodeURIComponent(root));
      expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ directory: `${root}/backend`, worktreeRoot: root });
    } finally {
      restoreMocks();
    }
  });

  test("a push on another machine goes to that machine, plan and execution alike, and names the folder by the machine's own path", async () => {
    installWindowMock();
    const calls: FetchCall[] = [];
    // SAFETY: This test double implements the fetch arguments and always returns a Response.
    globalThis.fetch = (async (input, init) => {
      calls.push({ input, init });
      if (String(input).endsWith('/execute')) return Response.json(networkOperation('succeeded', 'push', 'operation-machine'));
      return Response.json(networkOperation('planned', 'push', 'operation-machine'));
    }) as typeof fetch;
    const key = '/nodes/f0f00f5875a1/home/me/repo-network';
    try {
      const plan = await planNetworkOperation({ ...pushRequest, directory: key });
      await executeNetworkOperation(plan.operationId);
      const routed = calls.map((call) => new Headers(call.init?.headers).get('x-opencode-directory'));
      expect(routed).toEqual([encodeURIComponent(key), encodeURIComponent(key)]);
      expect(JSON.parse(String(calls[0].init?.body)).directory).toBe('/home/me/repo-network');
    } finally {
      restoreMocks();
    }
  });

  test('plans a System push and keeps its unverified transport in the public plan', async () => {
    installWindowMock();
    const calls: FetchCall[] = [];
    globalThis.fetch = (async (input, init) => {
      calls.push({ input, init });
      return Response.json({
        ...networkOperation('planned', 'push', 'operation-system-ack'),
        transport: { mode: 'system', verification: { status: 'unverified', reason: 'system-credentials' } },
      });
    }) as typeof fetch;
    try {
      await planNetworkOperation(systemPushRequest);
      expect(JSON.parse(String(calls[0].init?.body))).toEqual(systemPushRequest);
    } finally {
      restoreMocks();
    }
  });

  test('validates separate sync targets and complete terminal step results', async () => {
    installWindowMock();
    let terminal = false;
    // SAFETY: This test double implements the fetch arguments and always returns a Response.
    globalThis.fetch = (async (input) => {
      if (String(input).endsWith('/execute')) terminal = true;
      return Response.json(networkOperation(terminal ? 'succeeded' : 'planned', 'sync', 'operation-sync'));
    }) as typeof fetch;
    try {
      const plan = await planNetworkOperation(syncRequest);
      if (plan.target.operation !== 'sync') throw new Error('Expected sync target');
      expect(plan.target.fetch.name).toBe('upstream');
      expect(plan.target.fetch.destinationRef).toBe('refs/remotes/upstream/main');
      expect(plan.target.push.name).toBe('origin');
      expect(plan.target.push.destinationRef).toBe('refs/heads/main');
      const result = await executeNetworkOperation(plan.operationId);
      expect(result.state).toBe('succeeded');
      expect(result.stepResults?.map(({ step, status }) => ({ step, status }))).toEqual([
        { step: 'fetch', status: 'succeeded' },
        { step: 'pull', status: 'succeeded' },
        { step: 'push', status: 'succeeded' },
      ]);
    } finally {
      restoreMocks();
    }
  });

  test('does not invalidate untracked status reads', async () => {
    installWindowMock();
    let statusRequestCount = 0;
    // SAFETY: This test double implements the fetch arguments and always returns a Response.
    globalThis.fetch = (async (input) => {
      if (String(input).startsWith('/api/git/status')) {
        statusRequestCount += 1;
        return Response.json({
          current: 'main', tracking: null, ahead: 0, behind: 0, files: [], isClean: true,
        });
      }
      return Response.json(networkOperation('succeeded'));
    }) as typeof fetch;

    try {
      await getGitStatus('/repo-network-poll');
      await getNetworkOperation('operation-one');
      await cancelNetworkOperation('operation-one');
      await getGitStatus('/repo-network-poll');
      expect(statusRequestCount).toBe(1);
    } finally {
      restoreMocks();
    }
  });

  test('does not invalidate status after a failed execute response', async () => {
    installWindowMock();
    let statusRequestCount = 0;
    const request = { ...pushRequest, directory: '/repo-network-failed' };
    // SAFETY: This test double implements the fetch arguments and always returns a Response.
    globalThis.fetch = (async (input) => {
      const url = String(input);
      if (url.startsWith('/api/git/status')) {
        statusRequestCount += 1;
        return Response.json({
          current: 'main', tracking: null, ahead: 0, behind: 0, files: [], isClean: true,
        });
      }
      if (url.endsWith('/execute')) return Response.json(networkOperation('failed', 'push', 'operation-failed'));
      return Response.json(networkOperation('planned', 'push', 'operation-failed'));
    }) as typeof fetch;

    try {
      await getGitStatus(request.directory);
      const plan = await planNetworkOperation(request);
      await executeNetworkOperation(plan.operationId);
      await getGitStatus(request.directory);
      expect(statusRequestCount).toBe(1);
    } finally {
      restoreMocks();
    }
  });

  test('rejects malformed or non-redacted operation responses', async () => {
    installWindowMock();
    // SAFETY: This test double accepts every fetch call and always returns a Response.
    globalThis.fetch = (async () => Response.json({
      ...networkOperation('planned'),
      rawEndpoint: 'https://token@example.com/team/repo.git',
    })) as typeof fetch;

    try {
      const error = await captureError(async () => {
        await planNetworkOperation(pushRequest);
      });
      expect(error).toBeInstanceOf(Error);
    } finally {
      restoreMocks();
    }
  });

  test('rejects credential and query-bearing endpoint displays in tracked and reloaded snapshots', async () => {
    installWindowMock();
    const unsafeDisplays = [
      'https://user@example.com/team/repo.git',
      'https://example.com/team/repo.git?access_token=secret',
      'ssh://example.com/team/repo.git#private',
      'git@example.com:team/repo.git?access_token=secret',
    ];
    try {
      for (const [index, displayUrl] of unsafeDisplays.entries()) {
        const operationId = `operation-unsafe-${index}`;
        const base = networkOperation('planned', 'push', operationId);
        if (base.target.operation !== 'push') throw new Error('Expected push operation fixture');
        const remote = base.target.remote;
        if (!remote) throw new Error('Expected push remote fixture');
        const unsafe = {
          ...base,
          target: {
            ...base.target,
            remote: {
              ...remote,
              endpoint: { ...remote.endpoint, displayUrl },
            },
          },
        };
        globalThis.fetch = (async () => Response.json(unsafe)) as typeof fetch;
        await expect(planNetworkOperation(pushRequest)).rejects.toThrow();
        await expect(getNetworkOperation(operationId)).rejects.toThrow();
      }
    } finally {
      restoreMocks();
    }
  });

  test('accepts a strict SCP endpoint display in tracked and reloaded snapshots', async () => {
    installWindowMock();
    const operationId = 'operation-scp-display';
    const scpRequest: GitNetworkOperationRequest = {
      ...pushRequest,
      forceWithLease: { expectedRemoteSha: 'a'.repeat(40) },
      remote: {
        name: 'origin',
        endpoint: { displayUrl: 'git@example.com:team/repo.git', fingerprint: ENDPOINT_FINGERPRINT },
      },
    };
    const scpTarget = {
      operation: 'push' as const,
      repositoryId: scpRequest.repositoryId,
      bindingRevision: scpRequest.bindingRevision,
      configRevision: scpRequest.configRevision,
      remote: scpRequest.remote,
      sourceRef: scpRequest.sourceRef,
      destinationRef: scpRequest.destinationRef,
      forceWithLease: scpRequest.forceWithLease,
    };
    const scpOperation: GitNetworkOperationPlan = {
      operationId,
      runtimeIdentity: { id: 'runtime-one', platform: 'web' },
      transport: { mode: 'managed', verification: { status: 'verified', method: 'credential' } },
      target: scpTarget,
      completedSteps: [],
      state: 'planned',
    };
    let trackedReads = 0;
    globalThis.fetch = (async (input) => {
      if (String(input).includes(operationId)) {
        trackedReads += 1;
        if (trackedReads === 1) return Response.json({
          ...scpOperation,
          state: 'running',
          transport: {
            ...scpOperation.transport,
            actor: { kind: 'provider', provider: 'github', instance: 'github.com', accountId: 'github.com#42' },
          },
        });
        const target = { ...scpTarget, forceWithLease: undefined };
        return Response.json({
          ...scpOperation,
          state: 'outcome-unknown',
          error: { code: 'OUTCOME_UNKNOWN', message: 'Inspect repository state' },
          target: {
            ...target,
            remote: { ...target.remote, endpoint: { ...target.remote.endpoint, displayUrl: 'example.com:team/repo.git' } },
          },
        });
      }
      if (String(input).includes('operation-untracked-scp')) {
        return Response.json({ ...scpOperation, operationId: 'operation-untracked-scp' });
      }
      return Response.json(scpOperation);
    }) as typeof fetch;
    try {
      expect((await planNetworkOperation(scpRequest)).operationId).toBe(operationId);
      expect((await getNetworkOperation(operationId)).state).toBe('running');
      expect((await getNetworkOperation(operationId)).state).toBe('outcome-unknown');
      const reloaded = await getNetworkOperation('operation-untracked-scp');
      expect(reloaded.target.operation).toBe('push');
      if (reloaded.target.operation === 'push') {
        expect(reloaded.target.remote.endpoint.displayUrl).toBe('git@example.com:team/repo.git');
      }
    } finally {
      restoreMocks();
    }
  });

  test('preserves strict route error codes and rejects malformed error envelopes', async () => {
    installWindowMock();
    try {
      // SAFETY: This test double accepts every fetch call and always returns a Response.
      globalThis.fetch = (async () => Response.json({
        error: 'Git network operations are unavailable',
        code: 'RUNTIME_UNSUPPORTED',
      }, { status: 501 })) as typeof fetch;
      const routeError = await captureError(async () => {
        await executeNetworkOperation('operation-one');
      });
      expect(routeError).toBeInstanceOf(GitNetworkOperationRequestError);
      if (!(routeError instanceof GitNetworkOperationRequestError)) {
        throw new Error('Expected a typed Git network operation error');
      }
      expect(routeError.code).toBe('RUNTIME_UNSUPPORTED');
      expect(routeError.message).toBe('Git network operations are unavailable');
      expect(routeError.status).toBe(501);

      // SAFETY: This test double accepts every fetch call and always returns a Response.
      globalThis.fetch = (async () => Response.json({
        error: 'unsafe shape',
        code: 'RUNTIME_UNSUPPORTED',
        detail: 'must not pass through',
      }, { status: 501 })) as typeof fetch;
      const malformedError = await captureError(async () => {
        await executeNetworkOperation('operation-one');
      });
      expect(malformedError).toBeInstanceOf(Error);
      expect(malformedError instanceof GitNetworkOperationRequestError).toBe(false);
    } finally {
      restoreMocks();
    }
  });

  test('accepts the server maximum redacted error message length', async () => {
    installWindowMock();
    const message = 'x'.repeat(8192);
    try {
      // SAFETY: This test double accepts every fetch call and always returns a Response.
      globalThis.fetch = (async () => Response.json({
        error: message,
        code: 'TRANSPORT_FAILED',
      }, { status: 502 })) as typeof fetch;
      const routeError = await captureError(async () => {
        await executeNetworkOperation('operation-max-route-error');
      });
      expect(routeError).toBeInstanceOf(GitNetworkOperationRequestError);
      if (!(routeError instanceof GitNetworkOperationRequestError)) {
        throw new Error('Expected a typed Git network operation error');
      }
      expect(routeError.message).toBe(message);

      // SAFETY: This test double accepts every fetch call and always returns a Response.
      globalThis.fetch = (async () => Response.json({
        ...networkOperation('failed', 'push', 'operation-max-snapshot-error'),
        error: { code: 'TRANSPORT_FAILED', message },
      })) as typeof fetch;
      const operation = await getNetworkOperation('operation-max-snapshot-error');
      expect(operation.state).toBe('failed');
      if (operation.state === 'failed') expect(operation.error.message).toBe(message);

      // SAFETY: This test double accepts every fetch call and always returns a Response.
      globalThis.fetch = (async () => Response.json({
        ...networkOperation('failed', 'push', 'operation-oversize-error'),
        error: { code: 'TRANSPORT_FAILED', message: `${message}x` },
      })) as typeof fetch;
      await expect(getNetworkOperation('operation-oversize-error')).rejects.toThrow();
    } finally {
      restoreMocks();
    }
  });

  test('enforces the server error-code registry for each terminal state', async () => {
    installWindowMock();
    const allowed = [
      { state: 'failed', codes: [
        'INVALID_REQUEST',
        'AUTHENTICATION_REQUIRED',
        'AUTHENTICATION_FAILED',
        'TRANSPORT_FAILED',
        'RUNTIME_UNSUPPORTED',
        'UNKNOWN',
      ] },
      { state: 'cancelled', codes: ['CANCELLED', 'TIMEOUT'] },
      { state: 'outcome-unknown', codes: ['OUTCOME_UNKNOWN'] },
      { state: 'conflicted', codes: ['STALE_REPOSITORY', 'STALE_BINDING', 'STALE_CONFIG', 'REMOTE_CHANGED', 'CONFLICT'] },
    ] as const;
    try {
      for (const { state, codes } of allowed) {
        for (const code of codes) {
          const operationId = `operation-${state}-${code.toLowerCase()}`;
          // SAFETY: This test double accepts every fetch call and always returns a Response.
          globalThis.fetch = (async () => Response.json({
            ...networkOperation(state, 'push', operationId),
            error: { code, message: 'Safe failure' },
          })) as typeof fetch;
          const operation = await getNetworkOperation(operationId);
          expect(operation.state).toBe(state);
          if ('error' in operation) expect(operation.error.code).toBe(code);
        }
      }

      const rejected = [
        { state: 'failed', code: 'CONFLICT' },
        { state: 'cancelled', code: 'TRANSPORT_FAILED' },
        { state: 'outcome-unknown', code: 'TIMEOUT' },
        { state: 'conflicted', code: 'OUTCOME_UNKNOWN' },
      ] as const;
      for (const { state, code } of rejected) {
        const operationId = `operation-invalid-${state}`;
        // SAFETY: This test double accepts every fetch call and always returns a Response.
        globalThis.fetch = (async () => Response.json({
          ...networkOperation(state, 'push', operationId),
          error: { code, message: 'Invalid pairing' },
        })) as typeof fetch;
        await expect(getNetworkOperation(operationId)).rejects.toThrow();
      }
    } finally {
      restoreMocks();
    }
  });

  test('retains a terminal tombstone and rejects later active snapshots', async () => {
    installWindowMock();
    const operationId = 'operation-out-of-order';
    let state: GitNetworkOperation['state'] = 'planned';
    // SAFETY: This test double accepts every fetch call and always returns a Response.
    globalThis.fetch = (async () => Response.json(networkOperation(state, 'push', operationId))) as typeof fetch;
    try {
      const plan = await planNetworkOperation(pushRequest);
      state = 'succeeded';
      await getNetworkOperation(plan.operationId);
      state = 'running';
      await expect(executeNetworkOperation(plan.operationId)).rejects.toThrow('Malformed Git network operation response');
      state = 'planned';
      await expect(planNetworkOperation(pushRequest)).rejects.toThrow('Malformed Git network operation plan response');
    } finally {
      restoreMocks();
    }
  });

  test('prunes only a matching tracker after an authoritative NOT_FOUND envelope', async () => {
    installWindowMock();
    const operationId = 'operation-not-found';
    let response = Response.json(networkOperation('planned', 'push', operationId));
    // SAFETY: This test double accepts every fetch call and always returns a Response.
    globalThis.fetch = (async () => response.clone()) as typeof fetch;
    try {
      await planNetworkOperation(pushRequest);
      response = Response.json({ error: 'Git network operation was not found', code: 'NOT_FOUND' }, { status: 404 });
      const notFound = await captureError(async () => {
        await getNetworkOperation(operationId);
      });
      expect(notFound).toBeInstanceOf(GitNetworkOperationRequestError);
      if (!(notFound instanceof GitNetworkOperationRequestError)) {
        throw new Error('Expected a typed Git network operation error');
      }
      expect(notFound.code).toBe('NOT_FOUND');
      expect(notFound.status).toBe(404);

      response = Response.json({
        ...networkOperation('running', 'push', operationId),
        runtimeIdentity: { id: 'replacement-server', platform: 'web' },
      });
      expect((await getNetworkOperation(operationId)).state).toBe('running');
    } finally {
      restoreMocks();
    }
  });

  test('does not prune tracking for a malformed NOT_FOUND payload', async () => {
    installWindowMock();
    const operationId = 'operation-malformed-not-found';
    let response = Response.json(networkOperation('planned', 'push', operationId));
    // SAFETY: This test double accepts every fetch call and always returns a Response.
    globalThis.fetch = (async () => response.clone()) as typeof fetch;
    try {
      await planNetworkOperation(pushRequest);
      response = Response.json({
        error: 'Git network operation was not found',
        code: 'NOT_FOUND',
        detail: 'unexpected',
      }, { status: 404 });
      await expect(getNetworkOperation(operationId)).rejects.toThrow();

      response = Response.json({
        ...networkOperation('running', 'push', operationId),
        runtimeIdentity: { id: 'replacement-server', platform: 'web' },
      });
      await expect(getNetworkOperation(operationId)).rejects.toThrow('Malformed Git network operation response');
    } finally {
      restoreMocks();
    }
  });

  test('expires abandoned and terminal tracking on the server retention windows', async () => {
    installWindowMock();
    const originalNow = Date.now;
    let now = originalNow();
    let response = Response.json(networkOperation('planned', 'push', 'operation-abandoned'));
    Date.now = () => now;
    // SAFETY: This test double accepts every fetch call and always returns a Response.
    globalThis.fetch = (async () => response.clone()) as typeof fetch;
    try {
      await planNetworkOperation(pushRequest);
      now += 15 * 60 * 1000 + 1;
      response = Response.json({
        ...networkOperation('running', 'push', 'operation-abandoned'),
        runtimeIdentity: { id: 'replacement-server', platform: 'web' },
      });
      expect((await getNetworkOperation('operation-abandoned')).state).toBe('running');

      response = Response.json(networkOperation('planned', 'push', 'operation-expired-terminal'));
      await planNetworkOperation(pushRequest);
      response = Response.json(networkOperation('succeeded', 'push', 'operation-expired-terminal'));
      await getNetworkOperation('operation-expired-terminal');
      now += 60 * 60 * 1000 + 1;
      response = Response.json({
        ...networkOperation('running', 'push', 'operation-expired-terminal'),
        runtimeIdentity: { id: 'replacement-server', platform: 'web' },
      });
      expect((await getNetworkOperation('operation-expired-terminal')).state).toBe('running');
    } finally {
      Date.now = originalNow;
      restoreMocks();
    }
  });

  test('bounds tracking to the server registry capacity', async () => {
    installWindowMock();
    let response = Response.json(networkOperation('planned', 'push', 'operation-capacity-oldest'));
    // SAFETY: This test double accepts every fetch call and always returns a Response.
    globalThis.fetch = (async () => response.clone()) as typeof fetch;
    try {
      await planNetworkOperation(pushRequest);
      response = Response.json(networkOperation('succeeded', 'push', 'operation-capacity-oldest'));
      await getNetworkOperation('operation-capacity-oldest');

      for (let index = 0; index < 256; index += 1) {
        const operationId = `operation-capacity-${index}`;
        response = Response.json(networkOperation('planned', 'push', operationId));
        await planNetworkOperation(pushRequest);
      }

      response = Response.json(networkOperation('running', 'push', 'operation-capacity-oldest'));
      expect((await getNetworkOperation('operation-capacity-oldest')).state).toBe('running');
    } finally {
      restoreMocks();
    }
  });

  test('rejects response IDs and planned authority that do not match the request', async () => {
    installWindowMock();
    try {
      // SAFETY: This test double accepts every fetch call and always returns a Response.
      globalThis.fetch = (async () => Response.json({
        ...networkOperation('succeeded'),
        operationId: 'operation-two',
      })) as typeof fetch;
      await expect(executeNetworkOperation('operation-one')).rejects.toThrow('Malformed Git network operation response');

      const mismatchedTarget = {
        operation: 'push',
        repositoryId: pushRequest.repositoryId,
        bindingRevision: pushRequest.bindingRevision,
        configRevision: pushRequest.configRevision,
        remote: pushRequest.remote,
        sourceRef: pushRequest.sourceRef,
        destinationRef: 'refs/heads/other',
      };
      // SAFETY: This test double accepts every fetch call and always returns a Response.
      globalThis.fetch = (async () => Response.json({
        ...networkOperation('planned'),
        target: mismatchedTarget,
      })) as typeof fetch;
      await expect(planNetworkOperation(pushRequest)).rejects.toThrow('Malformed Git network operation plan response');
    } finally {
      restoreMocks();
    }
  });

  test('invalidates status when polling observes tracked completion', async () => {
    installWindowMock();
    let statusRequestCount = 0;
    let operationState: GitNetworkOperation['state'] = 'planned';
    const request = { ...pushRequest, directory: '/repo-network-poll-completion' };
    // SAFETY: This test double implements the fetch arguments and always returns a Response.
    globalThis.fetch = (async (input) => {
      const url = String(input);
      if (url.startsWith('/api/git/status')) {
        statusRequestCount += 1;
        return Response.json({
          current: 'main', tracking: null, ahead: 0, behind: statusRequestCount, files: [], isClean: true,
        });
      }
       if (url === '/api/git/network-operations') return Response.json(networkOperation('planned', 'push', 'operation-poll'));
       return Response.json(networkOperation(operationState, 'push', 'operation-poll'));
    }) as typeof fetch;

    try {
      await getGitStatus(request.directory);
      const plan = await planNetworkOperation(request);
      operationState = 'succeeded';
      await getNetworkOperation(plan.operationId);
      const status = await getGitStatus(request.directory);
      expect(status.behind).toBe(2);
      await getNetworkOperation(plan.operationId);
      expect((await getGitStatus(request.directory)).behind).toBe(2);
      expect(statusRequestCount).toBe(2);
    } finally {
      restoreMocks();
    }
  });

  test('invalidates only cancellation and failure outcomes that can change local state', async () => {
    installWindowMock();
    const cases: Array<{
      operation: 'pull' | 'fetch';
      state: 'cancelled' | 'conflicted' | 'outcome-unknown' | 'failed';
      steps: GitNetworkOperationStep[];
      invalidates: boolean;
    }> = [
      { operation: 'pull', state: 'cancelled', steps: [], invalidates: false },
      { operation: 'fetch', state: 'cancelled', steps: ['transferred'], invalidates: true },
      { operation: 'pull', state: 'cancelled', steps: ['transferred'], invalidates: true },
      { operation: 'pull', state: 'conflicted', steps: ['transferred'], invalidates: true },
      { operation: 'pull', state: 'outcome-unknown', steps: ['updated-local-repository'], invalidates: true },
      { operation: 'pull', state: 'failed', steps: ['transferred', 'cleaned-up'], invalidates: true },
      { operation: 'pull', state: 'failed', steps: [], invalidates: false },
    ];

    try {
      for (const [index, current] of cases.entries()) {
        const directory = `/repo-terminal-${index}`;
        const operationId = `operation-terminal-${index}`;
        const request: GitNetworkOperationRequest = current.operation === 'fetch'
          ? { ...pushRequest, operation: 'fetch', directory }
          : { ...pushRequest, operation: 'pull', directory };
        let statusRequestCount = 0;
        // SAFETY: This test double implements the fetch arguments and always returns a Response.
        globalThis.fetch = (async (input) => {
          const url = String(input);
          if (url.startsWith('/api/git/status')) {
            statusRequestCount += 1;
            return Response.json({ current: 'main', tracking: null, ahead: 0, behind: 0, files: [], isClean: true });
          }
          if (url === '/api/git/network-operations') {
            return Response.json(networkOperation('planned', current.operation, operationId));
          }
          return Response.json({
            ...networkOperation(current.state, current.operation, operationId),
            completedSteps: current.steps,
          });
        }) as typeof fetch;

        await getGitStatus(directory);
        const plan = await planNetworkOperation(request);
        await cancelNetworkOperation(plan.operationId);
        await getGitStatus(directory);
        expect(statusRequestCount).toBe(current.invalidates ? 2 : 1);
      }
    } finally {
      restoreMocks();
    }
  });

  test('accepts precise managed actor metadata and rejects it on system transport', async () => {
    installWindowMock();
    const providerActor = {
      kind: 'provider' as const,
      provider: 'github',
      instance: 'github.com',
      accountId: 'account-one',
      login: 'octocat',
    };
    try {
      // SAFETY: This test double accepts every fetch call and always returns a Response.
      globalThis.fetch = (async () => Response.json({
        ...networkOperation('planned', 'push', 'operation-actor'),
        transport: {
          mode: 'managed',
          verification: { status: 'verified', method: 'credential' },
          actor: providerActor,
        },
      })) as typeof fetch;
      const plan = await planNetworkOperation(pushRequest);
      if (!('mode' in plan.transport)) throw new Error('Expected one Git transport');
      expect(plan.transport.mode).toBe('managed');
      if (plan.transport.mode === 'managed') {
        expect(plan.transport.actor).toEqual(providerActor);
      }

      // SAFETY: This test double accepts every fetch call and always returns a Response.
      globalThis.fetch = (async () => Response.json({
        ...networkOperation('planned', 'push', 'operation-actor'),
        transport: {
          mode: 'system',
          verification: { status: 'unverified', reason: 'system-credentials' },
          actor: providerActor,
        },
      })) as typeof fetch;
      await expect(planNetworkOperation({ ...pushRequest, transportMode: 'system' })).rejects.toThrow();
    } finally {
      restoreMocks();
    }
  });

  test('rejects invalid fingerprints, revisions, refs, and lease SHAs', async () => {
    installWindowMock();
    const invalidOperations = [
      { ...networkOperation('planned'), operationId: '' },
      {
        ...networkOperation('planned'),
        target: { ...networkOperation('planned').target, bindingRevision: 0 },
      },
      {
        ...networkOperation('planned'),
        target: { ...networkOperation('planned').target, sourceRef: '' },
      },
      {
        ...networkOperation('planned'),
        target: {
          ...networkOperation('planned').target,
          remote: {
            name: 'origin',
            endpoint: { displayUrl: 'https://example.com/team/repo.git', fingerprint: 'not-a-fingerprint' },
          },
        },
      },
      {
        ...networkOperation('planned'),
        target: { ...networkOperation('planned').target, forceWithLease: { expectedRemoteSha: 'abc123' } },
      },
    ];

    try {
      for (const operation of invalidOperations) {
        // SAFETY: This test double accepts every fetch call and always returns a Response.
        globalThis.fetch = (async () => Response.json(operation)) as typeof fetch;
        await expect(planNetworkOperation(pushRequest)).rejects.toThrow();
      }
    } finally {
      restoreMocks();
    }
  });

  test('keeps clone planning distinct and sends its pre-repository fields', async () => {
    installWindowMock();
    const calls: FetchCall[] = [];
    // SAFETY: This test double implements the fetch arguments and always returns a Response.
    globalThis.fetch = (async (input, init) => {
      calls.push({ input, init });
      const operation = networkOperation('planned', 'clone', 'operation-clone');
      return Response.json({
        ...operation,
        target: {
          ...operation.target,
          remote: { ...operation.target.remote, displayUrl: 'https://example.com/team/repo.git' },
        },
      });
    }) as typeof fetch;
    const request: GitNetworkOperationRequest = {
      operation: 'clone',
      remoteUrl: 'https://example.com/team/repo.git',
      destinationPath: '/new/repo',
      transportMode: 'managed',
      credentialAccount: { provider: 'gitlab', instance: 'https://example.com', accountId: 'account-two' },
      gitIdentityId: 'identity-one',
    };

    try {
      await planNetworkOperation(request);
      expect(JSON.parse(String(calls[0].init?.body))).toEqual(request);
      expect(JSON.parse(String(calls[0].init?.body)).repositoryId).toBe(undefined);
    } finally {
      restoreMocks();
    }
  });

  test('accepts a clone endpoint display whose path has percent-encoded spaces', async () => {
    installWindowMock();
    const displayUrl = 'https://dev.azure.com/org/CRM%202.0/_git/CRM%20Example';
    const operation = networkOperation('planned', 'clone', 'operation-azure-clone');
    // SAFETY: This test double implements the fetch arguments and always returns a Response.
    globalThis.fetch = (async () => Response.json({
      ...operation,
      transport: { mode: 'system', verification: { status: 'unverified', reason: 'system-credentials' } },
      target: { ...operation.target, remote: { ...operation.target.remote, displayUrl } },
    })) as typeof fetch;
    const request: GitNetworkOperationRequest = {
      operation: 'clone',
      remoteUrl: displayUrl,
      destinationPath: '/new/repo',
      transportMode: 'system',
      unverifiedConfirmed: true,
    };

    try {
      expect(await planNetworkOperation(request)).toMatchObject({ target: { remote: { displayUrl } } });
    } finally {
      restoreMocks();
    }
  });

  test('accepts partial clone only with authoritative completed-checkout evidence', () => {
    const operation = { ...networkOperation('planned', 'clone', 'retained-clone'), state: 'partial',
      error: { code: 'UNKNOWN', message: 'Checkout retained. Finish Git setup.' } };
    expect(gitNetworkOperationSchema.safeParse({ ...operation, completedSteps: ['transferred'] }).success).toBe(false);
    expect(gitNetworkOperationSchema.safeParse({ ...operation, completedSteps: ['transferred', 'checked-out'] }).success).toBe(true);
  });

  test('accepts bounded checkout hydration results and rejects absolute checkout paths', () => {
    const endpoint = { displayUrl: 'https://modules.example/team/library.git', fingerprint: 'e'.repeat(43) };
    const operation = {
      ...networkOperation('planned'),
      target: {
        operation: 'checkout-hydration', repositoryId: 'repository-one', bindingRevision: 2,
        configRevision: 'config-one', remote: { name: 'origin', endpoint },
        requirements: [{ kind: 'submodule', path: 'vendor/library', endpoint }],
      },
    };
    expect(gitNetworkOperationSchema.safeParse(operation).success).toBe(true);
    expect(gitNetworkOperationSchema.safeParse({
      ...operation,
      target: { ...operation.target, requirements: [{ kind: 'submodule', path: '/private/library', endpoint }] },
    }).success).toBe(false);
    expect(gitNetworkOperationSchema.safeParse({
      ...operation,
      target: { ...operation.target, requirements: [{ kind: 'submodule', path: 'vendor/library\nother', endpoint }] },
    }).success).toBe(false);
    expect(gitNetworkOperationSchema.safeParse({
      ...operation,
      target: { ...operation.target, requirements: [{
        kind: 'submodule', path: 'vendor/library', endpoint: { ...endpoint, displayUrl: 'https://token@modules.example/team/library.git' },
      }] },
    }).success).toBe(false);
    expect(gitNetworkOperationSchema.safeParse({
      ...operation,
      state: 'failed', error: { code: 'AUTHENTICATION_REQUIRED', message: 'Grant required' },
      hydration: {
        status: 'authorization-required',
        submodules: [{ path: '/private/library', status: 'authorization-required', endpoint,
          error: { code: 'AUTHENTICATION_REQUIRED', message: 'Grant required' } }],
        lfs: [],
      },
    }).success).toBe(false);
    expect(gitNetworkOperationSchema.safeParse({
      ...operation,
      state: 'succeeded',
      hydration: {
        status: 'failed',
        submodules: [{ path: 'vendor/library', status: 'failed', error: { code: 'TRANSPORT_FAILED', message: 'Failed' } }],
        lfs: [],
      },
    }).success).toBe(false);
  });

  test('rejects a stale-runtime completion without invalidating the active runtime cache', async () => {
    installWindowMock();
    let resolveExecute: (response: Response) => void = () => {
      throw new Error('execute request did not start');
    };
    let executeSent: () => void = () => {};
    const executing = new Promise<void>((resolve) => { executeSent = resolve; });
    const statusRequests = new Map<string, number>();
    // SAFETY: This test double implements the fetch arguments and always returns a Response.
    globalThis.fetch = (async (input) => {
      const url = String(input);
      if (url.includes('/auth/url-token')) return Response.json({});
      if (url.includes('/api/git/status')) {
        const runtime = new URL(url).hostname;
        const count = (statusRequests.get(runtime) ?? 0) + 1;
        statusRequests.set(runtime, count);
        return Response.json({ current: 'main', tracking: null, ahead: 0, behind: count, files: [], isClean: true });
      }
      if (url.endsWith('/api/git/network-operations')) {
        return Response.json({
           ...networkOperation('planned', 'push', 'operation-runtime'),
          runtimeIdentity: { id: 'server-a', platform: 'web' },
        });
      }
      if (url.endsWith('/execute')) {
        executeSent();
        return new Promise<Response>((resolve) => {
          resolveExecute = resolve;
        });
      }
      return Response.json({});
    }) as typeof fetch;

    try {
      switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime-a.example', runtimeKey: 'runtime-a' });
      const request = { ...pushRequest, directory: '/repo-runtime-scope' };
      await getGitStatus(request.directory);
      const plan = await planNetworkOperation(request);
      const completion = executeNetworkOperation(plan.operationId);
      await executing;

      switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime-b.example', runtimeKey: 'runtime-b' });
      await getGitStatus(request.directory);
      resolveExecute(Response.json({
         ...networkOperation('succeeded', 'push', 'operation-runtime'),
        runtimeIdentity: { id: 'server-a', platform: 'web' },
      }));
      await expect(completion).rejects.toThrow('stale runtime');
      await getGitStatus(request.directory);
      expect(statusRequests.get('runtime-b.example')).toBe(1);

      switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime-a.example', runtimeKey: 'runtime-a' });
      await getGitStatus(request.directory);
      expect(statusRequests.get('runtime-a.example')).toBe(2);
    } finally {
      restoreMocks();
    }
  });
  test('a mutation answered after a server switch leaves the status read of the new server for the same path current', onIdleClock(async () => {
    const { useGitStore } = await import('@/stores/useGitStore');
    const { registerRuntimeAPIs } = await import('@/contexts/runtimeAPIRegistry');
    const { createWebAPIs } = await import('../../../web/src/api/index');
    const facade = await import('./gitApi');
    const mutations = {
      checkout: (directory: string) => checkoutBranch(directory, 'feature'),
      stage: (directory: string) => stageGitFiles(directory, ['a.ts']),
      // The phone stages through the facade, over the web APIs the app registers.
      'stage through the facade': (directory: string) => facade.stageGitFiles(directory, ['a.ts']),
    };
    registerRuntimeAPIs(createWebAPIs());
    try {
      for (const [name, mutate] of Object.entries(mutations)) {
        installWindowMock();
        const directory = `/repo-answered-${name.replaceAll(' ', '-')}`;
        const statusRequests = new Map<string, number>();
        const answers = new Map<string, (response: Response) => void>();
        const asked = new Map<string, () => void>();
        const askedFor = (route: string) => new Promise<void>((resolve) => { asked.set(route, resolve); });
        const held = (route: string) => new Promise<Response>((answer) => {
          answers.set(route, answer);
          asked.get(route)?.();
        });
        // SAFETY: This test double implements the fetch arguments and always returns a Response.
        globalThis.fetch = (async (input) => {
          const url = String(input);
          if (url.includes('/auth/url-token')) return Response.json({});
          if (url.includes('/api/git/status')) {
            const runtime = new URL(url).hostname;
            statusRequests.set(runtime, (statusRequests.get(runtime) ?? 0) + 1);
            if (runtime === 'runtime-b.example') return held('status');
            return Response.json({ current: 'main', tracking: null, ahead: 0, behind: 0, files: [], isClean: true });
          }
          if (url.includes('/api/git/checkout') || url.includes('/api/git/stage')) return held('mutation');
          if (url.includes('/api/git/projects')) return Response.json({ projects: [{ directory, isGitRepository: true }] });
          return Response.json({});
        }) as typeof fetch;
        try {
          switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime-a.example', runtimeKey: 'runtime-a' });
          await getGitStatus(directory);
          const mutationAsked = askedFor('mutation');
          const answered = mutate(directory);
          await mutationAsked;

          switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime-b.example', runtimeKey: 'runtime-b' });
          useGitStore.getState().resetForRuntimeSwitch('runtime-b');
          const statusAsked = askedFor('status');
          const read = useGitStore.getState().fetchStatus(directory, createWebAPIs().git);
          await statusAsked;
          answers.get('mutation')?.(Response.json({ success: true, branch: 'feature' }));
          await answered;
          answers.get('status')?.(Response.json({ current: 'second-server', tracking: null, ahead: 0, behind: 0, files: [], isClean: true }));
          await read;
          expect(useGitStore.getState().getDirectoryState(directory)?.status?.current).toBe('second-server');
          await getGitStatus(directory);
          expect(statusRequests.get('runtime-b.example')).toBe(1);

          switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime-a.example', runtimeKey: 'runtime-a' });
          await getGitStatus(directory);
          expect(statusRequests.get('runtime-a.example')).toBe(2);
        } finally {
          restoreMocks();
        }
      }
    } finally {
      registerRuntimeAPIs(null);
      useGitStore.getState().resetForRuntimeSwitch(getRuntimeKey());
    }
  }));
});

test('a lost commit reply fences the next status read on its own server only', async () => {
  installWindowMock();
  const original = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() };
  const a = { apiBaseUrl: 'https://commit-a.example', runtimeKey: 'commit-a' };
  const b = { apiBaseUrl: 'https://commit-b.example', runtimeKey: 'commit-b' };
  const directory = '/repo-with-interrupted-commit';
  const dirty = { current: 'main', tracking: null, ahead: 0, behind: 0, files: [{ path: 'notes.txt', index: ' ', working_dir: 'M' }], isClean: false };
  const clean = { ...dirty, files: [], isClean: true };
  const lostReply = markAmbiguousTransportFailure(new Error('relay tunnel closed'));
  let accepted = () => {};
  let disconnected = () => {};
  let readStarted = () => {};
  let finishCommit = () => {};
  const acceptedWrite = new Promise<void>((resolve) => { accepted = resolve; });
  const disconnectedClient = new Promise<void>((resolve) => { disconnected = resolve; });
  const reconciliation = new Promise<string>((resolve) => { readStarted = () => resolve('fenced'); });
  const settledWrite = new Promise<void>((resolve) => { finishCommit = resolve; });
  const writes: string[] = [];
  const fencedReads: string[] = [];
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/git/commit') {
      writes.push(url.origin);
      accepted();
      await disconnectedClient;
      throw lostReply;
    }
    if (url.pathname === '/api/git/status' && url.searchParams.get('afterIndexWrites') === '1') {
      fencedReads.push(url.origin);
      readStarted();
      await settledWrite;
      return Response.json(clean);
    }
    return Response.json(url.pathname === '/api/git/status' ? dirty : {});
  }, previousFetch);

  try {
    switchRuntimeEndpoint(a);
    expect(await getGitStatus(directory)).toEqual(dirty);
    const reply = createGitCommit(directory, 'Save work', { addAll: true }).catch((error: unknown) => error);
    await acceptedWrite;
    switchRuntimeEndpoint(b);
    disconnected();
    expect(await reply).toBe(lostReply);
    expect(await getGitStatus(directory)).toEqual(dirty);
    expect(fencedReads).toEqual([]);

    switchRuntimeEndpoint(a);
    const returnedStatus = getGitStatus(directory);
    expect(await Promise.race([reconciliation, returnedStatus.then(() => 'unfenced')])).toBe('fenced');
    finishCommit();
    expect(await returnedStatus).toEqual(clean);
    expect(writes).toEqual([a.apiBaseUrl]);
    expect(fencedReads).toEqual([a.apiBaseUrl]);
  } finally {
    disconnected();
    finishCommit();
    switchRuntimeEndpoint(original);
    restoreMocks();
  }
});

describe('gitApiHttp request priority', () => {
  test('leaves low-level reads outside the background policy', async () => {
    installWindowMock();
    const calls = installFetchMock();
    try {
      await getGitBranches('/repo-interactive');

      expect(calls).toHaveLength(1);
      expect(calls[0].init?.priority).toBe(undefined);
    } finally {
      restoreMocks();
    }
  });
});

describe('batched project reads', () => {
  test('publishes streamed statuses before the batch ends and preserves them after a truncated stream', async () => {
    installWindowMock();
    const stream = new TransformStream<Uint8Array, Uint8Array>();
    const writer = stream.writable.getWriter();
    const encoder = new TextEncoder();
    const calls: FetchCall[] = [];
    let notifyStarted = () => {};
    const started = new Promise<void>((resolve) => { notifyStarted = resolve; });
    // SAFETY: fetch has a Bun-only preconnect member unused by these HTTP reads.
    globalThis.fetch = (async (input, init) => {
      calls.push({ input, init });
      notifyStarted();
      return new Response(stream.readable);
    }) as typeof fetch;
    try {
      const fast = getGitStatus('/stream/fast');
      const plain = getGitStatus('/stream/plain');
      const failed = getGitStatus('/stream/failed').then(() => null, (error: Error) => error);
      const missing = getGitStatus('/stream/missing').then(() => null, (error: Error) => error);
      await started;
      expect(calls).toHaveLength(1);
      expect(String(calls[0].input)).toContain('/api/git/status/batch');
      const status = { current: '中文分支', tracking: null, ahead: 0, behind: 0, files: [], isClean: true };
      await writer.write(encoder.encode(JSON.stringify({ directory: '/stream/plain', isGitRepository: false, status: { ...status, current: '' } }) + '\n'));
      expect((await plain).current).toBe('');
      expect(await checkIsGitRepository('/stream/plain')).toBe(false);
      const bytes = encoder.encode(JSON.stringify({ directory: '/stream/fast', isGitRepository: true, status }) + '\n');
      await writer.write(bytes.slice(0, 75));
      await writer.write(bytes.slice(75));
      expect((await fast).current).toBe('中文分支');
      expect(await checkIsGitRepository('/stream/fast')).toBe(true);
      await writer.write(encoder.encode(JSON.stringify({ directory: '/stream/failed', error: 'unreadable', code: 'GIT_REPOSITORY_UNREADABLE' }) + '\n'));
      expect(await failed).toBeInstanceOf(GitRepositoryUnreadableError);
      await writer.close();
      expect((await missing)?.message).toContain('before every directory answered');
      expect((await getGitStatus('/stream/fast')).current).toBe('中文分支');
      expect(calls).toHaveLength(1);
    } finally {
      restoreMocks();
    }
  });

  test('falls back to two single reads at a time against a server without the batch route', async () => {
    installWindowMock();
    const oldServer = '/spaces/0123456789ab';
    const calls: string[] = [];
    let activeReads = 0;
    let peakReads = 0;
    // SAFETY: this is a fetch test double; the cast restores the `fetch` signature the test assigns.
    globalThis.fetch = (async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('/api/git/status/batch')) {
        // A server without the route proxies the POST to OpenCode, whose answer is not NDJSON.
        return new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } });
      }
      activeReads += 1;
      peakReads = Math.max(peakReads, activeReads);
      await new Promise((resolve) => setTimeout(resolve, 5));
      activeReads -= 1;
      const directory = new URL(url).searchParams.get('directory') ?? '';
      return Response.json({ current: directory.split('/').pop(), tracking: null, ahead: 0, behind: 0, files: [], isClean: true });
    }) as typeof fetch;
    try {
      const directories = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => `${oldServer}/${name}`);
      const statuses = await Promise.all(directories.map((directory) => getGitStatus(directory)));
      expect(statuses.map((status) => status.current)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
      expect(calls.filter((url) => url.includes('/api/git/status/batch'))).toHaveLength(1);
      expect(peakReads).toBeLessThanOrEqual(2);

      // The server is remembered: later reads go straight to the single route.
      calls.length = 0;
      const later = await Promise.all([`${oldServer}/g`, `${oldServer}/h`].map((directory) => getGitStatus(directory)));
      expect(later.map((status) => status.current)).toEqual(['g', 'h']);
      expect(calls.some((url) => url.includes('/api/git/status/batch'))).toBe(false);
    } finally {
      restoreMocks();
    }
  });

  test('keeps an ordinary batch failure as an error instead of falling back', async () => {
    installWindowMock();
    const calls: string[] = [];
    // SAFETY: this is a fetch test double; the cast restores the `fetch` signature the test assigns.
    globalThis.fetch = (async (input) => {
      calls.push(String(input));
      return new Response('boom', { status: 500, statusText: 'Internal Server Error' });
    }) as typeof fetch;
    try {
      const reads = ['x', 'y'].map((name) => getGitStatus(`/spaces/0123456789ac/${name}`).then(() => null, (error: Error) => error));
      const errors = await Promise.all(reads);
      expect(errors.every((error) => error?.message.includes('500'))).toBe(true);
      expect(calls).toHaveLength(1);
      expect(calls[0]).toContain('/api/git/status/batch');
    } finally {
      restoreMocks();
    }
  });

  test('collapses per-project git reads into one request per endpoint', async () => {
    installWindowMock();
    const calls: FetchCall[] = [];
    // SAFETY: this is a fetch test double; the cast restores the `fetch` signature the test assigns.
    globalThis.fetch = (async (input, init) => {
      calls.push({ input, init });
      // SAFETY: the request body is this test's own JSON.stringify payload, so it parses to the { directories } shape the adapter sent.
      const body = JSON.parse(String(init?.body ?? '{}')) as { directories?: string[] };
      const directories = Array.isArray(body.directories) ? body.directories : [];
      if (String(input).includes('/api/git/project-worktrees')) {
        return Response.json({ projects: directories.map((directory) => ({ directory, worktrees: [] })) });
      }
      if (String(input).includes('/api/git/status/batch')) return new Response(directories.map((directory) => JSON.stringify({ directory, isGitRepository: true, status: { current: 'main', tracking: null, ahead: 0, behind: 0, files: [], isClean: true } })).join('\n') + '\n');
      return Response.json({
        projects: directories.map((directory) => ({
          directory,
          isGitRepository: true,
          status: { current: 'main', tracking: null, ahead: 0, behind: 0, files: [], isClean: true },
        })),
      });
    }) as typeof fetch;
    try {
      const directories = ['/batch/proj-a', '/batch/proj-b', '/batch/proj-c', '/batch/proj-d', '/batch/proj-e'];
      await prefetchProjectStatuses(directories);
      // The status batch warms both the repository and the status cache, so the
      // store's per-project reads after it are cache hits.
      const repositories = await Promise.all(directories.map((directory) => checkIsGitRepository(directory)));
      const statuses = await Promise.all(directories.map((directory) => getGitStatus(directory)));
      const worktrees = await Promise.all(directories.map((directory) => listGitWorktrees(directory)));

      expect(repositories).toEqual([true, true, true, true, true]);
      expect(statuses.map((status) => status.current)).toEqual(['main', 'main', 'main', 'main', 'main']);
      expect(worktrees).toEqual([[], [], [], [], []]);

      const projectCalls = calls.filter((call) => String(call.input).includes('/api/git/status/batch'));
      const worktreeCalls = calls.filter((call) => String(call.input).includes('/api/git/project-worktrees'));
      expect(projectCalls).toHaveLength(1);
      expect(worktreeCalls).toHaveLength(1);
      expect(calls).toHaveLength(2);
      // SAFETY: the captured request body is this test's own JSON.stringify payload, so it parses to the { directories, fields } shape the adapter sent.
      const sent = JSON.parse(String(projectCalls[0].init?.body)) as { directories: string[]; fields?: string[] };
      expect([...sent.directories].sort()).toEqual([...directories].sort());
      expect(sent.fields).toBeUndefined();
    } finally {
      restoreMocks();
    }
  });

  test('answers a repository check without asking for status or waiting on a status batch', async () => {
    installWindowMock();
    const directory = '/batch/cheap-check-repo';
    const bodies: Array<{ directories: string[]; fields?: string[] }> = [];
    let releaseStatus: () => void = () => {};
    const statusGate = new Promise<void>((resolve) => {
      releaseStatus = resolve;
    });
    // SAFETY: this is a fetch test double; the cast restores the `fetch` signature the test assigns.
    globalThis.fetch = (async (input, init) => {
      // SAFETY: the request body is this test's own JSON.stringify payload, so it parses to the { directories, fields } shape the adapter sent.
      const body = JSON.parse(String(init?.body ?? '{}')) as { directories: string[]; fields?: string[] };
      if (String(input).includes('/api/git/status')) {
        // Hold the status batch: a slow status must not delay the cheap check.
        await statusGate;
        return Response.json({ current: 'main', tracking: null, ahead: 0, behind: 0, files: [], isClean: true });
      }
      bodies.push(body);
      return Response.json({ projects: body.directories.map((entry) => ({ directory: entry, isGitRepository: true })) });
    }) as typeof fetch;
    try {
      const prefetch = prefetchProjectStatuses([directory]);
      expect(await checkIsGitRepository(directory)).toBe(true);

      const checkBody = bodies.find((body) => body.fields === undefined);
      expect(checkBody?.directories).toEqual([directory]);

      releaseStatus();
      await prefetch;
      expect(bodies).toHaveLength(1);
    } finally {
      restoreMocks();
    }
  });

  test('rejects a single status answer without the status shape', async () => {
    installWindowMock();
    // An older server answered a folder that stopped being a repository with this body, and the Changes panel crashed reading `current`.
    // SAFETY: this is a fetch test double; the cast restores the `fetch` signature the test assigns.
    globalThis.fetch = (async () => Response.json({ isGitRepository: false, files: [], branch: null, ahead: 0, behind: 0 })) as typeof fetch;
    try {
      await expect(getGitStatus('/single/no-longer-a-repo')).rejects.toThrow();
    } finally {
      restoreMocks();
    }
  });

  test("rejects with Git's message when Git could not read the directory, and never caches it", async () => {
    installWindowMock();
    const directory = '/batch/unreadable-repo';
    const message = "fatal: detected dubious ownership in repository at '/batch/unreadable-repo'";
    let requests = 0;
    // SAFETY: this is a fetch test double; the cast restores the `fetch` signature the test assigns.
    globalThis.fetch = (async (input) => {
      requests += 1;
      if (String(input).includes('/api/git/status')) {
        return Response.json({ error: message, code: 'GIT_REPOSITORY_UNREADABLE' }, { status: 500 });
      }
      return Response.json({ projects: [{ directory, error: message, code: 'GIT_REPOSITORY_UNREADABLE' }] });
    }) as typeof fetch;
    try {
      await expect(checkIsGitRepository(directory)).rejects.toBeInstanceOf(GitRepositoryUnreadableError);
      // The next check asks again: a failure is not an answer to keep.
      await checkIsGitRepository(directory).catch(() => undefined);
      expect(requests).toBe(2);

      await expect(getGitStatus(directory)).rejects.toBeInstanceOf(GitRepositoryUnreadableError);
      await expect(getGitStatus(directory)).rejects.toThrow(message);
    } finally {
      restoreMocks();
    }
  });

  test("a machine's repository overview arrives already keyed by the hub and is taken as it is", async () => {
    installWindowMock();
    const key = '/nodes/f0f00f5875a1/home/me/batch-machine';
    const sent: string[][] = [];
    // SAFETY: this is a fetch test double; the cast restores the `fetch` signature the test assigns.
    globalThis.fetch = (async (_input, init) => {
      // SAFETY: the request body is this test's own JSON.stringify payload, so it parses to the { directories } shape the adapter sent.
      const body = JSON.parse(String(init?.body ?? '{}')) as { directories?: string[] };
      sent.push(body.directories ?? []);
      return Response.json({ projects: [{ directory: key, isGitRepository: true, root: key, worktrees: [{ head: 'abc', name: 'fix', branch: 'fix', path: `/nodes/f0f00f5875a1/home/me/.wt/fix` }] }] });
    }) as typeof fetch;
    try {
      expect((await listGitWorktrees(key)).map((worktree) => worktree.path)).toEqual(['/nodes/f0f00f5875a1/home/me/.wt/fix']);
      expect(sent).toEqual([[key]]);
    } finally {
      restoreMocks();
    }
  });

  test('keeps host and space directories in separate batches', async () => {
    installWindowMock();
    const calls: FetchCall[] = [];
    const spaceId = 'a'.repeat(12);
    const hostDirectory = '/batch/host-project';
    const spaceDirectory = `/spaces/${spaceId}/repo`;
    // SAFETY: this is a fetch test double; the cast restores the `fetch` signature the test assigns.
    globalThis.fetch = (async (input, init) => {
      calls.push({ input, init });
      // SAFETY: the request body is this test's own JSON.stringify payload, so it parses to the { directories } shape the adapter sent.
      const body = JSON.parse(String(init?.body ?? '{}')) as { directories?: string[] };
      const directories = Array.isArray(body.directories) ? body.directories : [];
      return Response.json({
        projects: directories.map((directory) => ({ directory, isGitRepository: true, root: directory })),
      });
    }) as typeof fetch;
    try {
      const results = await Promise.all([
        checkIsGitRepository(hostDirectory),
        checkIsGitRepository(spaceDirectory),
      ]);
      expect(results).toEqual([true, true]);

      const projectCalls = calls.filter((call) => String(call.input).includes('git/projects'));
      // One URL cannot serve a mixed batch, so the two routing contexts split.
      expect(projectCalls).toHaveLength(2);
      const urls = projectCalls.map((call) => String(call.input));
      // Each batch names its own context in the URL, where the server reads it.
      expect(urls.some((url) => url.includes(`/api/git/projects?directory=${encodeURIComponent(spaceDirectory)}`))).toBe(true);
      expect(urls.some((url) => url.includes(`/api/git/projects?directory=${encodeURIComponent(hostDirectory)}`))).toBe(true);
      for (const call of projectCalls) {
        // SAFETY: the captured request body is this test's own JSON.stringify payload, so it parses to the { directories } shape the adapter sent.
        const sent = JSON.parse(String(call.init?.body)) as { directories: string[] };
        const hasSpace = sent.directories.some((entry) => entry.startsWith('/spaces/'));
        const hasHost = sent.directories.some((entry) => !entry.startsWith('/spaces/'));
        expect(hasSpace && hasHost).toBe(false);
      }
    } finally {
      restoreMocks();
    }
  });

  test('does not overwrite a newer status cache with a stale batch warm', async () => {
    installWindowMock();
    const directory = '/batch/version-guard-repo';
    let releaseBatch: () => void = () => {};
    const batchGate = new Promise<void>((resolve) => {
      releaseBatch = resolve;
    });
    let statusReads = 0;
    // SAFETY: this is a fetch test double; the cast restores the `fetch` signature the test assigns.
    globalThis.fetch = (async (input) => {
      const url = String(input);
      if (url.includes('/api/git/status') && ++statusReads === 1) {
        // Hold the batch in flight until the test bumps the status-cache version.
        await batchGate;
        return Response.json({ current: 'stale', tracking: null, ahead: 0, behind: 0, files: [], isClean: true });
      }
      if (url.includes('/api/git/status')) {
        return Response.json({ current: 'fresh', tracking: null, ahead: 0, behind: 0, files: [], isClean: true });
      }
      return Response.json({});
    }) as typeof fetch;
    try {
      const prefetch = prefetchProjectStatuses([directory]);
      // Let the batch window fire so the request is admitted and held.
      await new Promise((resolve) => setTimeout(resolve, 30));
      const fresh = await getGitStatus(directory, { fresh: true });
      expect(fresh.current).toBe('fresh');

      releaseBatch();
      await prefetch;

      // The batch carried 'stale' but landed after the version bump, so it must
      // not overwrite the newer 'fresh' status.
      const after = await getGitStatus(directory);
      expect(after.current).toBe('fresh');
    } finally {
      restoreMocks();
    }
  });

  test('chunks more directories than the server accepts into multiple requests', async () => {
    installWindowMock();
    const directories = Array.from({ length: 250 }, (_, index) => `/batch/chunk-${index}`);
    const calls: FetchCall[] = [];
    // SAFETY: this is a fetch test double; the cast restores the `fetch` signature the test assigns.
    globalThis.fetch = (async (input, init) => {
      calls.push({ input, init });
      // SAFETY: the captured request body is this test's own JSON.stringify payload, so it parses to the { directories } shape the adapter sent.
      const body = JSON.parse(String(init?.body ?? '{}')) as { directories?: string[] };
      const chunk = body.directories ?? [];
      return Response.json({
        projects: chunk.map((directory) => ({ directory, isGitRepository: true, status: null, root: directory })),
      });
    }) as typeof fetch;
    try {
      const results = await Promise.all(directories.map((directory) => checkIsGitRepository(directory)));
      expect(results.every(Boolean)).toBe(true);
      expect(calls.length).toBe(2);
      let delivered = 0;
      for (const call of calls) {
        // SAFETY: as above, the body is this test's own payload.
        const sent = JSON.parse(String(call.init?.body)) as { directories: string[] };
        expect(sent.directories.length).toBeLessThanOrEqual(200);
        delivered += sent.directories.length;
      }
      expect(delivered).toBe(250);
    } finally {
      restoreMocks();
    }
  });
});
