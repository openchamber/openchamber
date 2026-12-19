import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { registerGitIndexWriteRoutes } from './index-write-routes.js';

const gitLibraries = {
  getPathDiff: vi.fn(),
  getPathDiffs: vi.fn(),
  getFileDiff: vi.fn(),
  getLog: vi.fn(),
  stageFiles: vi.fn(),
  unstageFiles: vi.fn(),
  isGitRepository: vi.fn(),
  getStatus: vi.fn(),
  createWorktree: vi.fn(),
  getWorktreeBootstrapStatus: vi.fn(),
  seedBranchTaskTitle: vi.fn(),
  setLinkedTaskTitle: vi.fn(),
  markGeneratedBranchName: vi.fn(),
  validateWorktreeCreate: vi.fn(),
  getWorktrees: vi.fn(),
  resolvePrimaryWorktreeRoot: vi.fn(),
  getGlobalIdentity: vi.fn(),
  getCurrentIdentity: vi.fn(),
  getRemoteUrl: vi.fn(),
  getRemotes: vi.fn(),
  getRepositoryRemoteUrls: vi.fn(),
  getProfiles: vi.fn(),
  createProfile: vi.fn(),
  updateProfile: vi.fn(),
  getProfile: vi.fn(),
  setLocalIdentity: vi.fn(),
  clearLocalIdentity: vi.fn(),
  observeWorktreeTopology: vi.fn(),
  subscribeWorktreeTopologyChanges: vi.fn(),
  removeWorktree: vi.fn(),
  teardownWorktree: vi.fn(),
  archiveWorktree: vi.fn(),
  listWorktreeArchives: vi.fn(),
  deleteWorktreeArchive: vi.fn(),
  deleteBranch: vi.fn(),
  inspectContributorCheckoutActions: vi.fn(),
  listStashesWithActions: vi.fn(),
  stashPop: vi.fn(),
};

vi.mock('./index.js', () => ({
  getPathDiff: gitLibraries.getPathDiff,
  getPathDiffs: gitLibraries.getPathDiffs,
  getFileDiff: gitLibraries.getFileDiff,
  getLog: gitLibraries.getLog,
  stageFiles: gitLibraries.stageFiles,
  unstageFiles: gitLibraries.unstageFiles,
  isGitRepository: gitLibraries.isGitRepository,
  getStatus: gitLibraries.getStatus,
  createWorktree: gitLibraries.createWorktree,
  getWorktreeBootstrapStatus: gitLibraries.getWorktreeBootstrapStatus,
  seedBranchTaskTitle: gitLibraries.seedBranchTaskTitle,
  setLinkedTaskTitle: gitLibraries.setLinkedTaskTitle,
  markGeneratedBranchName: gitLibraries.markGeneratedBranchName,
  validateWorktreeCreate: gitLibraries.validateWorktreeCreate,
  getWorktrees: gitLibraries.getWorktrees,
  resolvePrimaryWorktreeRoot: gitLibraries.resolvePrimaryWorktreeRoot,
  getGlobalIdentity: gitLibraries.getGlobalIdentity,
  getCurrentIdentity: gitLibraries.getCurrentIdentity,
  getRemoteUrl: gitLibraries.getRemoteUrl,
  getRemotes: gitLibraries.getRemotes,
  getRepositoryRemoteUrls: gitLibraries.getRepositoryRemoteUrls,
  getProfiles: gitLibraries.getProfiles,
  createProfile: gitLibraries.createProfile,
  updateProfile: gitLibraries.updateProfile,
  getProfile: gitLibraries.getProfile,
  setLocalIdentity: gitLibraries.setLocalIdentity,
  clearLocalIdentity: gitLibraries.clearLocalIdentity,
  observeWorktreeTopology: gitLibraries.observeWorktreeTopology,
  subscribeWorktreeTopologyChanges: gitLibraries.subscribeWorktreeTopologyChanges,
  removeWorktree: gitLibraries.removeWorktree,
  teardownWorktree: gitLibraries.teardownWorktree,
  archiveWorktree: gitLibraries.archiveWorktree,
  listWorktreeArchives: gitLibraries.listWorktreeArchives,
  deleteWorktreeArchive: gitLibraries.deleteWorktreeArchive,
  deleteBranch: gitLibraries.deleteBranch,
  inspectContributorCheckoutActions: gitLibraries.inspectContributorCheckoutActions,
  listStashesWithActions: gitLibraries.listStashesWithActions,
  stashPop: gitLibraries.stashPop,
}));

const { registerGitRoutes } = await import('./routes.js');

const createRouteRegistry = () => {
  const routes = new Map();

  return {
    app: {
      get(routePath, handler) {
        routes.set(`GET ${routePath}`, handler);
      },
      post(routePath, handler) {
        routes.set(`POST ${routePath}`, handler);
      },
      put(routePath, handler) {
        routes.set(`PUT ${routePath}`, handler);
      },
      delete(routePath, handler) {
        for (const path of [routePath].flat()) {
          routes.set(`DELETE ${path}`, (req, ...args) => handler({ path, ...req }, ...args));
        }
      },
    },
    getRoute(method, routePath) {
      return routes.get(`${method} ${routePath}`);
    },
  };
};

const createMockResponse = () => {
  let statusCode = 200;
  let body = null;

  return {
    status(code) {
      statusCode = code;
      return this;
    },
    set() {
      return this;
    },
    json(payload) {
      body = payload;
    },
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body;
    },
  };
};

it.each([
  ['revert', 'revertFile', { path: 'dirty.txt' }],
  ['commit', 'commit', { message: 'Save work', addAll: true }],
])('waits for an accepted %s on its own repository even when its client disconnects', async (route, method, body) => {
  const { app, getRoute } = createRouteRegistry();
  const directory = '/returning-repository';
  let finish;
  const held = new Promise((resolve) => { finish = resolve; });
  let markStarted;
  const started = new Promise((resolve) => { markStarted = resolve; });
  const write = vi.fn(() => {
    markStarted();
    return held;
  });
  const unexpectedWrite = vi.fn(() => { throw new Error('Unexpected Git write'); });
  const waitForWrites = registerGitIndexWriteRoutes(app, async () => ({
    revertFile: unexpectedWrite, commit: unexpectedWrite, [method]: write,
  }));

  const abandoned = createMockResponse();
  const mutation = getRoute('POST', `/api/git/${route}`)({ query: { directory }, body }, abandoned);
  abandoned.destroyed = true;
  let settled = false;
  const read = waitForWrites(directory).then(() => { settled = true; });
  try {
    await Promise.race([started, mutation]);
    expect(await waitForWrites('/other-repository')).toEqual([]);
    expect(write).toHaveBeenCalledTimes(1);
    expect(settled).toBe(false);
  } finally {
    finish();
    await Promise.all([mutation, read]);
  }
  expect(abandoned.statusCode).toBe(200);
  expect(settled).toBe(true);
  expect(await waitForWrites(directory)).toEqual([]);
});

it.each([
  ['revert', { directory: ['/repo'] }, { path: 'dirty.txt' }, 400, 'directory parameter is required'],
  ['revert', { directory: '/repo' }, { path: 1 }, 400, 'path parameter is required'],
  ['commit', { directory: '/repo' }, { message: [] }, 400, 'message is required'],
  ['commit', { directory: '/repo' }, null, 500, 'Request body is missing'],
])('preserves %s validation for invalid request data', async (route, query, body, status, error) => {
  const { app, getRoute } = createRouteRegistry();
  const load = vi.fn();
  registerGitIndexWriteRoutes(app, load);
  const response = createMockResponse();
  await getRoute('POST', `/api/git/${route}`)({ query, body }, response);
  expect(response.statusCode).toBe(status);
  expect(response.body).toEqual({ error });
  expect(load).not.toHaveBeenCalled();
});

it('streams a complete non-repository status beside valid repository statuses', async () => {
  const { app, getRoute } = createRouteRegistry();
  registerGitRoutes(app);
  gitLibraries.isGitRepository.mockImplementation(async directory => directory !== '/plain-folder');
  const status = { current: 'main', tracking: null, ahead: 0, behind: 0, files: [], isClean: true };
  gitLibraries.getStatus.mockResolvedValue(status);
  // Resolve the route registry's lazy import before its concurrent workers.
  await getRoute('GET', '/api/git/check')({ query: { directory: '/plain-folder' } }, createMockResponse());
  gitLibraries.isGitRepository.mockClear();
  const lines = [];
  const response = Object.assign(new EventEmitter(), {
    setHeader() {}, flushHeaders() {}, end() {},
    write(line) { lines.push(JSON.parse(line)); return true; },
  });
  await getRoute('POST', '/api/git/status/batch')({ body: { directories: ['/plain-folder', '/repo'] } }, response);
  expect(lines.sort((left, right) => left.directory.localeCompare(right.directory))).toEqual([
    { directory: '/plain-folder', isGitRepository: false, status: { ...status, current: '' } },
    { directory: '/repo', isGitRepository: true, status },
  ]);
});

describe('worktree title ownership', () => {
  it.each([[undefined, 'user'], ['user', 'user'], ['agent', 'agent']])('accepts %s ownership as %s', async (by, expected) => {
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    gitLibraries.setLinkedTaskTitle.mockResolvedValueOnce({ title: 'Task', branch: 'fix/task', applied: true });
    const response = createMockResponse();
    await getRoute('PUT', '/api/git/worktrees/title')({ query: { directory: '/wt' }, body: { title: 'Task', by } }, response);
    expect(response.statusCode).toBe(200);
    expect(gitLibraries.setLinkedTaskTitle).toHaveBeenLastCalledWith('/wt', { title: 'Task', by: expected });
  });

  it('refuses unknown ownership', async () => {
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();
    const calls = gitLibraries.setLinkedTaskTitle.mock.calls.length;
    await getRoute('PUT', '/api/git/worktrees/title')({ query: { directory: '/wt' }, body: { title: 'Task', by: 'unknown' } }, response);
    expect(response.statusCode).toBe(400);
    expect(gitLibraries.setLinkedTaskTitle.mock.calls.length).toBe(calls);
  });
});

describe('git diff failures', () => {
  it.each([
    ['GET', 'diff', 'getPathDiff'],
    ['GET', 'file-diff', 'getFileDiff'],
    ['POST', 'diffs', 'getPathDiffs'],
  ])('keeps unexpected %s %s failures as 500', async (method, endpoint, operation) => {
    gitLibraries[operation].mockRejectedValueOnce(new Error('permission denied'));
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await getRoute(method, `/api/git/${endpoint}`)({ query: { directory: '/repo', path: 'file.txt' }, body: { paths: ['file.txt'] } }, response);
      expect(response.statusCode).toBe(500);
      expect(response.body).toEqual({ error: 'permission denied' });
      expect(error).toHaveBeenCalledOnce();
    } finally {
      error.mockRestore();
    }
  });

  it.each([['path_not_found', 404], ['nested_repository', 422], ['untracked_directory', 422]])('preserves %s path errors', async (code, status) => {
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    for (const [endpoint, operation] of [['diff', 'getPathDiff'], ['file-diff', 'getFileDiff']]) {
      gitLibraries[operation].mockRejectedValueOnce(Object.assign(new Error('Path unavailable'), { code }));
      const response = createMockResponse();
      await getRoute('GET', `/api/git/${endpoint}`)({ query: { directory: '/repo', path: 'file.txt' } }, response);
      expect(response.statusCode).toBe(status);
      expect(response.body).toEqual({ code, error: 'Path unavailable' });
    }
  });
});

describe('stash routes', () => {
  it('lists stashes with their hash-action availability', async () => {
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const state = { stashes: [{ ref: 'stash@{0}', hash: 'a'.repeat(40), message: 'On main: one', relativeTime: 'now' }], hashActions: { available: false, reason: 'git-too-old', version: '2.33.0' } };
    gitLibraries.listStashesWithActions.mockResolvedValueOnce(state);
    const response = createMockResponse();

    await getRoute('GET', '/api/git/stashes')({ query: { directory: '/repo' } }, response);

    expect(gitLibraries.listStashesWithActions).toHaveBeenCalledWith('/repo');
    expect(response.body).toEqual(state);
  });

  it('reports when a pop applied the changes before its drop failed', async () => {
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const [error, applied] of [[Object.assign(new Error('dropping failed'), { applied: true }), true], [new Error('apply failed'), false]]) {
        gitLibraries.stashPop.mockRejectedValueOnce(error);
        const response = createMockResponse();
        await getRoute('POST', '/api/git/stash/pop')({ query: { directory: '/repo' }, body: { ref: 'a'.repeat(40) } }, response);
        expect(response.statusCode).toBe(500);
        expect(response.body).toEqual({ error: error.message, applied });
      }
    } finally {
      log.mockRestore();
    }
  });
});

describe('git route renderer DTOs', () => {
  beforeEach(() => {
    gitLibraries.getGlobalIdentity.mockReset();
    gitLibraries.getCurrentIdentity.mockReset();
    gitLibraries.getRemoteUrl.mockReset();
    gitLibraries.getRemotes.mockReset();
    gitLibraries.getRepositoryRemoteUrls.mockReset();
    gitLibraries.getRepositoryRemoteUrls.mockResolvedValue([]);
    gitLibraries.getProfiles.mockReset();
    gitLibraries.createProfile.mockReset();
    gitLibraries.updateProfile.mockReset();
    gitLibraries.getProfile.mockReset();
    gitLibraries.setLocalIdentity.mockReset();
  });

  it('omits SSH transport configuration from identity summaries', async () => {
    gitLibraries.getGlobalIdentity.mockResolvedValue({
      userName: 'Global Author', userEmail: 'global@example.com', sshCommand: 'ssh -i /private/global-key',
    });
    gitLibraries.getCurrentIdentity.mockResolvedValue({
      userName: 'Local Author', userEmail: 'local@example.com', sshCommand: 'ssh -i /private/local-key',
    });
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const globalResponse = createMockResponse();
    const currentResponse = createMockResponse();

    await getRoute('GET', '/api/git/global-identity')({ query: {} }, globalResponse);
    await getRoute('GET', '/api/git/current-identity')({ query: { directory: '/repo' } }, currentResponse);

    expect(globalResponse.body).toEqual({ userName: 'Global Author', userEmail: 'global@example.com' });
    expect(currentResponse.body).toEqual({ userName: 'Local Author', userEmail: 'local@example.com' });
  });

  it('redacts remote credentials, query parameters, and fragments', async () => {
    const rawUrl = 'https://token:password@Example.com/team/repo.git?access=secret#fragment';
    gitLibraries.getRemoteUrl.mockResolvedValue(rawUrl);
    gitLibraries.getRemotes.mockResolvedValue([{ name: 'origin', fetchUrl: rawUrl, pushUrl: rawUrl }]);
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const urlResponse = createMockResponse();
    const remotesResponse = createMockResponse();

    await getRoute('GET', '/api/git/remote-url')({ query: { directory: '/repo' } }, urlResponse);
    await getRoute('GET', '/api/git/remotes')({ query: { directory: '/repo' } }, remotesResponse);

    expect(urlResponse.body).toEqual({ url: 'https://example.com/team/repo.git' });
    expect(remotesResponse.body).toEqual([{
      name: 'origin', fetchUrl: 'https://example.com/team/repo.git', pushUrl: 'https://example.com/team/repo.git',
    }]);
  });

  it('drops malformed URL-like remotes instead of exposing their raw text', async () => {
    gitLibraries.getRemoteUrl.mockResolvedValue('https://token:secret@');
    gitLibraries.getRemotes.mockResolvedValue([{
      name: 'origin', fetchUrl: 'https://token:secret@', pushUrl: 'https://token:secret@',
    }]);
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const urlResponse = createMockResponse();
    const remotesResponse = createMockResponse();

    await getRoute('GET', '/api/git/remote-url')({ query: { directory: '/repo' } }, urlResponse);
    await getRoute('GET', '/api/git/remotes')({ query: { directory: '/repo' } }, remotesResponse);

    expect(urlResponse.body).toEqual({ url: null });
    expect(remotesResponse.body).toEqual([{ name: 'origin', fetchUrl: '', pushUrl: '' }]);
  });

  it('does not offer a remote that is a path on disk', async () => {
    gitLibraries.getRemotes.mockResolvedValue([
      // A path with a space reads as empty here, the way simple-git splits it.
      { name: 'backup', fetchUrl: '', pushUrl: '' },
      { name: 'mirror', fetchUrl: 'https://example.com/team/mirror.git', pushUrl: 'file:///srv/git/mirror.git' },
      { name: 'origin', fetchUrl: 'git@example.com:team/repo.git', pushUrl: 'git@example.com:team/repo.git' },
    ]);
    gitLibraries.getRepositoryRemoteUrls.mockResolvedValue([
      { name: 'backup', fetchUrl: '/srv/My Drive/project.git', pushUrl: '/srv/My Drive/project.git' },
      { name: 'mirror', fetchUrl: 'https://example.com/team/mirror.git', pushUrl: 'file:///srv/git/mirror.git' },
      { name: 'origin', fetchUrl: 'git@example.com:team/repo.git', pushUrl: 'git@example.com:team/repo.git' },
    ]);
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();

    await getRoute('GET', '/api/git/remotes')({ query: { directory: '/repo' } }, response);

    expect(response.body).toEqual([
      { name: 'origin', fetchUrl: 'git@example.com:team/repo.git', pushUrl: 'git@example.com:team/repo.git' },
    ]);
  });

  it('projects stored profiles to the public author DTO', async () => {
    gitLibraries.getProfiles.mockReturnValue([{
      id: 'author-one', name: 'Work', userName: 'Author', userEmail: 'author@example.com',
      authType: 'ssh', sshKey: '/private/key', host: 'legacy.example',
      signCommits: true, signingKey: '/public/signing.pub', color: 'string', icon: 'briefcase',
    }]);
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();

    await getRoute('GET', '/api/git/identities')({ query: {} }, response);

    expect(response.body).toEqual([{
      id: 'author-one', name: 'Work', userName: 'Author', userEmail: 'author@example.com',
      // The legacy transport fields name no credential this build can resolve,
      // so the identity reads as System Git with no account.
      account: null, transport: 'system',
      signCommits: true, signingKey: '/public/signing.pub', color: 'string', icon: 'briefcase',
    }]);
  });

  it('rejects legacy profile fields before create or update', async () => {
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const createResponse = createMockResponse();
    const updateResponse = createMockResponse();
    const profile = { id: 'author-one', name: 'Work', userName: 'Author', userEmail: 'author@example.com' };

    await getRoute('POST', '/api/git/identities')({ body: { ...profile, sshKey: '/client/key' } }, createResponse);
    await getRoute('PUT', '/api/git/identities/:id')({
      params: { id: profile.id }, body: { ...profile, authType: 'token', host: 'legacy.example' },
    }, updateResponse);

    expect(createResponse.statusCode).toBe(400);
    expect(updateResponse.statusCode).toBe(400);
    expect(gitLibraries.createProfile).not.toHaveBeenCalled();
    expect(gitLibraries.updateProfile).not.toHaveBeenCalled();
  });

  it('applies the global author by removing the repository own, never copying it in', async () => {
    gitLibraries.getGlobalIdentity.mockResolvedValue({
      userName: 'Global Author', userEmail: 'global@example.com', sshCommand: 'ssh -i /private/global-key',
    });
    gitLibraries.clearLocalIdentity.mockResolvedValue(true);
    gitLibraries.setLocalIdentity.mockResolvedValue(undefined);
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();

    await getRoute('POST', '/api/git/set-identity')({
      query: { directory: '/repo' }, body: { profileId: 'global' },
    }, response);

    // The global identity is the machine's own setup: System Git, no account.
    const globalProfile = {
      id: 'global', name: 'Global Author', userName: 'Global Author', userEmail: 'global@example.com',
      account: null, transport: 'system',
    };
    // Choosing it means no override applies here, so the repository stops
    // naming an author rather than pinning the machine's current one.
    expect(gitLibraries.clearLocalIdentity).toHaveBeenCalledWith('/repo');
    expect(gitLibraries.setLocalIdentity).not.toHaveBeenCalled();
    expect(response.body).toEqual({ success: true, profile: globalProfile });
  });

  it('applies the global author on a machine that has none of its own', async () => {
    // A fresh install has no user.name anywhere. "No override applies here" is
    // still a true thing to say about a repository, and refusing it left the
    // provider and transport applied with the author half-written.
    gitLibraries.getGlobalIdentity.mockResolvedValue({ userName: null, userEmail: null, sshCommand: null });
    gitLibraries.clearLocalIdentity.mockResolvedValue(true);
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();

    await getRoute('POST', '/api/git/set-identity')({
      query: { directory: '/repo' }, body: { profileId: 'global' },
    }, response);

    expect(gitLibraries.clearLocalIdentity).toHaveBeenCalledWith('/repo');
    expect(gitLibraries.setLocalIdentity).not.toHaveBeenCalled();
    expect(response.body).toEqual({ success: true, profile: null });
    expect(response.statusCode).toBe(200);
  });

  it('does not pass retained migration fields into author application', async () => {
    gitLibraries.getProfile.mockReturnValue({
      id: 'author-one', name: 'Work', userName: 'Author', userEmail: 'author@example.com',
      authType: 'ssh', sshKey: '/private/key', host: 'legacy.example',
      signCommits: true, signingKey: '/public/signing.pub',
    });
    gitLibraries.setLocalIdentity.mockResolvedValue(undefined);
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();

    await getRoute('POST', '/api/git/set-identity')({
      query: { directory: '/repo' }, body: { profileId: 'author-one' },
    }, response);

    const publicProfile = {
      id: 'author-one', name: 'Work', userName: 'Author', userEmail: 'author@example.com',
      account: null, transport: 'system',
      signCommits: true, signingKey: '/public/signing.pub',
    };
    expect(gitLibraries.setLocalIdentity).toHaveBeenCalledWith('/repo', publicProfile);
    expect(response.body).toEqual({ success: true, profile: publicProfile });
  });
});

describe('git log errors', () => {
  it('returns a missing revision as 404 without logging a server failure', async () => {
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    gitLibraries.getLog.mockRejectedValueOnce(Object.assign(new Error("Revision 'feature' not found"), { code: 'revision_not_found' }));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const res = createMockResponse();
      await getRoute('GET', '/api/git/log')({ query: { directory: '/repo', to: 'feature' } }, res);
      expect(res.statusCode).toBe(404);
      expect(res.body).toMatchObject({ code: 'revision_not_found' });
      expect(log).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  it('keeps unexpected Git failures as server errors', async () => {
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    gitLibraries.getLog.mockRejectedValueOnce(new Error('Git failed'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const res = createMockResponse();
      await getRoute('GET', '/api/git/log')({ query: { directory: '/repo', to: 'feature' } }, res);
      expect(res.statusCode).toBe(500);
      expect(log).toHaveBeenCalledOnce();
    } finally {
      log.mockRestore();
    }
  });
});

describe('git routes index mutations', () => {
  beforeEach(() => {
    gitLibraries.stageFiles.mockReset();
    gitLibraries.unstageFiles.mockReset();
    gitLibraries.isGitRepository.mockReset();
    gitLibraries.getStatus.mockReset();
  });

  it('accepts legacy stage path payloads', async () => {
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();

    await getRoute('POST', '/api/git/stage')(
      { query: { directory: '/repo' }, body: { path: 'a.ts' } },
      response,
    );

    expect(response.statusCode).toBe(200);
    expect(gitLibraries.stageFiles).toHaveBeenCalledWith('/repo', ['a.ts']);
  });

  it('accepts bulk stage paths payloads', async () => {
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();

    await getRoute('POST', '/api/git/stage')(
      { query: { directory: '/repo' }, body: { paths: ['a.ts', 'b.ts'] } },
      response,
    );

    expect(response.statusCode).toBe(200);
    expect(gitLibraries.stageFiles).toHaveBeenCalledWith('/repo', ['a.ts', 'b.ts']);
  });

  it('accepts legacy unstage path payloads', async () => {
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();

    await getRoute('POST', '/api/git/unstage')(
      { query: { directory: '/repo' }, body: { path: 'a.ts' } },
      response,
    );

    expect(response.statusCode).toBe(200);
    expect(gitLibraries.unstageFiles).toHaveBeenCalledWith('/repo', ['a.ts']);
  });

  it('accepts bulk unstage paths payloads', async () => {
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();

    await getRoute('POST', '/api/git/unstage')(
      { query: { directory: '/repo' }, body: { paths: ['a.ts', 'b.ts'] } },
      response,
    );

    expect(response.statusCode).toBe(200);
    expect(gitLibraries.unstageFiles).toHaveBeenCalledWith('/repo', ['a.ts', 'b.ts']);
  });

  it.each([['stage', 'stageFiles'], ['unstage', 'unstageFiles']])('accepts a file name made only of spaces to %s', async (action, library) => {
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();
    await getRoute('POST', `/api/git/${action}`)({ query: { directory: '/repo' }, body: { path: '  ' } }, response);
    expect(response.statusCode).toBe(200);
    expect(gitLibraries[library]).toHaveBeenCalledWith('/repo', ['  ']);
  });

  it('rejects invalid path payloads before calling git', async () => {
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();

    await getRoute('POST', '/api/git/stage')(
      { query: { directory: '/repo' }, body: { paths: ['', null] } },
      response,
    );

    expect(response.statusCode).toBe(400);
    expect(response.body).toEqual({ error: 'path parameter is required' });
    expect(gitLibraries.stageFiles).not.toHaveBeenCalled();
  });
});

describe('contributor worktree authority', () => {
  const sourceRequest = {
    context: {
      provider: 'github', instance: 'github.com', directory: '/repo', repositoryId: 'repo_one',
      accountId: 'account_one', bindingRevision: 2, primaryRemote: 'origin',
    },
    project: { id: 'acme/app', owner: 'acme', name: 'app' }, number: 42,
    expectedHeadSha: 'a'.repeat(40), requestedRemoteName: 'pr-alice',
  };
  const resolvedSource = {
    context: sourceRequest.context,
    targetProject: sourceRequest.project,
    sourceProject: { id: 'alice/app', owner: 'alice', name: 'app' },
    number: 42, headRef: 'refs/heads/feature', headSha: 'a'.repeat(40),
    requestedRemoteName: 'pr-alice', endpoint: 'https://github.com/alice/app.git',
    classification: 'contributor-fork',
  };

  beforeEach(() => {
    gitLibraries.createWorktree.mockReset();
    gitLibraries.validateWorktreeCreate.mockReset();
    gitLibraries.validateWorktreeCreate.mockResolvedValue({ ok: true, errors: [] });
    gitLibraries.createWorktree.mockResolvedValue({ path: '/repo-pr-42' });
  });

  it('answers a stored source SHA that is not a string as a changed checkout without deciding trust', async () => {
    const record = {
      repositoryId: 'repo_one', revision: 4,
      provenance: { kind: 'contributor-fork', sourceSha: ['a'.repeat(40)], setupCommand: '' },
    };
    const decideCheckoutTrust = vi.fn();
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, {
      contributorProvenance: { read: vi.fn(async () => record) },
      networkOperations: { decideCheckoutTrust },
    });
    for (const [method, body] of [['GET', undefined], ['POST', { digest: 'digest', decision: 'run' }]]) {
      const response = createMockResponse();
      await getRoute(method, '/api/git/worktrees/checkout-trust')({ query: { directory: '/repo' }, body }, response);
      expect(response.statusCode).toBe(409);
      expect(response.body).toEqual({ error: 'Git repository configuration changed', code: 'STALE_CONFIG' });
    }
    expect(decideCheckoutTrust).not.toHaveBeenCalled();
  });

  it('uses only a server-resolved endpoint and managed transfer', async () => {
    const resolveChangeRequestSource = vi.fn(async () => resolvedSource);
    const resolvedAccount = {
      credentialId: resolvedSource.context.accountId, credentialRevision: 3,
      providerUserId: 'github.com#42', status: 'valid',
    };
    const resolveSourceControlAccount = vi.fn(async () => resolvedAccount);
    const transferContributorHead = vi.fn(async () => ({ state: 'succeeded' }));
    const createHttpsCredentialReference = vi.fn(() => 'credential_reference');
    const contributorProvenance = { compareAndSwap: vi.fn() };
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, {
      resolveChangeRequestSource, createHttpsCredentialReference,
      resolveSourceControlAccount,
      networkOperations: {
        transferContributorHead,
        hydrateBoundCheckout: vi.fn(async () => ({ status: 'not-needed', submodules: [], lfs: [] })),
      },
      contributorProvenance,
      worktreeBootstrapStore: { read: vi.fn(), write: vi.fn() },
    });
    const response = createMockResponse();

    await getRoute('POST', '/api/git/worktrees')({
      query: { directory: '/repo' },
      body: { mode: 'existing', worktreeName: 'pr-42', branchName: 'feature', changeRequestSource: sourceRequest },
    }, response);

    expect(response.statusCode).toBe(200);
    expect(resolveChangeRequestSource).toHaveBeenCalledWith(sourceRequest);
    expect(resolveSourceControlAccount).toHaveBeenCalledExactlyOnceWith(resolvedSource.context);
    expect(createHttpsCredentialReference).toHaveBeenCalledExactlyOnceWith({
      provider: 'github', instance: 'github.com', credentialId: resolvedSource.context.accountId,
      credentialRevision: 3, providerUserId: 'github.com#42',
    });
    expect(transferContributorHead).toHaveBeenCalledWith(expect.objectContaining({
      directory: '/repo', sourceRequest, source: resolvedSource,
      credentialId: 'credential_reference', destinationRef: 'refs/remotes/pr-alice/feature',
    }));
    expect(gitLibraries.createWorktree).toHaveBeenCalledWith('/repo', expect.objectContaining({
      contributorFork: true, ensureRemoteName: 'pr-alice',
      ensureRemoteUrl: 'https://github.com/alice/app.git', contributorTransferComplete: true,
    }), expect.objectContaining({ contributorProvenance, contributorSource: resolvedSource }));
  });

  it('fetches a same-repository change request onto the primary remote it already has', async () => {
    gitLibraries.getRepositoryRemoteUrls.mockResolvedValue([
      { name: 'origin', fetchUrl: 'git@github.com:acme/app.git', pushUrl: 'git@github.com:acme/app.git' },
    ]);
    const sameRepository = {
      ...resolvedSource,
      sourceProject: sourceRequest.project,
      classification: 'same-repository',
      endpoint: 'https://github.com/acme/app.git',
    };
    const transferContributorHead = vi.fn(async () => ({ state: 'succeeded' }));
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, {
      resolveChangeRequestSource: vi.fn(async () => sameRepository),
      resolveSourceControlAccount: vi.fn(async () => ({
        credentialId: resolvedSource.context.accountId, credentialRevision: 3,
        providerUserId: 'github.com#42', status: 'valid',
      })),
      createHttpsCredentialReference: vi.fn(() => 'credential_reference'),
      networkOperations: {
        transferContributorHead,
        hydrateBoundCheckout: vi.fn(async () => ({ status: 'not-needed', submodules: [], lfs: [] })),
      },
      contributorProvenance: { compareAndSwap: vi.fn() },
      worktreeBootstrapStore: { read: vi.fn(), write: vi.fn() },
    });
    const response = createMockResponse();

    await getRoute('POST', '/api/git/worktrees')({
      query: { directory: '/repo' },
      body: { mode: 'existing', worktreeName: 'pr-42', branchName: 'feature', changeRequestSource: sourceRequest },
    }, response);

    expect(response.statusCode).toBe(200);
    // The head still comes from the provider's endpoint; no second remote names the same project.
    expect(transferContributorHead).toHaveBeenCalledWith(expect.objectContaining({ destinationRef: 'refs/remotes/origin/feature' }));
    expect(gitLibraries.createWorktree).toHaveBeenCalledWith('/repo', expect.objectContaining({
      contributorFork: false, ensureRemoteName: 'origin', ensureRemoteUrl: 'git@github.com:acme/app.git',
    }), expect.anything());
  });

  it('passes the exact contributor source to hydration', async () => {
    const hydrateBoundCheckout = vi.fn(async () => ({ status: 'not-needed', submodules: [], lfs: [] }));
    gitLibraries.createWorktree.mockImplementationOnce(async (_directory, _input, options) => {
      await options.hydrateCheckout({ directory: '/repo-pr-42', parentRemoteName: 'pr-alice' });
      return { path: '/repo-pr-42' };
    });
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, {
      resolveChangeRequestSource: vi.fn(async () => resolvedSource),
      resolveSourceControlAccount: vi.fn(async () => ({
        credentialId: resolvedSource.context.accountId, credentialRevision: 3,
        providerUserId: 'github.com#42', status: 'valid',
      })),
      createHttpsCredentialReference: vi.fn(() => 'credential_reference'),
      networkOperations: {
        transferContributorHead: vi.fn(async () => ({ state: 'succeeded' })),
        hydrateBoundCheckout,
      },
      contributorProvenance: { compareAndSwap: vi.fn() },
      worktreeBootstrapStore: { read: vi.fn(), write: vi.fn() },
    });
    const response = createMockResponse();

    await getRoute('POST', '/api/git/worktrees')({
      query: { directory: '/repo' },
      body: { mode: 'existing', worktreeName: 'pr-42', branchName: 'feature', changeRequestSource: sourceRequest },
    }, response);

    expect(hydrateBoundCheckout).toHaveBeenCalledWith(expect.objectContaining({
      directory: '/repo-pr-42', parentRemoteName: 'pr-alice', parentEndpoint: resolvedSource.endpoint,
    }));
  });

  it('does not choose a provider remote when checkout authority is absent', async () => {
    const hydrateBoundCheckout = vi.fn(async () => ({ status: 'authorization-required', submodules: [], lfs: [] }));
    gitLibraries.createWorktree.mockImplementationOnce(async (_directory, _input, options) => {
      await options.hydrateCheckout({ directory: '/repo-local', parentRemoteName: '' });
      return { path: '/repo-local' };
    });
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, {
      getSourceControlBinding: vi.fn(async () => ({
        revision: 7,
        repository: { repositoryId: 'repo_one', configRevision: 'config_one' },
        binding: {
          providers: [{ primaryRemote: 'github' }, { primaryRemote: 'gitlab' }],
          remotes: [{ name: 'github' }, { name: 'gitlab' }, { name: 'backup' }],
        },
      })),
      networkOperations: { hydrateBoundCheckout },
      worktreeBootstrapStore: { read: vi.fn(), write: vi.fn() },
    });
    const response = createMockResponse();

    await getRoute('POST', '/api/git/worktrees')({
      query: { directory: '/repo' }, body: { mode: 'new', branchName: 'feature' },
    }, response);

    expect(hydrateBoundCheckout).toHaveBeenCalledWith(expect.objectContaining({ parentRemoteName: '' }));
  });

  it('hydrates an unbound checkout under the unbound revision and passes the durable store', async () => {
    const hydrateBoundCheckout = vi.fn(async () => ({ status: 'not-needed', submodules: [], lfs: [] }));
    const worktreeBootstrapStore = { read: vi.fn(), write: vi.fn(), remove: vi.fn() };
    gitLibraries.createWorktree.mockImplementationOnce(async (_directory, _input, options) => {
      expect(options.bootstrapStore).toBe(worktreeBootstrapStore);
      await options.hydrateCheckout({ directory: '/repo-local', parentRemoteName: '' });
      return { path: '/repo-local' };
    });
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, {
      getSourceControlBinding: vi.fn(async () => ({
        revision: 0,
        repository: { repositoryId: 'repo_one', configRevision: 'config_one' },
        binding: null,
      })),
      networkOperations: { hydrateBoundCheckout },
      worktreeBootstrapStore,
    });
    const response = createMockResponse();

    await getRoute('POST', '/api/git/worktrees')({
      query: { directory: '/repo' }, body: { mode: 'new', branchName: 'feature' },
    }, response);

    expect(response.statusCode).toBe(200);
    expect(hydrateBoundCheckout).toHaveBeenCalledWith({
      directory: '/repo-local',
      parentRemoteName: '',
      parentEndpoint: undefined,
      repositoryAuthority: { repositoryId: 'repo_one', bindingRevision: 0, configRevision: 'config_one' },
    });
  });

  it('rejects client-supplied contributor endpoint and classification', async () => {
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();
    await getRoute('POST', '/api/git/worktrees')({
      query: { directory: '/repo' },
      body: { contributorFork: true, ensureRemoteUrl: 'https://attacker.example/repository.git' },
    }, response);
    expect(response.statusCode).toBe(400);
    expect(gitLibraries.createWorktree).not.toHaveBeenCalled();
  });
});

describe('worktree provenance listing', () => {
  it('uses one bounded provenance batch and keeps completed records visible', async () => {
    gitLibraries.getWorktrees.mockResolvedValueOnce([
      { path: '/repo-main', branch: 'main' },
      { path: '/repo-contributor', branch: 'feature' },
    ]);
    const readMany = vi.fn(async () => [
      { revision: 0, provenance: null },
      { revision: 3, provenance: { kind: 'contributor-fork' } },
    ]);
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, { contributorProvenance: { readMany } });
    const response = createMockResponse();

    await getRoute('GET', '/api/git/worktrees')({ query: { directory: '/repo' } }, response);

    expect(readMany).toHaveBeenCalledOnce();
    expect(readMany).toHaveBeenCalledWith(['/repo-main', '/repo-contributor']);
    expect(response.body).toEqual([
      { path: '/repo-main', branch: 'main' },
      {
        path: '/repo-contributor', branch: 'feature',
        provenance: { kind: 'contributor-fork', revision: 3, trust: 'untrusted', push: 'destination-selection-required' },
      },
    ]);
  });
});

describe('git worktree topology routes', () => {
  beforeEach(() => {
    gitLibraries.isGitRepository.mockReset();
    gitLibraries.getStatus.mockReset();
    gitLibraries.getWorktrees.mockReset();
    gitLibraries.observeWorktreeTopology.mockReset();
    gitLibraries.subscribeWorktreeTopologyChanges.mockReset();
    gitLibraries.observeWorktreeTopology.mockResolvedValue(undefined);
  });

  it('observes the repository topology while serving status, never for non-repositories', async () => {
    gitLibraries.isGitRepository.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    gitLibraries.getStatus.mockResolvedValue({ current: 'main' });
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const route = getRoute('GET', '/api/git/status');

    const repoResponse = createMockResponse();
    await route({ query: { directory: '/repo' } }, repoResponse);
    expect(repoResponse.body).toEqual({ current: 'main' });
    expect(gitLibraries.observeWorktreeTopology).toHaveBeenCalledWith('/repo');

    await route({ query: { directory: '/plain-folder' } }, createMockResponse());
    expect(gitLibraries.observeWorktreeTopology).toHaveBeenCalledTimes(1);
  });

  it('observes topology after a repository listing and reports listing failures', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    gitLibraries.getWorktrees
      .mockResolvedValueOnce([{ path: '/repo', branch: 'main' }])
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('git failed'));
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const route = getRoute('GET', '/api/git/worktrees');

    const listed = createMockResponse();
    await route({ query: { directory: '/repo' } }, listed);
    expect(listed.body).toEqual([{ path: '/repo', branch: 'main' }]);
    expect(gitLibraries.observeWorktreeTopology).toHaveBeenCalledWith('/repo');

    await route({ query: { directory: '/plain-folder' } }, createMockResponse());
    expect(gitLibraries.observeWorktreeTopology).toHaveBeenCalledTimes(1);

    const failed = createMockResponse();
    await route({ query: { directory: '/repo' } }, failed);
    expect(failed.statusCode).toBe(500);
    expect(failed.body).toEqual({ error: 'git failed' });
    errorSpy.mockRestore();
  });

  it('forwards topology changes to the control event emitter once', async () => {
    let listener = null;
    gitLibraries.subscribeWorktreeTopologyChanges.mockImplementation((next) => {
      listener = next;
      return () => undefined;
    });
    gitLibraries.getWorktrees.mockResolvedValue([]);
    const emitWorktreeChanged = vi.fn();
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, { emitWorktreeChanged });
    const route = getRoute('GET', '/api/git/worktrees');

    await route({ query: { directory: '/repo' } }, createMockResponse());
    await route({ query: { directory: '/repo' } }, createMockResponse());
    expect(gitLibraries.subscribeWorktreeTopologyChanges).toHaveBeenCalledTimes(1);

    listener({ directories: ['/repo'], at: 123 });
    expect(emitWorktreeChanged).toHaveBeenCalledWith({ directories: ['/repo'], at: 123 });
  });
});

describe('git worktree archive routes', () => {
  const worktreeBootstrapStore = { remove: vi.fn() };

  it('archives with the sessions, the bootstrap store and a disposal hook, like a removal', async () => {
    gitLibraries.archiveWorktree.mockResolvedValue({ id: 'a1' });
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, {
      worktreeBootstrapStore,
      buildOpenCodeUrl: (routePath) => `http://opencode.test${routePath}`,
      getOpenCodeAuthHeaders: () => ({}),
    });
    const response = createMockResponse();
    await getRoute('POST', '/api/git/worktrees/archives')(
      { query: { directory: '/repo' }, body: { directory: '/repo/wt', id: 'a1', sessionIds: ['ses_1'] } },
      response,
    );
    expect(response.statusCode).toBe(200);
    expect(gitLibraries.archiveWorktree).toHaveBeenCalledWith('/repo', expect.objectContaining({
      directory: '/repo/wt',
      id: 'a1',
      sessionIds: ['ses_1'],
      disposeInstance: expect.any(Function),
    }), { bootstrapStore: worktreeBootstrapStore });
  });

  it('answers 404 for an archive that is gone', async () => {
    gitLibraries.deleteWorktreeArchive.mockRejectedValue(Object.assign(new Error('Worktree archive not found'), { code: 'WORKTREE_ARCHIVE_NOT_FOUND' }));
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, { worktreeBootstrapStore });
    const response = createMockResponse();
    await getRoute('DELETE', '/api/git/worktrees/archives')({ query: { directory: '/repo' }, body: { id: 'gone' } }, response);
    expect(response.statusCode).toBe(404);
  });

  it('lists the archives of the project', async () => {
    gitLibraries.listWorktreeArchives.mockResolvedValue([{ id: 'a1' }]);
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, { worktreeBootstrapStore });
    const response = createMockResponse();
    await getRoute('GET', '/api/git/worktrees/archives')({ query: { directory: '/repo' } }, response);
    expect(response.body).toEqual({ archives: [{ id: 'a1' }] });
  });
});

describe('git worktree teardown routes', () => {
  const worktreeBootstrapStore = { remove: vi.fn() };
  const teardownFailure = () => Object.assign(new Error('Worktree teardown command failed, so the worktree was kept: no compose file'), { code: 'WORKTREE_TEARDOWN_FAILED' });

  beforeEach(() => {
    gitLibraries.removeWorktree.mockReset();
    gitLibraries.archiveWorktree.mockReset();
    gitLibraries.teardownWorktree.mockReset();
  });

  it('tells removal and teardown alone which checkouts are a contributor fork, and fails closed', async () => {
    const read = vi.fn(async (directory) => {
      if (directory === '/repo/broken') throw new Error('provenance store unreadable');
      return { provenance: directory === '/repo/fork' ? { kind: 'contributor-fork' } : null };
    });
    gitLibraries.removeWorktree.mockResolvedValue(true);
    gitLibraries.teardownWorktree.mockResolvedValue(true);
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, { worktreeBootstrapStore, contributorProvenance: { read } });

    await getRoute('DELETE', '/api/git/worktrees')({ query: { directory: '/repo' }, body: { directory: '/repo/fork', teardownCommand: './scripts/stop.sh' } }, createMockResponse());
    await getRoute('POST', '/api/git/worktrees/teardown')({ query: { directory: '/repo' }, body: { directory: '/repo/fork', teardownCommand: './scripts/stop.sh' } }, createMockResponse());

    const hooks = [
      gitLibraries.removeWorktree.mock.calls[0][1],
      gitLibraries.teardownWorktree.mock.calls[0][1],
    ];
    for (const input of hooks) {
      expect(input.teardownCommand).toBe('./scripts/stop.sh');
      await expect(input.isContributorCheckout('/repo/fork')).resolves.toBe(true);
      await expect(input.isContributorCheckout('/repo/own')).resolves.toBe(false);
      await expect(input.isContributorCheckout('/repo/broken')).rejects.toThrow('provenance store unreadable');
    }
  });

  it('answers a failed teardown with its code, on a delete and on a teardown alone', async () => {
    gitLibraries.removeWorktree.mockRejectedValue(teardownFailure());
    gitLibraries.teardownWorktree.mockRejectedValue(teardownFailure());
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, { worktreeBootstrapStore });
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const removal = createMockResponse();
      await getRoute('DELETE', '/api/git/worktrees')({ query: { directory: '/repo' }, body: { directory: '/repo/wt', teardownCommand: 'docker compose down' } }, removal);
      const teardown = createMockResponse();
      await getRoute('POST', '/api/git/worktrees/teardown')({ query: { directory: '/repo' }, body: { directory: '/repo/wt', teardownCommand: 'docker compose down' } }, teardown);
      for (const response of [removal, teardown]) {
        expect(response.statusCode).toBe(500);
        expect(response.body).toEqual({ error: 'Worktree teardown command failed, so the worktree was kept: no compose file', code: 'WORKTREE_TEARDOWN_FAILED' });
      }
      expect(gitLibraries.teardownWorktree).toHaveBeenCalledWith('/repo', expect.objectContaining({ directory: '/repo/wt', teardownCommand: 'docker compose down' }));
    } finally {
      consoleError.mockRestore();
    }
  });
});

describe('git worktree removal instance disposal', () => {
  let fetchMock;
  const worktreeBootstrapStore = { remove: vi.fn() };

  const createJsonResponse = (payload, status = 200) => new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });

  beforeEach(() => {
    gitLibraries.removeWorktree.mockReset();
    fetchMock = vi.fn(async () => createJsonResponse(true));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('passes a disposal hook that targets the removed worktree when the runtime helpers are wired', async () => {
    gitLibraries.removeWorktree.mockResolvedValue(true);
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, {
      worktreeBootstrapStore,
      emitWorktreeChanged: vi.fn(),
      buildOpenCodeUrl: (routePath) => `http://opencode.test${routePath}`,
      getOpenCodeAuthHeaders: () => ({ Authorization: 'Bearer test' }),
    });

    const response = createMockResponse();
    await getRoute('DELETE', '/api/git/worktrees')(
      { query: { directory: '/repo' }, body: { directory: '/repo/wt', deleteLocalBranch: true } },
      response,
    );

    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual({ success: true });
    expect(gitLibraries.removeWorktree).toHaveBeenCalledWith('/repo', expect.objectContaining({
      directory: '/repo/wt',
      deleteLocalBranch: true,
    }), { bootstrapStore: worktreeBootstrapStore });

    const disposeInstance = gitLibraries.removeWorktree.mock.calls[0][1].disposeInstance;
    fetchMock.mockImplementation(async (input, init) => (
      new Request(input, init).method === 'GET'
        ? createJsonResponse([{ directory: '/repo/wt' }])
        : new Response(null, { status: 204 })
    ));
    await disposeInstance('/repo/wt');

    const requests = fetchMock.mock.calls.map(([input, init]) => new Request(input, init));
    const evictions = requests.filter((request) => request.method === 'DELETE');
    expect(evictions).toHaveLength(1);
    // OpenCode 2's location eviction; the v1 /instance/dispose route is gone.
    const url = new URL(evictions[0].url);
    expect(url.origin + url.pathname).toBe('http://opencode.test/api/debug/location');
    expect(url.searchParams.get('location[directory]')).toBe('/repo/wt');
    expect(evictions[0].headers.get('authorization')).toBe('Bearer test');
  });

  it('evicts every running location inside the removed worktree, such as a project folder', async () => {
    gitLibraries.removeWorktree.mockResolvedValue(true);
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, {
      worktreeBootstrapStore,
      buildOpenCodeUrl: (routePath) => `http://opencode.test${routePath}`,
      getOpenCodeAuthHeaders: () => ({}),
    });
    await getRoute('DELETE', '/api/git/worktrees')(
      { query: { directory: '/repo/ai' }, body: { directory: '/repo/wt' } },
      createMockResponse(),
    );

    const disposeInstance = gitLibraries.removeWorktree.mock.calls[0][1].disposeInstance;
    fetchMock.mockImplementation(async (input, init) => (
      new Request(input, init).method === 'GET'
        ? createJsonResponse([
          { directory: '/repo' },
          { directory: '/repo/ai' },
          { directory: '/repo/wt/ai' },
          { directory: '/repo/wt/ai/src' },
          { directory: '/repo/wt-other/ai' },
        ])
        : new Response(null, { status: 204 })
    ));
    await disposeInstance('/repo/wt');

    const evicted = fetchMock.mock.calls
      .map(([input, init]) => new Request(input, init))
      .filter((request) => request.method === 'DELETE')
      .map((request) => new URL(request.url).searchParams.get('location[directory]'));
    expect(evicted.sort()).toEqual(['/repo/wt', '/repo/wt/ai', '/repo/wt/ai/src']);
  });

  it('still evicts the worktree root when the location list cannot be read, and reports the failure', async () => {
    gitLibraries.removeWorktree.mockResolvedValue(true);
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, {
      worktreeBootstrapStore,
      buildOpenCodeUrl: (routePath) => `http://opencode.test${routePath}`,
      getOpenCodeAuthHeaders: () => ({}),
    });
    await getRoute('DELETE', '/api/git/worktrees')(
      { query: { directory: '/repo' }, body: { directory: '/repo/wt' } },
      createMockResponse(),
    );

    const disposeInstance = gitLibraries.removeWorktree.mock.calls[0][1].disposeInstance;
    fetchMock.mockImplementation(async (input, init) => (
      new Request(input, init).method === 'GET'
        ? createJsonResponse({ name: 'BadRequest', data: { message: 'List unavailable' } }, 400)
        : new Response(null, { status: 204 })
    ));
    await expect(disposeInstance('/repo/wt')).rejects.toThrow('List unavailable');

    const evicted = fetchMock.mock.calls
      .map(([input, init]) => new Request(input, init))
      .filter((request) => request.method === 'DELETE')
      .map((request) => new URL(request.url).searchParams.get('location[directory]'));
    expect(evicted).toEqual(['/repo/wt']);
  });

  it('rejects disposal errors so the removal wrapper can warn without failing', async () => {
    gitLibraries.removeWorktree.mockResolvedValue(true);
    fetchMock.mockImplementation(async (input, init) => (
      new Request(input, init).method === 'GET'
        ? createJsonResponse([])
        : createJsonResponse({ name: 'BadRequest', data: { message: 'Bad request' } }, 400)
    ));

    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, {
      worktreeBootstrapStore,
      buildOpenCodeUrl: () => 'http://opencode.test/',
      getOpenCodeAuthHeaders: () => ({}),
    });

    await getRoute('DELETE', '/api/git/worktrees')(
      { query: { directory: '/repo' }, body: { directory: '/repo/wt' } },
      createMockResponse(),
    );

    const disposeInstance = gitLibraries.removeWorktree.mock.calls[0][1].disposeInstance;
    await expect(disposeInstance('/repo/wt')).rejects.toThrow('Bad request');
  });

  it('removes a worktree without a disposal hook when the runtime helpers are absent', async () => {
    gitLibraries.removeWorktree.mockResolvedValue(true);
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, { worktreeBootstrapStore });

    const response = createMockResponse();
    await getRoute('DELETE', '/api/git/worktrees')(
      { query: { directory: '/repo' }, body: { directory: '/repo/wt' } },
      response,
    );

    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual({ success: true });
    expect(gitLibraries.removeWorktree).toHaveBeenCalledWith('/repo', {
      directory: '/repo/wt',
      deleteLocalBranch: false,
      disposeInstance: undefined,
      isContributorCheckout: undefined,
      keepUncommittedChanges: true,
      registeredOnly: false,
      teardownCommand: undefined,
    }, { bootstrapStore: worktreeBootstrapStore });
  });

  it('passes an OpenCode instance disposer to worktree bootstrap status reads', async () => {
    gitLibraries.getWorktreeBootstrapStatus.mockResolvedValue({
      status: 'ready',
      phase: 'setup-ready',
      error: null,
      updatedAt: 1,
    });
    const bootstrapStore = { read: vi.fn(), write: vi.fn(), remove: vi.fn() };
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, {
      worktreeBootstrapStore: bootstrapStore,
      buildOpenCodeUrl: () => 'http://opencode.test/',
      getOpenCodeAuthHeaders: () => ({}),
    });

    const response = createMockResponse();
    await getRoute('GET', '/api/git/worktrees/bootstrap-status')(
      { query: { directory: '/repo/wt' } },
      response,
    );

    expect(response.statusCode).toBe(200);
    expect(gitLibraries.getWorktreeBootstrapStatus).toHaveBeenCalledWith('/repo/wt', {
      bootstrapStore,
      disposeInstance: expect.any(Function),
    });
  });
});

describe('git routes status discovery', () => {
  beforeEach(() => {
    gitLibraries.isGitRepository.mockReset();
    gitLibraries.getStatus.mockReset();
  });

  it('returns a soft non-repo payload for non-git folders', async () => {
    gitLibraries.isGitRepository.mockResolvedValue(false);
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();

    await getRoute('GET', '/api/git/status')(
      { query: { directory: '/tmp/not-a-repo' } },
      response,
    );

    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual({
      isGitRepository: false,
      current: '',
      tracking: null,
      ahead: 0,
      behind: 0,
      files: [],
      isClean: true,
    });
    expect(gitLibraries.getStatus).not.toHaveBeenCalled();
  });

  it('does not abort when getStatus throws a non-repo GitError', async () => {
    gitLibraries.isGitRepository.mockResolvedValue(true);
    gitLibraries.getStatus.mockRejectedValue(
      Object.assign(new Error('fatal: not a git repository (or any of the parent directories): .git'), {
        task: { commands: ['status'] },
      }),
    );
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();

    await getRoute('GET', '/api/git/status')(
      { query: { directory: '/opened/project' } },
      response,
    );

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({ isGitRepository: false });
    expect(gitLibraries.getStatus).toHaveBeenCalledWith('/opened/project', { mode: undefined });
  });

  it('uses the opened project path from query arrays without falling back to cwd', async () => {
    gitLibraries.isGitRepository.mockResolvedValue(true);
    gitLibraries.getStatus.mockResolvedValue({ current: 'main', files: [], isClean: true, ahead: 0, behind: 0 });
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();

    await getRoute('GET', '/api/git/status')(
      { query: { directory: ['/opened/git-project', '/ignored'] } },
      response,
    );

    expect(response.statusCode).toBe(200);
    expect(gitLibraries.isGitRepository).toHaveBeenCalledWith('/opened/git-project', { failOnGitError: true });
    expect(gitLibraries.getStatus).toHaveBeenCalledWith('/opened/git-project', { mode: undefined });
    expect(response.body).toMatchObject({ current: 'main' });
  });

  it("answers Git's own message when Git could not tell whether the folder is a repository", async () => {
    const message = "fatal: detected dubious ownership in repository at 'E:/Gitea/app'";
    gitLibraries.isGitRepository.mockRejectedValue(Object.assign(new Error(message), { code: 'GIT_REPOSITORY_UNREADABLE' }));
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);

    const status = createMockResponse();
    await getRoute('GET', '/api/git/status')({ query: { directory: '/opened/project' } }, status);
    expect(status.statusCode).toBe(500);
    expect(status.body).toEqual({ error: message, code: 'GIT_REPOSITORY_UNREADABLE' });

    const check = createMockResponse();
    await getRoute('GET', '/api/git/check')({ query: { directory: '/opened/project' } }, check);
    expect(check.statusCode).toBe(500);
    expect(check.body).toEqual({ error: message, code: 'GIT_REPOSITORY_UNREADABLE' });
    expect(gitLibraries.getStatus).not.toHaveBeenCalled();
  });
});

describe('git network operation routes', () => {
  const snapshot = {
    operationId: 'git_one',
    runtimeIdentity: { id: 'server_one', platform: 'web' },
    transport: { mode: 'system', verification: { status: 'unverified', reason: 'system-credentials' } },
    target: {
      operation: 'clone',
      remote: { displayUrl: 'https://example.com/repository.git', fingerprint: 'remote' },
      destination: { displayName: 'repository', fingerprint: 'destination' },
    },
    completedSteps: [],
    state: 'planned',
  };

  it('registers plan, execute, read, and cancel against one service', async () => {
    const networkOperations = {
      plan: vi.fn(async () => snapshot),
      execute: vi.fn(async () => ({ ...snapshot, state: 'succeeded' })),
      get: vi.fn(() => snapshot),
      cancel: vi.fn(() => ({ ...snapshot, state: 'cancelled', error: { code: 'CANCELLED', message: 'Cancelled' } })),
    };
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, { networkOperations });

    const planned = createMockResponse();
    await getRoute('POST', '/api/git/network-operations')({ body: { operation: 'clone' } }, planned);
    expect(planned.statusCode).toBe(201);
    expect(planned.body).toEqual(snapshot);

    const executed = createMockResponse();
    await getRoute('POST', '/api/git/network-operations/:id/execute')({ params: { id: 'git_one' }, body: {} }, executed);
    expect(executed.body.state).toBe('succeeded');

    const read = createMockResponse();
    await getRoute('GET', '/api/git/network-operations/:id')({ params: { id: 'git_one' } }, read);
    expect(read.body).toEqual(snapshot);

    const cancelled = createMockResponse();
    await getRoute('POST', '/api/git/network-operations/:id/cancel')({ params: { id: 'git_one' }, body: {} }, cancelled);
    expect(cancelled.body).toMatchObject({ state: 'cancelled', error: { code: 'CANCELLED' } });
    expect(networkOperations.execute).toHaveBeenCalledWith('git_one');
    expect(networkOperations.cancel).toHaveBeenCalledWith('git_one');
  });

  it('issues exact contributor destination selections through the network service', async () => {
    const selection = { selectionId: 'git_destination_one', provenanceRevision: 2, sourceSha: 'a'.repeat(40), expiresInMs: 900_000 };
    const networkOperations = { issueContributorDestination: vi.fn(async () => selection) };
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, { networkOperations });
    const response = createMockResponse();
    const body = { directory: '/repo', destinationRef: 'refs/heads/feature' };
    await getRoute('POST', '/api/git/contributor-destinations')({ body }, response);
    expect(response.statusCode).toBe(201);
    expect(response.body).toEqual(selection);
    expect(networkOperations.issueContributorDestination).toHaveBeenCalledWith(body);
  });

  const contributorListingFixture = () => {
    const contributorFingerprint = 'c'.repeat(43);
    const record = {
      repositoryId: 'repo-one', worktreeId: 'worktree-one', revision: 4,
      provenance: {
        kind: 'contributor-fork', endpointFingerprint: contributorFingerprint,
        provider: 'github', instance: 'github.com', accountId: 'account-one', primaryRemote: 'upstream',
      },
    };
    const remotes = ['contributor', 'upstream', 'mine', 'other', 'system'].map((name) => {
      const endpoint = { displayUrl: `https://example.com/${name}/app.git`,
        fingerprint: name === 'contributor' ? contributorFingerprint : name.repeat(8) };
      return { name, fetch: endpoint, push: endpoint };
    });
    const repository = { repositoryId: 'repo-one', configRevision: 'config-current', bare: false, remotes };
    const binding = {
      state: 'needs-attention', repositoryId: 'repo-one', revision: 7, configRevision: 'config-old', auxiliary: [],
      providers: [
        { provider: 'github', instance: 'github.com', accountId: 'account-one', primaryRemote: 'upstream', repository: { owner: 'team', name: 'app' },
          readiness: 'ready', endpoint: remotes[1].fetch },
        { provider: 'github', instance: 'github.com', accountId: 'account-one', primaryRemote: 'mine', repository: { owner: 'alice', name: 'app' },
          readiness: 'ready', endpoint: remotes[2].fetch },
        { provider: 'gitlab', instance: 'https://gitlab.com', accountId: 'removed', primaryRemote: 'other',
          readiness: 'account-unavailable', endpoint: remotes[3].fetch },
      ],
      remotes: remotes.map((remote) => remote.name === 'system' ? { ...remote, mode: 'system', readiness: 'ready' }
        : { ...remote, mode: 'managed', credentialId: `credential-${remote.name}`, readiness: 'ready' }),
    };
    const read = { repository, revision: 7, binding };
    const getSourceControlBinding = vi.fn(async () => read);
    const resolveSourceControlAccount = vi.fn(async () => ({ user: { login: 'alice' } }));
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, {
      contributorProvenance: { read: vi.fn(async () => record) }, getSourceControlBinding, resolveSourceControlAccount,
    });
    const list = async () => {
      const response = createMockResponse();
      await getRoute('GET', '/api/git/contributor-destinations')({ query: { directory: '/repo' } }, response);
      return response;
    };
    return { repository, binding, record, read, resolveSourceControlAccount, list };
  };

  it('lists independently authorized contributor and sibling transports through provider outage without offering System', async () => {
    const fixture = contributorListingFixture();
    const response = await fixture.list();
    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({ kind: 'contributor', configRevision: 'config-current', bindingRevision: 7, provenanceRevision: 4, candidates: [
      { remote: { name: 'contributor' }, classification: 'contributor-fork' },
      { remote: { name: 'upstream' }, classification: 'bound-repository' },
      { remote: { name: 'mine' }, classification: 'own-fork' },
      { remote: { name: 'other' }, classification: 'other' },
    ] });
    expect(fixture.resolveSourceControlAccount).toHaveBeenCalledTimes(1);
    expect(fixture.resolveSourceControlAccount).toHaveBeenCalledWith(fixture.binding.providers[1]);
    expect(JSON.stringify(response.body)).not.toContain('credential-');
  });

  it.each(['account-unavailable', 'confirmation-required', 'config-changed', 'endpoint-drift'])(
    'does not derive ownership from a provider with %s while retaining independent transport', async (readiness) => {
      const fixture = contributorListingFixture();
      fixture.binding.providers = fixture.binding.providers.map((provider) => readiness === 'endpoint-drift'
        ? { ...provider, readiness: 'ready', endpoint: { ...provider.endpoint, fingerprint: 'old-endpoint' } }
        : { ...provider, readiness });
      const response = await fixture.list();
      expect(response.statusCode).toBe(200);
      expect(response.body.candidates.map((candidate) => candidate.classification)).toEqual(['contributor-fork', 'other', 'other', 'other']);
      expect(fixture.resolveSourceControlAccount).not.toHaveBeenCalled();
    });

  it.each([
    { readiness: 'confirmation-required' }, { readiness: 'config-changed' }, { readiness: undefined },
    { credentialId: undefined }, { fetch: { displayUrl: 'https://example.com/stale', fingerprint: 'stale' } },
    { push: { displayUrl: 'https://example.com/stale', fingerprint: 'stale' } },
  ])('omits a remote without exact ready authority while preserving healthy siblings: %j', async (override) => {
    const fixture = contributorListingFixture();
    fixture.binding.remotes[1] = { ...fixture.binding.remotes[1], ...override };
    const response = await fixture.list();
    expect(response.statusCode).toBe(200);
    expect(response.body.candidates.map((candidate) => candidate.remote.name)).toEqual(['contributor', 'mine', 'other']);
  });

  it('accepts only the contributor fork when it has an independent ready managed grant', async () => {
    const fixture = contributorListingFixture();
    fixture.binding.remotes = [fixture.binding.remotes[0]];
    const response = await fixture.list();
    expect(response.statusCode).toBe(200);
    expect(response.body.candidates).toHaveLength(1);
    expect(response.body.candidates[0]).toMatchObject({ remote: { name: 'contributor' }, classification: 'contributor-fork' });
    expect(fixture.resolveSourceControlAccount).not.toHaveBeenCalled();
  });

  it.each(['missing-binding', 'no-grant', 'system-only', 'unready-only', 'repository-mismatch', 'revision-mismatch'])(
    'fails missing actual contributor destination authority for %s', async (condition) => {
      const fixture = contributorListingFixture();
      if (condition === 'missing-binding') fixture.read.binding = null;
      if (condition === 'no-grant') fixture.binding.remotes = [];
      if (condition === 'system-only') fixture.binding.remotes = [fixture.binding.remotes[4]];
      if (condition === 'unready-only') fixture.binding.remotes = fixture.binding.remotes.map((remote) => ({ ...remote, readiness: 'confirmation-required' }));
      if (condition === 'repository-mismatch') fixture.record.repositoryId = 'different-repository';
      if (condition === 'revision-mismatch') fixture.read.revision += 1;
      const response = await fixture.list();
      expect(response.statusCode).toBe(409);
      expect(response.body.code).toBe('DESTINATION_SELECTION_REQUIRED');
      expect(fixture.resolveSourceControlAccount).not.toHaveBeenCalled();
    });

  it('identifies an ordinary worktree without attempting contributor sync', async () => {
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, {
      contributorProvenance: { read: vi.fn(async () => ({ revision: 0, provenance: null })) },
      getSourceControlBinding: vi.fn(async () => ({ binding: null })),
    });
    const response = createMockResponse();
    await getRoute('GET', '/api/git/contributor-destinations')({ query: { directory: '/repo' } }, response);
    expect(response.body).toEqual({ kind: 'ordinary' });
  });

  it('rejects malformed IDs and non-empty execute bodies before service access', async () => {
    const networkOperations = { execute: vi.fn(), cancel: vi.fn() };
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, { networkOperations });

    const invalidId = createMockResponse();
    await getRoute('POST', '/api/git/network-operations/:id/execute')({ params: { id: '../secret' }, body: {} }, invalidId);
    expect(invalidId.statusCode).toBe(400);

    const invalidBody = createMockResponse();
    await getRoute('POST', '/api/git/network-operations/:id/cancel')({ params: { id: 'git_one' }, body: { retry: true } }, invalidBody);
    expect(invalidBody.statusCode).toBe(400);
    expect(networkOperations.execute).not.toHaveBeenCalled();
    expect(networkOperations.cancel).not.toHaveBeenCalled();
  });

  it('maps missing operations without exposing private error text', async () => {
    const error = Object.assign(new Error('missing https://user:secret@example.com/private.git'), {
      code: 'GIT_NETWORK_OPERATION_NOT_FOUND',
    });
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, { networkOperations: { get: () => { throw error; } } });
    const response = createMockResponse();
    await getRoute('GET', '/api/git/network-operations/:id')({ params: { id: 'git_missing' } }, response);
    expect(response.statusCode).toBe(404);
    expect(response.body.code).toBe('NOT_FOUND');
    expect(JSON.stringify(response.body)).not.toContain('secret');
  });

  it('awaits persistence-backed operation reads', async () => {
    const operation = { operationId: 'git_restart', state: 'outcome-unknown' };
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, { networkOperations: { get: vi.fn(async () => operation) } });
    const response = createMockResponse();

    await getRoute('GET', '/api/git/network-operations/:id')({ params: { id: 'git_restart' } }, response);

    expect(response.body).toEqual(operation);
  });

  it('preserves a planning timeout code', async () => {
    const error = Object.assign(new Error('Git network operation timed out'), { code: 'TIMEOUT', status: 408 });
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, { networkOperations: { plan: vi.fn(async () => { throw error; }) } });
    const response = createMockResponse();

    await getRoute('POST', '/api/git/network-operations')({ body: { operation: 'fetch' } }, response);

    expect(response.statusCode).toBe(408);
    expect(response.body).toEqual({ error: 'Git network operation timed out', code: 'TIMEOUT' });
  });

  it('says what was wrong with a refused request', async () => {
    const error = Object.assign(new Error('Pull destination is not the checked out branch'), { code: 'INVALID_GIT_NETWORK_OPERATION', status: 400 });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, { networkOperations: { plan: vi.fn(async () => { throw error; }) } });
    const response = createMockResponse();

    await getRoute('POST', '/api/git/network-operations')({ body: { operation: 'pull' } }, response);

    expect(response.statusCode).toBe(400);
    expect(response.body).toEqual({ error: 'Pull destination is not the checked out branch', code: 'INVALID_REQUEST' });
    logged.mockRestore();
  });

  it('names the fix for a remote URL with a name before @', async () => {
    const error = Object.assign(new Error('Git remote URL has a name before @'), { code: 'INVALID_GIT_REMOTE_USERINFO', status: 400 });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, { networkOperations: { plan: vi.fn(async () => { throw error; }) } });
    const response = createMockResponse();

    await getRoute('POST', '/api/git/network-operations')({ body: { operation: 'sync' } }, response);

    expect(response.statusCode).toBe(400);
    expect(response.body).toEqual({ error: 'Remove the name before @ from remote URL', code: 'REMOTE_URL_USERINFO' });
    logged.mockRestore();
  });

  it('does not expose native planning paths in responses or logs', async () => {
    const canary = '/private/openchamber-store/git-network-operations.json';
    const error = Object.assign(new Error(`ENOENT: no such file or directory, open '${canary}'`), { code: 'ENOENT' });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, {
      networkOperations: { plan: vi.fn(async () => { throw error; }) },
      errorRedactionSecrets: ['/private/openchamber-store'],
    });
    const response = createMockResponse();
    await getRoute('POST', '/api/git/network-operations')({ body: { operation: 'fetch' } }, response);
    expect(response.body).toEqual({ error: 'Git network operation request failed', code: 'UNKNOWN' });
    expect(JSON.stringify(response.body)).not.toContain(canary);
    expect(JSON.stringify(logged.mock.calls)).not.toContain(canary);
    logged.mockRestore();
  });
});

describe('legacy git network route binding gate', () => {
  it.each([
    ['POST', '/api/git/pull'],
    ['POST', '/api/git/push'],
    ['POST', '/api/git/fetch'],
    ['DELETE', '/api/git/remote-branches'],
  ])('rejects legacy %s before Git execution', async (method, routePath) => {
    const getSourceControlBinding = vi.fn(async () => ({ revision: 3, binding: { state: 'bound' } }));
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, { getSourceControlBinding });
    const response = createMockResponse();

    await getRoute(method, routePath)({ query: { directory: '/repo' }, body: {} }, response);

    expect(response.statusCode).toBe(409);
    expect(response.body).toEqual({
      error: 'Git network operations require the planned operation API',
      code: 'GIT_NETWORK_OPERATION_REQUIRED',
    });
  });

  it('rejects contributor push before binding lookup or legacy Git execution', async () => {
    const getSourceControlBinding = vi.fn();
    const contributorProvenance = {
      read: vi.fn(async () => ({ provenance: { kind: 'contributor-fork' }, revision: 2 })),
    };
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, { getSourceControlBinding, contributorProvenance });
    const response = createMockResponse();
    await getRoute('POST', '/api/git/push')({ query: { directory: '/repo' }, body: {} }, response);
    expect(response.statusCode).toBe(409);
    expect(response.body).toEqual({
      error: 'Contributor worktrees require an exact managed destination selection',
      code: 'DESTINATION_SELECTION_REQUIRED',
    });
    expect(getSourceControlBinding).not.toHaveBeenCalled();
  });

  it('rejects remote branch deletion without reading binding state', async () => {
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, {
      getSourceControlBinding: vi.fn(async () => ({ revision: 4, binding: { state: 'needs-attention' } })),
    });
    const response = createMockResponse();

    await getRoute('DELETE', '/api/git/remote-branches')({
      query: { directory: '/repo' }, body: { remote: 'origin', branch: 'feature' },
    }, response);

    expect(response.statusCode).toBe(409);
  });

  it.each([
    ['POST', '/api/git/pull'],
    ['POST', '/api/git/push'],
    ['POST', '/api/git/fetch'],
    ['DELETE', '/api/git/remote-branches'],
  ])('does not restore legacy %s execution for a binding tombstone', async (method, routePath) => {
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app, { getSourceControlBinding: vi.fn(async () => ({ revision: 7, binding: null })) });
    const response = createMockResponse();
    const body = routePath.endsWith('remote-branches')
      ? { remote: 'origin', branch: 'feature' }
      : { remote: 'origin' };

    await getRoute(method, routePath)({ query: { directory: '/repo' }, body }, response);

    expect(response.statusCode).toBe(409);
    expect(response.body).toEqual({
      error: 'Git network operations require the planned operation API',
      code: 'GIT_NETWORK_OPERATION_REQUIRED',
    });
  });
});

describe('batched project reads', () => {
  beforeEach(() => {
    gitLibraries.isGitRepository.mockReset();
    gitLibraries.getStatus.mockReset();
    gitLibraries.getWorktrees.mockReset();
    gitLibraries.resolvePrimaryWorktreeRoot.mockReset();
    gitLibraries.observeWorktreeTopology.mockReset();
  });

  it('answers repository, status, and root for many directories when asked for them', async () => {
    gitLibraries.isGitRepository.mockImplementation(async (directory) => directory !== '/plain');
    gitLibraries.getStatus.mockImplementation(async (directory) => ({
      isGitRepository: true, branch: `b-${directory}`, files: [], ahead: 0, behind: 0,
    }));
    gitLibraries.resolvePrimaryWorktreeRoot.mockImplementation(async (directory) => ({ root: `${directory}/root` }));
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();

    await getRoute('POST', '/api/git/projects')({ body: { directories: ['/repo-a', '/plain', '/repo-b'], fields: ['status', 'root'] } }, response);

    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual({ projects: [
      { directory: '/repo-a', isGitRepository: true, status: { isGitRepository: true, branch: 'b-/repo-a', files: [], ahead: 0, behind: 0 }, root: '/repo-a/root' },
      { directory: '/plain', isGitRepository: false, status: { isGitRepository: false, current: '', tracking: null, ahead: 0, behind: 0, files: [], isClean: true }, root: null },
      { directory: '/repo-b', isGitRepository: true, status: { isGitRepository: true, branch: 'b-/repo-b', files: [], ahead: 0, behind: 0 }, root: '/repo-b/root' },
    ] });
    expect(gitLibraries.getStatus).toHaveBeenCalledWith('/repo-a');
    expect(gitLibraries.getStatus).toHaveBeenCalledWith('/repo-b');
  });

  it('isolates a failing status to its own directory', async () => {
    gitLibraries.isGitRepository.mockResolvedValue(true);
    gitLibraries.getStatus.mockImplementation(async (directory) => {
      if (directory === '/broken') throw new Error('boom');
      return { isGitRepository: true, branch: 'ok', files: [], ahead: 0, behind: 0 };
    });
    gitLibraries.resolvePrimaryWorktreeRoot.mockResolvedValue({ root: null });
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();

    await getRoute('POST', '/api/git/projects')({ body: { directories: ['/ok', '/broken'], fields: ['status', 'root'] } }, response);

    expect(response.body.projects[0]).toEqual({ directory: '/ok', isGitRepository: true, status: { isGitRepository: true, branch: 'ok', files: [], ahead: 0, behind: 0 }, root: null });
    expect(response.body.projects[1]).toEqual({ directory: '/broken', isGitRepository: true, status: null, root: null, errors: ['status'] });
  });

  it("reports Git's message for the one directory Git could not read, beside complete ones", async () => {
    const message = "fatal: detected dubious ownership in repository at '/shared'";
    gitLibraries.isGitRepository.mockImplementation(async (directory) => {
      if (directory === '/shared') throw Object.assign(new Error(message), { code: 'GIT_REPOSITORY_UNREADABLE' });
      return true;
    });
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();

    await getRoute('POST', '/api/git/projects')({ body: { directories: ['/repo', '/shared'] } }, response);

    expect(response.body).toEqual({ projects: [
      { directory: '/repo', isGitRepository: true },
      { directory: '/shared', error: message, code: 'GIT_REPOSITORY_UNREADABLE' },
    ] });
    expect(gitLibraries.isGitRepository).toHaveBeenCalledWith('/shared', { failOnGitError: true });
  });

  it('reads no status or root for a caller that only asks whether directories are repositories', async () => {
    gitLibraries.isGitRepository.mockImplementation(async (directory) => directory !== '/plain');
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();

    await getRoute('POST', '/api/git/projects')({ body: { directories: ['/repo', '/plain'] } }, response);

    expect(response.body).toEqual({ projects: [
      { directory: '/repo', isGitRepository: true },
      { directory: '/plain', isGitRepository: false },
    ] });
    expect(gitLibraries.getStatus).not.toHaveBeenCalled();
    expect(gitLibraries.resolvePrimaryWorktreeRoot).not.toHaveBeenCalled();
  });

  it('reads only the primary root when that is the one field asked for', async () => {
    gitLibraries.isGitRepository.mockResolvedValue(true);
    gitLibraries.resolvePrimaryWorktreeRoot.mockResolvedValue({ root: '/main' });
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();

    await getRoute('POST', '/api/git/projects')({ body: { directories: ['/repo'], fields: ['root'] } }, response);

    expect(response.body).toEqual({ projects: [{ directory: '/repo', isGitRepository: true, root: '/main' }] });
    expect(gitLibraries.getStatus).not.toHaveBeenCalled();
  });

  it('rejects a missing or empty directories array', async () => {
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const handler = getRoute('POST', '/api/git/projects');
    const missing = createMockResponse();
    await handler({ body: {} }, missing);
    expect(missing.statusCode).toBe(400);
    const empty = createMockResponse();
    await handler({ body: { directories: [] } }, empty);
    expect(empty.statusCode).toBe(400);
  });

  it('lists worktrees for many directories on the worktree endpoint', async () => {
    gitLibraries.getWorktrees.mockImplementation(async (directory) => [{ path: `${directory}/w`, label: 'w' }]);
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();

    await getRoute('POST', '/api/git/project-worktrees')({ body: { directories: ['/repo-a', '/repo-b'] } }, response);

    expect(response.body).toEqual({ projects: [
      { directory: '/repo-a', worktrees: [{ path: '/repo-a/w', label: 'w' }] },
      { directory: '/repo-b', worktrees: [{ path: '/repo-b/w', label: 'w' }] },
    ] });
  });

  it('reports a worktree failure per directory without failing the others', async () => {
    gitLibraries.getWorktrees.mockImplementation(async (directory) => {
      if (directory === '/broken') throw new Error('boom');
      return [];
    });
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();

    await getRoute('POST', '/api/git/project-worktrees')({ body: { directories: ['/ok', '/broken'] } }, response);

    expect(response.body.projects[0]).toEqual({ directory: '/ok', worktrees: [] });
    expect(response.body.projects[1]).toEqual({ directory: '/broken', worktrees: null, errors: ['worktrees'] });
  });

  it('observes worktree topology for a non-empty batched listing', async () => {
    gitLibraries.getWorktrees.mockImplementation(async (directory) => [{ path: `${directory}/w`, label: 'w' }]);
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();

    await getRoute('POST', '/api/git/project-worktrees')({ body: { directories: ['/repo-a'] } }, response);

    expect(gitLibraries.observeWorktreeTopology).toHaveBeenCalledWith('/repo-a');
    expect(gitLibraries.observeWorktreeTopology).toHaveBeenCalledTimes(1);
  });

  it('does not observe topology for an empty batched listing', async () => {
    gitLibraries.getWorktrees.mockResolvedValue([]);
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();

    await getRoute('POST', '/api/git/project-worktrees')({ body: { directories: ['/repo-a'] } }, response);

    expect(gitLibraries.observeWorktreeTopology).not.toHaveBeenCalled();
  });
});
describe('branch deletion errors', () => {
  it('reports an invalid branch name as a client error', async () => {
    gitLibraries.deleteBranch.mockRejectedValueOnce(Object.assign(new Error('Invalid branch name'), { statusCode: 400 }));
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await getRoute('DELETE', '/api/git/branches')({ query: { directory: '/repo' }, body: { branch: '-D' } }, response);
      expect(response.statusCode).toBe(400);
      expect(response.body).toEqual({ error: 'Invalid branch name' });
    } finally {
      log.mockRestore();
    }
  });

  it('keeps a branch-name check that could not run as a server error', async () => {
    gitLibraries.deleteBranch.mockRejectedValueOnce(new Error('Git did not answer'));
    const { app, getRoute } = createRouteRegistry();
    registerGitRoutes(app);
    const response = createMockResponse();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await getRoute('DELETE', '/api/git/branches')({ query: { directory: '/repo' }, body: { branch: 'feature' } }, response);
      expect(response.statusCode).toBe(500);
      expect(response.body).toEqual({ error: 'Git did not answer' });
    } finally {
      log.mockRestore();
    }
  });
});
