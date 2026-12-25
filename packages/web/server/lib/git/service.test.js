import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { simpleGit } from 'simple-git';
import { createWorktreeBootstrapStore } from './worktree-bootstrap-storage.js';
import { parseDiffFiles } from '../walkthrough/hunks.js';
import { loadSourceSections, parseSource, sourceKey } from '../walkthrough/sources.js';
import { registerGitRoutes } from './routes.js';
import { isUserAction } from '../environment/refresh-scope.js';
import { normalizeGitOutputPath } from './output-path.js';
import { resolveSshAuthSock } from './ssh-auth-sock.js';
import { configureProjectStartCommandSource } from '../opencode/project-start-command.js';

import {
  buildGitEnv,
  configureGitEnvironment,
  getCurrentIdentity,
  checkoutBranch,
  checkoutCommit,
  cherryPick,
  commit,
  createWorktree,
  getWorktreeBootstrapStatus,
  getWorktreeBootstrapGateStatus,
  waitForActiveWorktreeBootstrap,
  getBranches,
  isExistingBranchAvailableLocally,
  getRepositoryRemoteUrls,
  parseRemoteListing,
  getRepositoryRoot,
  getUnpushedBranchCounts,
  getRangeDiff,
  getCommitFileDiff,
  getRangeFileVersions,
  getBranchBase,
  getCommitDiff,
  getCommitFiles,
  getLog,
  getStatus,
  getTrackingBranch,
  getCheckedOutBranch,
  getPathsWithoutChanges,
  stashPush,
  stashApply,
  stashDrop,
  stashPop,
  listStashes,
  countStashFiles,
  getWorktrees,
  setWorktreeTaskTitle,
  setWorktreePinned,
  isWorktreeDirectoryPinned,
  seedBranchTaskTitle,
  markGeneratedBranchName,
  readRenameableGeneratedBranch,
  renameGeneratedWorktreeBranch,
  isGitRepository,
  isLinkedWorktree,
  isPatchEquivalentOfHead,
  observeWorktreeTopology,
  populateWorktreeWithLockRecovery,
  previewWorktreeCreate,
  removeWorktree,
  teardownWorktree,
  waitForWorktreeRemoval,
  snapshotWorktree,
  archiveWorktree,
  listWorktreeArchives,
  restoreWorktreeArchive,
  deleteWorktreeArchive,
  deleteBranch,
  resolvePrimaryWorktreeRoot,
  resolveWorktreeTopLevel,
  resetToCommit,
  resolveBaseRefForLog,
  revertCommit,
  setLocalIdentity,
  clearLocalIdentity,
  configureRepositoryTransport,
  getGlobalIdentity,
  stageFiles,
  subscribeWorktreeTopologyChanges,
  renameBranch,
  unstageFiles,
  applyHunk,
  getDiff,
  getPathDiff,
  getPathDiffs,
  revertFile,
  getUntrackedDiffs,
  getFileDiff,
  hasLocalIdentity,
  validateWorktreeCreate,
  parseBranchCreationSource,
  getRangeFiles,
  refreshRemoteRef,
  inspectContributorCheckoutActions,
  getConflictDetails,
  getIntegrateConflictDetails,
  continueMerge,
  abortRebase,
  continueRebase,
  merge,
  rebase,
  removeRemote,
} from './service.js';

// ---------------------------------------------------------------------------
// Shared test infrastructure
// ---------------------------------------------------------------------------

const tempDirs = [];

/** Create a temp dir and register it for afterEach cleanup. */
const createTempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-git-service-'));
  tempDirs.push(dir);
  return dir;
};

const runGit = (cwd, args) =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: process.platform === 'win32'
      ? { ...process.env, MSYS: [process.env.MSYS, 'noglob'].filter(Boolean).join(' ') }
      : process.env,
  });

const readBranchConfig = (cwd, branch, key) => {
  try {
    return runGit(cwd, ['config', '--get', `branch.${branch}.${key}`]).trim();
  } catch {
    return '';
  }
};

/**
 * A repository on `next` whose only remote publishes `defaultBranch` and has it
 * recorded as that remote's HEAD — the shape of every repository whose default
 * branch is not one of the conventional names.
 */
const createRepositoryWithRemote = ({ remoteName = 'origin', defaultBranch = 'react' } = {}) => {
  const remote = createTempDir();
  const repository = createTempDir();
  runGit(remote, ['init', '--bare', `--initial-branch=${defaultBranch}`]);
  runGit(repository, ['init', '-b', 'next']);
  runGit(repository, ['config', 'user.email', 'test@example.com']);
  runGit(repository, ['config', 'user.name', 'Test']);
  fs.writeFileSync(path.join(repository, 'README.md'), '# Test\n');
  runGit(repository, ['add', 'README.md']);
  runGit(repository, ['commit', '-m', 'init']);
  runGit(repository, ['remote', 'add', remoteName, remote]);
  runGit(repository, ['push', remoteName, `HEAD:${defaultBranch}`]);
  runGit(repository, ['fetch', remoteName]);
  runGit(repository, ['remote', 'set-head', remoteName, '--auto']);
  return { remote, repository };
};

const canRunGit = () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-git-check-'));
  try {
    execFileSync('git', ['--version'], { cwd, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
};

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

// Tests must not depend on developer-machine git state. A global
// excludesFile (say `node_modules/` in the developer's ~/.gitignore) makes a
// fixture directory vanish from status on that machine and nowhere else, so
// every git invocation in this file — the fixtures' runGit and the service's
// own spawns, which inherit process.env — reads an empty global config
// instead. Fixture repos set their identity locally, so nothing else changes.
// Registered outside tempDirs on purpose: afterEach would delete a registered
// dir after the first test.
const emptyGlobalGitConfig = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-git-service-config-')),
  'git-config',
);
fs.writeFileSync(emptyGlobalGitConfig, '');

let savedGitConfigGlobal;

beforeAll(() => {
  savedGitConfigGlobal = process.env.GIT_CONFIG_GLOBAL;
  process.env.GIT_CONFIG_GLOBAL = emptyGlobalGitConfig;
});

afterAll(() => {
  if (savedGitConfigGlobal === undefined) {
    delete process.env.GIT_CONFIG_GLOBAL;
  } else {
    process.env.GIT_CONFIG_GLOBAL = savedGitConfigGlobal;
  }
  fs.rmSync(path.dirname(emptyGlobalGitConfig), { recursive: true, force: true });
});

/**
 * Create a temp repo using simple-git (for tests that need its assertion API).
 * The dir is registered in tempDirs so afterEach handles cleanup automatically.
 */
async function createTempRepo() {
  const tmpDir = createTempDir();
  const git = simpleGit(tmpDir);
  await git.init();
  await git.addConfig('user.name', 'Test User', false, 'local');
  await git.addConfig('user.email', 'test@example.com', false, 'local');
  await git.raw(['symbolic-ref', 'HEAD', 'refs/heads/main']);
  return { tmpDir, git };
}

// ---------------------------------------------------------------------------
// resolveBaseRefForLog
// ---------------------------------------------------------------------------

describe('getLog on a repository with no commits yet', () => {
  it('answers an empty history instead of failing, then the first commit appears', async () => {
    const { tmpDir, git } = await createTempRepo();
    fs.writeFileSync(path.join(tmpDir, 'a.txt'), 'hello\n');

    const empty = { all: [], latest: null, total: 0 };
    expect(await getLog(tmpDir, { maxCount: 25 })).toEqual(empty);
    expect(await getLog(tmpDir, { maxCount: 25, all: true })).toEqual(empty);

    await git.add('a.txt');
    await git.commit('first');
    const history = await getLog(tmpDir, { maxCount: 25 });
    expect(history.all.map((entry) => entry.message)).toEqual(['first']);
  });

  // The commit view always asks for the current branch as `to`, even before
  // the first commit (issue #9224).
  it('answers an empty history when the target is the unborn branch itself', async () => {
    const { tmpDir } = await createTempRepo();
    const empty = { all: [], latest: null, total: 0 };
    expect(await getLog(tmpDir, { to: 'refs/heads/main' })).toEqual(empty);
    expect(await getLog(tmpDir, { to: 'main' })).toEqual(empty);
    await expect(getLog(tmpDir, { to: 'refs/heads/missing' })).rejects.toMatchObject({
      code: 'revision_not_found',
    });
  });

  it('reads a tag that shares the unborn branch name', async () => {
    const { tmpDir, git } = await createTempRepo();
    await git.commit('tagged', { '--allow-empty': null });
    await git.raw(['tag', 'next']);
    await git.raw(['symbolic-ref', 'HEAD', 'refs/heads/next']);

    const tagged = await getLog(tmpDir, { to: 'next' });
    expect(tagged.all.map((entry) => entry.message)).toEqual(['tagged']);
    const empty = { all: [], latest: null, total: 0 };
    for (const to of ['refs/heads/next', 'HEAD', undefined]) {
      expect(await getLog(tmpDir, { to })).toEqual(empty);
    }
    await expect(getLog(tmpDir, { to: 'missing' })).rejects.toMatchObject({ code: 'revision_not_found' });
  });
});

describe('getLog with a base', () => {
  it('accepts branches, commits, tags and relative revisions as targets', async () => {
    const { tmpDir, git } = await createTempRepo();
    await git.commit('first', { '--allow-empty': null });
    const first = (await git.revparse(['HEAD'])).trim();
    await git.raw(['tag', 'first']);
    await git.commit('second', { '--allow-empty': null });
    for (const to of ['main', first, 'first', 'HEAD~1']) {
      const result = await getLog(tmpDir, { to });
      expect(result.all.length).toBeGreaterThan(0);
    }
  });
  it('reports a deleted target revision without logging a server failure', async () => {
    const { tmpDir, git } = await createTempRepo();
    await git.commit('one', { '--allow-empty': null });
    await git.raw(['branch', 'feature']);
    await git.raw(['branch', '-D', 'feature']);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const from of ['main', undefined]) {
        await expect(getLog(tmpDir, { from, to: 'feature' })).rejects.toMatchObject({ code: 'revision_not_found' });
      }
      expect(log).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });
  it('lists only the commits the target adds, never what the base gained since', async () => {
    const { tmpDir, git } = await createTempRepo();
    await git.commit('one', { '--allow-empty': null });
    await git.raw(['branch', 'feature']);
    await git.commit('main moved on', { '--allow-empty': null });
    await git.checkout('feature');
    await git.commit('feature work', { '--allow-empty': null });

    const branchOnly = await getLog(tmpDir, { from: 'main', to: 'HEAD', maxCount: 25 });
    expect(branchOnly.all.map((entry) => entry.message)).toEqual(['feature work']);
    // A checkout behind the base adds nothing.
    const behind = await getLog(tmpDir, { from: 'feature', to: 'main~1', maxCount: 25 });
    expect(behind.all).toEqual([]);
  });
});

describe('resolveBaseRefForLog', () => {
  it('returns the local ref unchanged when it exists, even if origin also exists', async () => {
    const checkRef = async (ref) => ref === 'main' || ref === 'refs/remotes/origin/main';
    expect(await resolveBaseRefForLog('main', checkRef)).toBe('main');
  });

  it('falls back to origin/<from> when local ref cannot be resolved but origin can', async () => {
    const checkRef = async (ref) => ref === 'refs/remotes/origin/main';
    expect(await resolveBaseRefForLog('main', checkRef)).toBe('origin/main');
  });

  it('returns the original ref when neither local nor origin ref can be resolved', async () => {
    const checkRef = async () => false;
    expect(await resolveBaseRefForLog('nonexistent-branch', checkRef)).toBe('nonexistent-branch');
  });

  it('returns undefined when from is undefined', async () => {
    const checkRef = async () => true;
    expect(await resolveBaseRefForLog(undefined, checkRef)).toBeUndefined();
  });

  it('returns undefined when from is an empty string', async () => {
    const checkRef = async () => true;
    expect(await resolveBaseRefForLog('', checkRef)).toBeUndefined();
  });

  it('returns undefined when from is a whitespace-only string', async () => {
    const checkRef = async () => true;
    expect(await resolveBaseRefForLog('   ', checkRef)).toBeUndefined();
  });

  it('keeps boxed and tagged strings outside the primitive-string boundary', async () => {
    const checkRef = vi.fn(async () => true);
    const tagged = { [Symbol.toStringTag]: 'String', trim: () => 'main' };
    expect(await resolveBaseRefForLog(Object('main'), checkRef)).toBeUndefined();
    expect(await resolveBaseRefForLog(tagged, checkRef)).toBeUndefined();
    expect(checkRef).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// git index path validation
// ---------------------------------------------------------------------------

describe('git index path validation', () => {
  it('rejects stage paths outside the repository before invoking git', async () => {
    await expect(stageFiles('/repo', ['../secret.txt'])).rejects.toThrow(
      'Path is outside repository: ../secret.txt'
    );
  });

  it('rejects unstage paths outside the repository before invoking git', async () => {
    await expect(unstageFiles('/repo', ['../secret.txt'])).rejects.toThrow(
      'Path is outside repository: ../secret.txt'
    );
  });
});

describe.runIf(canRunGit())('file actions on a name that reads as a pattern', () => {
  // As a Git pattern, `page[1].ts` also matches `page1.ts`.
  const BRACKET = 'page[1].ts';
  const PLAIN = 'page1.ts';
  const write = (repo, name, content) => fs.writeFileSync(path.join(repo, name), content);
  const read = (repo, name) => (fs.existsSync(path.join(repo, name)) ? fs.readFileSync(path.join(repo, name), 'utf8') : null);
  const nameList = (output) => output.split('\0').filter(Boolean).sort();
  const staged = (repo) => nameList(runGit(repo, ['diff', '--cached', '--name-only', '-z']));
  const committed = (repo) => nameList(runGit(repo, ['show', '--name-only', '-z', '--format=', 'HEAD']));
  const repoWith = async (committedFiles) => {
    const { tmpDir } = await createTempRepo();
    write(tmpDir, 'README.md', '# pages\n');
    for (const [name, content] of Object.entries(committedFiles)) write(tmpDir, name, content);
    runGit(tmpDir, ['add', '.']);
    runGit(tmpDir, ['commit', '-m', 'Initial commit']);
    return tmpDir;
  };

  it.each([
    ['both files are committed and the page1.ts edit is staged', { [BRACKET]: 'committed bracket\n', [PLAIN]: 'committed plain\n' }, 'committed bracket\n', [PLAIN]],
    ['page[1].ts is new beside a committed page1.ts', { [PLAIN]: 'committed plain\n' }, null, []],
    ['both files are new', {}, null, []],
  ])('reverts only the named file when %s', async (_case, committedFiles, revertedBracket, stagedBefore) => {
    const repo = await repoWith(committedFiles);
    write(repo, BRACKET, 'edited bracket\n');
    write(repo, PLAIN, 'edited plain\n');
    if (stagedBefore.length > 0) runGit(repo, ['add', '--', ...stagedBefore]);
    await revertFile(repo, BRACKET);
    expect(read(repo, BRACKET)).toBe(revertedBracket);
    expect(read(repo, PLAIN)).toBe('edited plain\n');
    expect(staged(repo)).toEqual(stagedBefore);
  });

  it('stages and unstages only the named file', async () => {
    const repo = await repoWith({});
    write(repo, BRACKET, 'new bracket\n');
    write(repo, PLAIN, 'new plain\n');
    await stageFiles(repo, [BRACKET]);
    expect(staged(repo)).toEqual([BRACKET]);

    await stageFiles(repo, [PLAIN]);
    await unstageFiles(repo, [BRACKET]);
    expect(staged(repo)).toEqual([PLAIN]);
  });

  it.each([
    [BRACKET, PLAIN, 'new bracket\n', 'new bracket\n'],
    ['logo[1].png', 'logo1.png', 'new image', 'data:image/png;base64,bmV3IGltYWdl'],
  ])('shows %s as a new file beside a committed %s', async (name, plain, content, modified) => {
    const repo = await repoWith({ [plain]: 'committed plain\n' });
    write(repo, name, content);
    expect((await getPathDiff(repo, { path: name })).diff).toContain(`diff --git a/${name} b/${name}\nnew file mode`);
    expect(await getFileDiff(repo, { path: name })).toMatchObject({ original: '', modified, isBinary: false });
  });

  it('shows a text edit of the named file beside a binary edit of page1.ts', async () => {
    const repo = await repoWith({ [BRACKET]: 'committed bracket\n', [PLAIN]: 'binary\0one' });
    write(repo, BRACKET, 'edited bracket\n');
    write(repo, PLAIN, 'binary\0two');
    expect(await getFileDiff(repo, { path: BRACKET })).toMatchObject({ original: 'committed bracket\n', modified: 'edited bracket\n', isBinary: false });
  });

  it.each([
    ['logo[1].png', { 'logo1.png': 'plain image' }],
    ['logo.png', {}],
    ['logo\uFFFD.png', {}],
  ])('shows the staged deletion of %s as its committed image only', async (name, others) => {
    const repo = await repoWith({ [name]: 'committed image', ...others });
    runGit(repo, ['rm', '--quiet', '--', `:(literal)${name}`]);
    expect(await getFileDiff(repo, { path: name, staged: true })).toMatchObject({ original: 'data:image/png;base64,Y29tbWl0dGVkIGltYWdl', modified: '', isBinary: false });
  });

  it('shows the staged deletion of a file whose name a staged folder now holds', async () => {
    const repo = await repoWith({ 'logo.png': 'committed image' });
    runGit(repo, ['rm', '--quiet', '--', 'logo.png']);
    fs.mkdirSync(path.join(repo, 'logo.png'));
    write(repo, 'logo.png/icon.png', 'icon');
    runGit(repo, ['add', '--', 'logo.png/icon.png']);
    expect(await getFileDiff(repo, { path: 'logo.png', staged: true })).toMatchObject({ original: 'data:image/png;base64,Y29tbWl0dGVkIGltYWdl', modified: '' });
  });

  it('fails a staged read when Git cannot read the index entry', async () => {
    const repo = await repoWith({});
    runGit(repo, ['update-index', '--add', '--cacheinfo', `100644,${'1'.repeat(40)},logo.png`]);
    await expect(getFileDiff(repo, { path: 'logo.png', staged: true })).rejects.toThrow(/bad object/);
  });

  it('fails the staged deletion of a file whose committed content Git cannot read', async () => {
    const repo = await repoWith({ 'logo.png': 'committed image' });
    const blob = runGit(repo, ['rev-parse', 'HEAD:logo.png']).trim();
    runGit(repo, ['rm', '--quiet', '--', 'logo.png']);
    fs.rmSync(path.join(repo, '.git', 'objects', blob.slice(0, 2), blob.slice(2)));
    await expect(getFileDiff(repo, { path: 'logo.png', staged: true })).rejects.toThrow(/bad object HEAD:logo\.png/);
  });

  it('fails a staged image diff when the committed image exceeds the read limit', async () => {
    const repo = await repoWith({});
    const logo = path.join(repo, 'logo.png');
    write(repo, 'logo.png', 'committed image');
    fs.truncateSync(logo, 50 * 1024 * 1024 + 1);
    runGit(repo, ['add', '--', 'logo.png']);
    runGit(repo, ['commit', '-m', 'Add large image']);
    write(repo, 'logo.png', 'smaller image');
    runGit(repo, ['add', '--', 'logo.png']);
    await expect(getFileDiff(repo, { path: 'logo.png', staged: true })).rejects.toThrow(/maxBuffer/);
  });

  describe.runIf(path.sep === '/')('a name that is not UTF-8, asked for by its U+FFFD spelling', () => {
    const latin1 = (name) => Buffer.from(name, 'latin1');
    it.each([
      ['alone', [latin1('logo\xff.png')], 'logo\uFFFD.png', /Path not found/],
      ['beside a UTF-8 name that reads the same', [latin1('logo\xff.png'), Buffer.from('logo\uFFFD.png')], 'logo\uFFFD.png', /could not be read/],
      ['in a folder beside a UTF-8 folder that reads the same', [latin1('dir\xff/logo.png'), Buffer.from('dir\uFFFD/logo.png')], 'dir\uFFFD/logo.png', /could not be read/],
    ])('refuses its staged deletion when it is %s', async (_case, names, request, error) => {
      const repo = await repoWith({});
      const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: repo, input: 'committed image', encoding: 'utf8' }).trim();
      const records = (prefix) => Buffer.concat(names.flatMap((name) => [Buffer.from(prefix), name, Buffer.from('\0')]));
      execFileSync('git', ['update-index', '-z', '--index-info'], { cwd: repo, input: records(`100644 ${blob}\t`) });
      runGit(repo, ['commit', '--quiet', '-m', 'Add the logos']);
      execFileSync('git', ['update-index', '-z', '--force-remove', '--stdin'], { cwd: repo, input: records('') });
      await expect(getFileDiff(repo, { path: request, staged: true })).rejects.toThrow(error);
    });
  });

  it.each([
    ['after the first commit', () => repoWith({})],
    ['before the first commit', async () => (await createTempRepo()).tmpDir],
  ])('reads the stale staged row of a new file that was unstaged %s as empty', async (_case, createRepo) => {
    const repo = await createRepo();
    write(repo, 'logo.png', 'new image');
    runGit(repo, ['add', '--', 'logo.png']);
    expect(await getFileDiff(repo, { path: 'logo.png', staged: true })).toMatchObject({ original: '', modified: 'data:image/png;base64,bmV3IGltYWdl' });
    runGit(repo, ['update-index', '--force-remove', '--', 'logo.png']);
    expect(await getFileDiff(repo, { path: 'logo.png', staged: true })).toMatchObject({ original: '', modified: '' });
  });

  it.each([
    ['its tree is missing', (repo) => {
      const tree = runGit(repo, ['rev-parse', 'HEAD^{tree}']).trim();
      fs.rmSync(path.join(repo, '.git', 'objects', tree.slice(0, 2), tree.slice(2)));
    }, /not a tree object/],
    ['its branch ref is broken', (repo) => write(repo, '.git/refs/heads/main', '5c24'), /No such ref/],
  ])('fails the stale staged row of a new file when HEAD is unreadable because %s', async (_case, breakHead, error) => {
    const repo = await repoWith({});
    breakHead(repo);
    write(repo, 'logo.png', 'new image');
    await expect(getFileDiff(repo, { path: 'logo.png', staged: true })).rejects.toThrow(error);
  });

  it.each([[{}], [{ to: 'HEAD' }]])('lists only the commits that changed the named file with options %j', async (options) => {
    const repo = await repoWith({ [BRACKET]: 'committed bracket\n', [PLAIN]: 'committed plain\n' });
    write(repo, PLAIN, 'edited plain\n');
    runGit(repo, ['commit', '-am', 'Edit the plain page']);
    const history = await getLog(repo, { ...options, file: BRACKET });
    expect(history.all.map(({ message, filesChanged }) => ({ message, filesChanged }))).toEqual([{ message: 'Initial commit', filesChanged: 1 }]);
  });

  it.each([[{}], [{ to: 'HEAD' }]])('follows the named file and its changes into the commits before it was renamed with options %j', async (options) => {
    const repo = await repoWith({ 'page.ts': 'first\nsecond\n' });
    runGit(repo, ['mv', 'page.ts', BRACKET]);
    runGit(repo, ['commit', '-m', 'Rename the page']);
    const history = await getLog(repo, { ...options, file: BRACKET });
    expect(history.all.map(({ message, filesChanged, insertions }) => ({ message, filesChanged, insertions }))).toEqual([
      { message: 'Rename the page', filesChanged: 1, insertions: 0 },
      { message: 'Initial commit', filesChanged: 1, insertions: 2 },
    ]);
  });

  it('commits only the selected file and keeps the other one staged', async () => {
    const repo = await repoWith({});
    write(repo, BRACKET, 'new bracket\n');
    write(repo, PLAIN, 'new plain\n');
    runGit(repo, ['add', '.']);
    await commit(repo, 'Add the bracket page', { files: [BRACKET] });
    expect(committed(repo)).toEqual([BRACKET]);
    expect(staged(repo)).toEqual([PLAIN]);

    write(repo, BRACKET, 'edited bracket\n');
    runGit(repo, ['add', '.']);
    await commit(repo, 'Add the plain page', { files: [PLAIN], stageFiles: [] });
    expect(committed(repo)).toEqual([PLAIN]);
    expect(staged(repo)).toEqual([BRACKET]);
  });

  it('fails without committing other staged files when a selected file became ignored', async () => {
    const repo = await repoWith({});
    const head = runGit(repo, ['rev-parse', 'HEAD']).trim();
    write(repo, 'notes.tmp', 'notes\n');
    write(repo, PLAIN, 'new plain\n');
    runGit(repo, ['add', '--', PLAIN]);
    write(repo, '.gitignore', '*.tmp\n');
    await expect(commit(repo, 'Add the notes', { files: ['notes.tmp'] })).rejects.toThrow();
    expect(runGit(repo, ['rev-parse', 'HEAD']).trim()).toBe(head);
    expect(staged(repo)).toEqual([PLAIN]);
  });

  it('fails without committing other staged files when a selected new file no longer matches', async () => {
    const repo = await repoWith({});
    const head = runGit(repo, ['rev-parse', 'HEAD']).trim();
    write(repo, BRACKET, 'new bracket\n');
    write(repo, PLAIN, 'new plain\n');
    runGit(repo, ['add', '--', BRACKET, PLAIN]);
    // Staging the selected file's deletion leaves Git nothing to match it against.
    fs.rmSync(path.join(repo, BRACKET));
    await expect(commit(repo, 'Add the bracket page', { files: [BRACKET] })).rejects.toThrow(/pathspec/);
    expect(runGit(repo, ['rev-parse', 'HEAD']).trim()).toBe(head);
    expect(staged(repo)).toEqual([PLAIN]);
  });

  const indexContent = (repo, name) => runGit(repo, ['show', `:${name}`]);
  const stageOthers = (repo) => {
    write(repo, BRACKET, 'new bracket\n');
    runGit(repo, ['add', '--', BRACKET]);
    write(repo, PLAIN, 'staged plain\n');
    runGit(repo, ['add', '--', PLAIN]);
    write(repo, PLAIN, 'unstaged plain\n');
    runGit(repo, ['rm', '--cached', '--quiet', '--', 'README.md']);
    runGit(repo, ['mv', 'old.ts', 'new.ts']);
  };
  const expectOthersKept = (repo) => {
    expect(indexContent(repo, PLAIN)).toBe('staged plain\n');
    expect(read(repo, PLAIN)).toBe('unstaged plain\n');
    expect(runGit(repo, ['ls-files', '--', 'README.md'])).toBe('');
    expect(runGit(repo, ['diff', '--cached', '--name-status', '-M', '--', 'old.ts', 'new.ts']).trim()).toMatch(/^R100\told\.ts\tnew\.ts$/);
  };

  it('keeps the exact staged content of other files after committing from the index', async () => {
    const repo = await repoWith({ [PLAIN]: 'committed plain\n', 'old.ts': 'renamed\n' });
    stageOthers(repo);
    await commit(repo, 'Add the bracket page', { files: [BRACKET], stageFiles: [] });
    expect(committed(repo)).toEqual([BRACKET]);
    expectOthersKept(repo);
  });

  it('keeps the exact staged content of other files when committing from the index fails', async () => {
    const repo = await repoWith({ [PLAIN]: 'committed plain\n', 'old.ts': 'renamed\n' });
    const head = runGit(repo, ['rev-parse', 'HEAD']).trim();
    const hook = path.join(repo, '.git', 'hooks', 'pre-commit');
    fs.mkdirSync(path.dirname(hook), { recursive: true });
    fs.writeFileSync(hook, '#!/bin/sh\necho blocked >&2\nexit 1\n', { mode: 0o755 });
    stageOthers(repo);
    await expect(commit(repo, 'Add the bracket page', { files: [BRACKET], stageFiles: [] })).rejects.toThrow();
    expect(runGit(repo, ['rev-parse', 'HEAD']).trim()).toBe(head);
    expectOthersKept(repo);
    expect(indexContent(repo, BRACKET)).toBe('new bracket\n');
  });

  it('keeps a staged rename staged when its recreated source is the committed file', async () => {
    const repo = await repoWith({ 'old.ts': 'renamed\n' });
    runGit(repo, ['mv', 'old.ts', 'new.ts']);
    write(repo, 'old.ts', 'recreated\n');
    await commit(repo, 'Recreate old.ts', { files: ['old.ts'], stageFiles: ['old.ts'] });
    expect(committed(repo)).toEqual(['old.ts']);
    expect(indexContent(repo, 'old.ts')).toBe('recreated\n');
    expect(staged(repo)).toEqual(['new.ts']);
  });

  it.runIf(path.sep === '/')('sets back other staged files when their records outgrow the argument limit', async () => {
    const repo = await repoWith({});
    const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: repo, input: 'staged\n', encoding: 'utf8' }).trim();
    // Path-only commands for these entries fit in the limit; mode, object ID and path per entry do not.
    const count = Math.ceil(Number(execFileSync('getconf', ['ARG_MAX'], { encoding: 'utf8' })) * 0.6 / 42);
    const names = Array.from({ length: count }, (_, index) => `staged/${String(index).padStart(22, '0')}`);
    execFileSync('git', ['update-index', '-z', '--index-info'], { cwd: repo, input: names.map((name) => `100644 ${blob}\t${name}\0`).join('') });
    write(repo, BRACKET, 'new bracket\n');
    await commit(repo, 'Add the bracket page', { files: [BRACKET], stageFiles: [BRACKET] });
    expect(committed(repo)).toEqual([BRACKET]);
    expect(staged(repo)).toHaveLength(count);
  });

  it.runIf(path.sep === '/')('lists names that start or end with a space as their own rows, on the side Git gives them', async () => {
    const repo = await repoWith({ note: 'committed\n', 'note ': 'committed\n', ' lead': 'committed\n', 'old ': 'renamed\n' });
    for (const name of ['note', 'note ', ' lead']) write(repo, name, 'edited\n');
    runGit(repo, ['mv', 'old ', 'new ']);
    expect((await getStatus(repo)).files).toEqual([
      { path: ' lead', index: ' ', working_dir: 'M' },
      { path: 'new ', index: 'R', working_dir: ' ', previousPath: 'old ' },
      { path: 'note', index: ' ', working_dir: 'M' },
      { path: 'note ', index: ' ', working_dir: 'M' },
    ]);
  });

  it.runIf(path.sep === '/')('commits only the selected file and keeps another staged file whose name ends with a space staged', async () => {
    const repo = await repoWith({});
    write(repo, PLAIN, 'new plain\n');
    write(repo, 'notes ', 'notes\n');
    runGit(repo, ['add', '--', PLAIN, 'notes ']);
    await commit(repo, 'Add the plain page', { files: [PLAIN], stageFiles: [] });
    expect([committed(repo), staged(repo)]).toEqual([[PLAIN], ['notes ']]);
  });

  const conflictingOnSpacedName = async () => {
    const repo = await repoWith({ 'note ': 'base\n' });
    runGit(repo, ['switch', '--quiet', '-c', 'other']);
    write(repo, 'note ', 'other\n');
    runGit(repo, ['commit', '--quiet', '-am', 'Edit on other']);
    runGit(repo, ['switch', '--quiet', 'main']);
    write(repo, 'note ', 'main\n');
    runGit(repo, ['commit', '--quiet', '-am', 'Edit on main']);
    return repo;
  };

  it.runIf(path.sep === '/')('reports a merge conflict on a name that ends with a space by that name', async () => {
    const repo = await conflictingOnSpacedName();
    expect(await merge(repo, { branch: 'other' })).toEqual({ success: false, conflict: true, conflictFiles: ['note '] });
    expect((await getConflictDetails(repo)).unmergedFiles).toEqual(['note ']);
  });

  it.runIf(path.sep === '/')('reports an integrate cherry-pick conflict on a name that ends with a space by that name', async () => {
    const repo = await conflictingOnSpacedName();
    expect(() => runGit(repo, ['cherry-pick', 'other'])).toThrow();
    expect((await getIntegrateConflictDetails(repo)).unmergedFiles).toEqual(['note ']);
  });

  it.runIf(path.sep === '/')('fails without committing another staged file whose name is not UTF-8', async () => {
    const repo = await repoWith({});
    const head = runGit(repo, ['rev-parse', 'HEAD']).trim();
    const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: repo, input: 'staged\n', encoding: 'utf8' }).trim();
    const others = Array.from({ length: 70 }, (_, index) => Buffer.from(`100644 ${blob}\tother-${index}\0`));
    execFileSync('git', ['update-index', '-z', '--index-info'], {
      cwd: repo, input: Buffer.concat([...others, Buffer.from(`100644 ${blob}\tbad-`), Buffer.from([0xff]), Buffer.from('\0')]),
    });
    write(repo, PLAIN, 'new plain\n');
    await expect(commit(repo, 'Add the plain page', { files: [PLAIN], stageFiles: [PLAIN] })).rejects.toThrow(/could not be read/);
    expect(runGit(repo, ['rev-parse', 'HEAD']).trim()).toBe(head);
    expect(staged(repo)).toHaveLength(71);
  });

  it.runIf(path.sep === '/')('commits only the selected file and keeps a staged rename with a newline in its name staged', async () => {
    const repo = await repoWith({ old: 'renamed\n' });
    runGit(repo, ['mv', 'old', 'new\nname']);
    // More other staged paths than the server narrows by pathspec.
    for (let index = 0; index < 70; index += 1) write(repo, `other-${index}`, 'other\n');
    runGit(repo, ['add', '--', '.']);
    write(repo, PLAIN, 'new plain\n');
    await commit(repo, 'Add the plain page', { files: [PLAIN], stageFiles: [PLAIN] });
    expect(committed(repo)).toEqual([PLAIN]);
    expect(runGit(repo, ['ls-files', '-z', '--', 'old', 'new\nname'])).toBe('new\nname\0');
  });

  it.runIf(path.sep === '/')('unstages the deletion of a file whose name starts with a colon', async () => {
    const repo = await repoWith({ ':name': 'committed\n' });
    runGit(repo, ['rm', '--quiet', '--', ':(literal):name']);
    await unstageFiles(repo, [':name']);
    expect(staged(repo)).toEqual([]);
    expect(runGit(repo, ['ls-files', '--', ':(literal):name'])).toBe(':name\n');
  });

  describe('when OpenChamber inherits a Git pathspec mode', () => {
    const PATHSPEC_MODES = ['GIT_LITERAL_PATHSPECS', 'GIT_GLOB_PATHSPECS', 'GIT_NOGLOB_PATHSPECS', 'GIT_ICASE_PATHSPECS'];
    afterEach(() => vi.unstubAllEnvs());

    it('stages a new file and reverts a tracked edit in literal mode', async () => {
      vi.stubEnv('GIT_LITERAL_PATHSPECS', '1');
      const repo = await repoWith({ note: 'committed\n' });
      write(repo, BRACKET, 'new bracket\n');
      await stageFiles(repo, [BRACKET]);
      expect(staged(repo)).toEqual([BRACKET]);

      write(repo, 'note', 'edited\n');
      await revertFile(repo, 'note');
      expect(read(repo, 'note')).toBe('committed\n');
    });

    it.each(['GIT_GLOB_PATHSPECS', 'GIT_ICASE_PATHSPECS'])('still finds the edit of a named file with %s set', async (name) => {
      const repo = await repoWith({ note: 'committed\n' });
      write(repo, 'note', 'edited\n');
      vi.stubEnv(name, '1');
      expect(await getPathsWithoutChanges(repo, ['note'])).toEqual([]);
    });

    it('keeps every letter case of these variables out of the Git environment', async () => {
      const repo = await repoWith({});
      for (const name of PATHSPEC_MODES) {
        vi.stubEnv(name, '1');
        vi.stubEnv(name.toLowerCase(), '1');
      }
      const env = await buildGitEnv(repo);
      expect(Object.keys(env).filter((name) => PATHSPEC_MODES.includes(name.toUpperCase()))).toEqual([]);
    });
  });

  it.runIf(path.sep === '/')('keeps a backslash in a POSIX file name instead of reading it as a separator', async () => {
    const repo = await repoWith({});
    fs.mkdirSync(path.join(repo, 'dir'));
    write(repo, 'dir/file.ts', 'slash\n');
    write(repo, 'dir\\file.ts', 'backslash\n');
    await stageFiles(repo, ['dir\\file.ts']);
    expect(staged(repo)).toEqual(['dir\\file.ts']);
  });

  it.runIf(path.sep === '/')('stages, unstages and commits only the named file beside one that lacks its trailing space', async () => {
    const repo = await repoWith({});
    write(repo, 'note', 'plain\n');
    write(repo, 'note ', 'spaced\n');
    await stageFiles(repo, ['note ']);
    expect(staged(repo)).toEqual(['note ']);

    await stageFiles(repo, ['note']);
    await unstageFiles(repo, ['note ']);
    expect(staged(repo)).toEqual(['note']);

    await stageFiles(repo, ['note ']);
    await commit(repo, 'Add the spaced note', { files: ['note '] });
    expect([committed(repo), staged(repo)]).toEqual([['note '], ['note']]);
  });
});

// The mobile Changes row sends scope `unstaged` and leaves the conflict check
// to the live index: the status the phone shows can predate a staged resolution.
describe.runIf(canRunGit())('reverting a Changes row with scope unstaged', () => {
  const write = (repo, name, content) => fs.writeFileSync(path.join(repo, name), content);
  const read = (repo, name) => fs.readFileSync(path.join(repo, name), 'utf8');
  const conflictedRepo = async () => {
    const { tmpDir } = await createTempRepo();
    write(tmpDir, 'notes.txt', 'base\n');
    runGit(tmpDir, ['add', '.']);
    runGit(tmpDir, ['commit', '-m', 'base']);
    runGit(tmpDir, ['checkout', '-q', '-b', 'other']);
    write(tmpDir, 'notes.txt', 'theirs\n');
    runGit(tmpDir, ['commit', '-qam', 'theirs']);
    runGit(tmpDir, ['checkout', '-q', 'main']);
    write(tmpDir, 'notes.txt', 'ours\n');
    runGit(tmpDir, ['commit', '-qam', 'ours']);
    expect(() => runGit(tmpDir, ['merge', '-q', 'other'])).toThrow();
    return tmpDir;
  };

  it('keeps a resolution staged after the status showed the conflict', async () => {
    const repo = await conflictedRepo();
    const shown = (await getStatus(repo)).files.find((file) => file.path === 'notes.txt');
    expect(shown).toMatchObject({ index: 'U', working_dir: 'U' });

    write(repo, 'notes.txt', 'resolved\n');
    runGit(repo, ['add', 'notes.txt']);
    write(repo, 'notes.txt', 'resolved, then edited\n');

    await revertFile(repo, 'notes.txt', { scope: 'unstaged' });
    expect(runGit(repo, ['show', ':notes.txt'])).toBe('resolved\n');
    expect(runGit(repo, ['diff', '--cached', '--name-only'])).toBe('notes.txt\n');
    expect(read(repo, 'notes.txt')).toBe('resolved\n');
  });

  it('reverts a file that is still unmerged back to HEAD', async () => {
    const repo = await conflictedRepo();
    await revertFile(repo, 'notes.txt', { scope: 'unstaged' });
    expect(runGit(repo, ['ls-files', '--unmerged'])).toBe('');
    expect(read(repo, 'notes.txt')).toBe('ours\n');
  });

  it('keeps the staged part of a partly staged file and drops the unstaged part', async () => {
    const { tmpDir: repo } = await createTempRepo();
    write(repo, 'notes.txt', 'committed\n');
    runGit(repo, ['add', '.']);
    runGit(repo, ['commit', '-qm', 'base']);
    write(repo, 'notes.txt', 'staged\n');
    runGit(repo, ['add', 'notes.txt']);
    write(repo, 'notes.txt', 'staged, then edited\n');

    await revertFile(repo, 'notes.txt', { scope: 'unstaged' });
    expect(runGit(repo, ['show', ':notes.txt'])).toBe('staged\n');
    expect(read(repo, 'notes.txt')).toBe('staged\n');
  });

  it('writes nothing when the index cannot be read', async () => {
    const { tmpDir: repo } = await createTempRepo();
    write(repo, 'notes.txt', 'committed\n');
    runGit(repo, ['add', '.']);
    runGit(repo, ['commit', '-qm', 'base']);
    write(repo, 'notes.txt', 'edited\n');
    fs.writeFileSync(path.join(repo, '.git', 'index'), 'not an index');

    await expect(revertFile(repo, 'notes.txt', { scope: 'unstaged' })).rejects.toThrow(/Could not read the Git index/);
    expect(read(repo, 'notes.txt')).toBe('edited\n');
  });
});

describe.runIf(canRunGit())('configureRepositoryTransport', () => {
  const helper = "!'/data/bin/git-credential-openchamber'";
  const helpers = (repo) => {
    try { return execFileSync('git', ['config', '--local', '--get-all', 'credential.helper'], { cwd: repo, encoding: 'utf8' }).replace(/\n$/, '').split('\n'); }
    catch { return []; }
  };
  const sshCommand = (repo) => {
    try { return execFileSync('git', ['config', '--local', '--get', 'core.sshCommand'], { cwd: repo, encoding: 'utf8' }).trim(); }
    catch { return ''; }
  };

  it('names the helper after a reset, leaves the person\'s own entries, and removes only its own', async () => {
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', '--local', 'credential.helper', 'osxkeychain']);
    await configureRepositoryTransport(repo, { credentialHelper: helper });
    expect(helpers(repo)).toEqual(['osxkeychain', '', helper]);
    // Writing the same thing again changes nothing.
    await configureRepositoryTransport(repo, { credentialHelper: helper });
    expect(helpers(repo)).toEqual(['osxkeychain', '', helper]);
    await configureRepositoryTransport(repo, { credentialHelper: null });
    expect(helpers(repo)).toEqual(['osxkeychain']);
  });

  it('keeps the person\'s own empty reset and turns on path matching only while it owns it', async () => {
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    const local = (key) => {
      try { return execFileSync('git', ['config', '--local', '--get', key], { cwd: repo, encoding: 'utf8' }).trim(); }
      catch { return null; }
    };
    runGit(repo, ['config', '--local', '--add', 'credential.helper', '']);
    runGit(repo, ['config', '--local', '--add', 'credential.helper', 'store']);
    await configureRepositoryTransport(repo, { credentialHelper: helper });
    expect(helpers(repo)).toEqual(['', 'store', '', helper]);
    expect(local('credential.useHttpPath')).toBe('true');
    await configureRepositoryTransport(repo, { credentialHelper: null });
    expect(helpers(repo)).toEqual(['', 'store']);
    expect(local('credential.useHttpPath')).toBeNull();
    // A value the person set is left alone either way.
    runGit(repo, ['config', '--local', 'credential.useHttpPath', 'false']);
    await configureRepositoryTransport(repo, { credentialHelper: helper });
    await configureRepositoryTransport(repo, { credentialHelper: null });
    expect(local('credential.useHttpPath')).toBe('false');
  });

  it('writes and removes the managed SSH command without touching one the person wrote', async () => {
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    const managed = "OPENCHAMBER_GIT_SSH_KEY='/data/keys/one' '/usr/bin/bun' '/srv/ssh-wrapper.js'";
    await configureRepositoryTransport(repo, { sshCommand: managed });
    expect(sshCommand(repo)).toBe(managed);
    await configureRepositoryTransport(repo, { sshCommand: null });
    expect(sshCommand(repo)).toBe('');
    runGit(repo, ['config', '--local', 'core.sshCommand', 'ssh -i ~/.ssh/mine']);
    await configureRepositoryTransport(repo, { sshCommand: null });
    expect(sshCommand(repo)).toBe('ssh -i ~/.ssh/mine');
  });
});

describe.runIf(canRunGit() && process.platform !== 'win32')('SSH agent lookup', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('launches a gpg agent that leaves no SSH socket once, not for every Git command', async () => {
    const home = createTempDir();
    const bin = path.join(home, 'bin');
    const calls = path.join(home, 'gpgconf-calls');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'gpgconf'), `#!/bin/sh\necho "$*" >> '${calls}'\n[ "$1" = --list-dirs ] && echo '${path.join(home, 'S.gpg-agent.ssh')}'\nexit 0\n`, { mode: 0o755 });
    vi.stubEnv('HOME', home);
    vi.stubEnv('PATH', `${bin}${path.delimiter}${process.env.PATH}`);
    vi.stubEnv('SSH_AUTH_SOCK', undefined);
    const { tmpDir } = await createTempRepo();

    await getStatus(tmpDir);
    await getStatus(tmpDir);

    const launches = fs.readFileSync(calls, 'utf8').split('\n').filter((line) => line === '--launch gpg-agent');
    expect(launches).toHaveLength(1);
  });

  it('answers a repository check when the gpg agent launch never returns, and stops the stalled launch', async () => {
    const home = createTempDir();
    const bin = path.join(home, 'bin');
    const pids = path.join(home, 'launch-pids');
    fs.mkdirSync(bin);
    // The launch blocks in a child, as gpgconf does while gpg-connect-agent waits on a dead socket,
    // and both ignore SIGTERM.
    fs.writeFileSync(path.join(bin, 'gpgconf'), [
      '#!/bin/sh',
      `[ "$1" = --list-dirs ] && echo '${path.join(home, 'S.gpg-agent.ssh')}' && exit 0`,
      "trap '' TERM",
      'sleep 30 &',
      `echo "$$ $!" > '${pids}'`,
      'wait',
      '',
    ].join('\n'), { mode: 0o755 });
    vi.stubEnv('HOME', home);
    vi.stubEnv('PATH', `${bin}${path.delimiter}${process.env.PATH}`);
    vi.stubEnv('SSH_AUTH_SOCK', undefined);

    await expect(isGitRepository(home, { failOnGitError: true })).resolves.toBe(false);

    const launched = fs.readFileSync(pids, 'utf8').trim().split(' ').map(Number);
    expect(launched).toHaveLength(2);
    const alive = (pid) => {
      try { process.kill(pid, 0); return true; } catch { return false; }
    };
    await vi.waitFor(() => expect(launched.filter(alive)).toEqual([]), { timeout: 2_000 });
  }, 15_000);

  it('shares one launch between concurrent cold checks and still finds a socket that appears later', async () => {
    const home = createTempDir();
    const bin = path.join(home, 'bin');
    const calls = path.join(home, 'gpgconf-calls');
    // A Unix socket path must stay short (104 bytes on macOS), so it lives outside a possibly long TMPDIR.
    const socketDir = fs.mkdtempSync('/tmp/oc-gpg-');
    const socketPath = path.join(socketDir, 'S.ssh');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'gpgconf'), `#!/bin/sh\necho "$*" >> '${calls}'\n[ "$1" = --list-dirs ] && echo '${socketPath}' && exit 0\nsleep 0.3\nexit 0\n`, { mode: 0o755 });
    vi.stubEnv('HOME', home);
    vi.stubEnv('PATH', `${bin}${path.delimiter}${process.env.PATH}`);
    vi.stubEnv('SSH_AUTH_SOCK', undefined);
    const launches = () => fs.readFileSync(calls, 'utf8').split('\n').filter((line) => line === '--launch gpg-agent');

    await expect(Promise.all([
      isGitRepository(home, { failOnGitError: true }),
      isGitRepository(home, { failOnGitError: true }),
    ])).resolves.toEqual([false, false]);
    expect(launches()).toHaveLength(1);

    const server = net.createServer();
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(socketPath, resolve);
    });
    try {
      await expect(resolveSshAuthSock()).resolves.toBe(socketPath);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      fs.rmSync(socketDir, { recursive: true, force: true });
    }
    expect(launches()).toHaveLength(1);
  });
});

describe.runIf(canRunGit())('setLocalIdentity', () => {
  beforeEach(() => {
    const home = createTempDir();
    vi.stubEnv('HOME', home);
    vi.stubEnv('USERPROFILE', home);
    vi.stubEnv('XDG_CONFIG_HOME', home);
    vi.stubEnv('GIT_CONFIG_GLOBAL', path.join(home, '.gitconfig'));
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
    vi.stubEnv('SSH_AUTH_SOCK', path.join(home, 'unused-agent.sock'));
  });

  afterEach(() => vi.unstubAllEnvs());

  it('reads the global author for a repository that sets none, and the local one when set', async () => {
    const { tmpDir } = await createTempRepo();
    runGit(tmpDir, ['config', '--global', 'user.name', 'Global Author']);
    runGit(tmpDir, ['config', '--global', 'user.email', 'global@example.com']);
    expect(await getCurrentIdentity(tmpDir)).toEqual({ userName: 'Test User', userEmail: 'test@example.com', sshCommand: null });

    runGit(tmpDir, ['config', '--local', '--unset-all', 'user.name']);
    runGit(tmpDir, ['config', '--local', '--unset-all', 'user.email']);
    // An unset local key is a null value, not an error: the global author answers.
    expect(await getCurrentIdentity(tmpDir)).toEqual({ userName: 'Global Author', userEmail: 'global@example.com', sshCommand: null });
  });

  it('clears the author, tolerates keys that are not set, and reports a config it could not write', async () => {
    const { tmpDir } = await createTempRepo();
    await expect(clearLocalIdentity(tmpDir)).resolves.toBe(true);
    expect(await getCurrentIdentity(tmpDir)).toMatchObject({ userName: null, userEmail: null });
    // Already clear: every key exits 5, which is success.
    await expect(clearLocalIdentity(tmpDir)).resolves.toBe(true);
    runGit(tmpDir, ['config', '--local', 'user.name', 'Stays']);
    fs.writeFileSync(path.join(tmpDir, '.git', 'config.lock'), '');
    await expect(clearLocalIdentity(tmpDir)).rejects.toThrow();
    fs.rmSync(path.join(tmpDir, '.git', 'config.lock'));
    expect((await getCurrentIdentity(tmpDir)).userName).toBe('Stays');
  });

  it.each([
    ['SSH', { authType: 'ssh', sshKey: '/unused/test key' }],
    ['legacy default SSH', { sshKey: '~/unused/legacy key' }],
    ['token', { authType: 'token', host: 'example.invalid' }],
    ['HTTPS', { authType: 'https', host: 'example.invalid' }],
    ['author only', {}],
    ['global', { id: 'global' }],
  ])('preserves authentication when applying a %s profile', async (_mode, legacyFields) => {
    for (const localAuth of [false, true]) {
      const { tmpDir } = await createTempRepo();
      runGit(tmpDir, ['config', '--global', 'user.name', 'Global Author']);
      runGit(tmpDir, ['config', '--global', 'user.email', 'global@example.com']);
      runGit(tmpDir, ['config', '--global', 'core.sshCommand', "ssh -i '/unused/global key' -o IdentitiesOnly=yes"]);
      runGit(tmpDir, ['config', '--global', '--replace-all', 'credential.helper', 'global-helper']);
      if (localAuth) {
        runGit(tmpDir, ['config', '--local', 'core.sshCommand', 'ssh -F /unused/repository-config']);
        runGit(tmpDir, ['config', '--local', '--add', 'credential.helper', '']);
        runGit(tmpDir, ['config', '--local', '--add', 'credential.helper', 'repository-helper']);
        runGit(tmpDir, ['config', '--local', '--add', 'credential.helper', 'second-helper']);
      }
      const readAuth = () => runGit(tmpDir, ['config', '--null', '--get-regexp', '^(core\\.sshcommand|credential\\.helper)$']);
      const authBefore = readAuth();
      const globalBefore = fs.readFileSync(process.env.GIT_CONFIG_GLOBAL, 'utf8');
      const global = await getGlobalIdentity();
      const profile = {
        userName: 'New Author',
        userEmail: 'new@example.com',
        ...legacyFields,
      };
      if (profile.id === 'global') {
        profile.userName = global.userName;
        profile.userEmail = global.userEmail;
        profile.sshKey = global.sshCommand.replace('ssh -i ', '');
      }
      Object.freeze(profile);

      await expect(setLocalIdentity(tmpDir, profile)).resolves.toBe(true);

      expect(runGit(tmpDir, ['config', '--local', '--get', 'user.name']).trim()).toBe(profile.userName);
      expect(runGit(tmpDir, ['config', '--local', '--get', 'user.email']).trim()).toBe(profile.userEmail);
      expect(readAuth()).toBe(authBefore);
      expect(fs.readFileSync(process.env.GIT_CONFIG_GLOBAL, 'utf8')).toBe(globalBefore);
      const localConfig = runGit(tmpDir, ['config', '--local', '--list']);
      expect(localConfig.includes('core.sshcommand=')).toBe(localAuth);
      expect(localConfig.includes('credential.helper=')).toBe(localAuth);
    }
  });

  it('preserves signing settings unless SSH signing is explicitly enabled with a key', async () => {
    const { tmpDir } = await createTempRepo();
    runGit(tmpDir, ['config', '--local', 'gpg.format', 'openpgp']);
    runGit(tmpDir, ['config', '--local', 'user.signingkey', 'existing-signing-key']);
    runGit(tmpDir, ['config', '--local', 'commit.gpgsign', 'false']);
    const profile = { userName: 'Signing Author', userEmail: 'signing@example.com' };
    for (const signing of [{}, { signCommits: false, signingKey: 'ignored' }, { signCommits: true, signingKey: ' ' }]) {
      await setLocalIdentity(tmpDir, { ...profile, ...signing });
      expect(runGit(tmpDir, ['config', '--local', '--get', 'gpg.format']).trim()).toBe('openpgp');
      expect(runGit(tmpDir, ['config', '--local', '--get', 'user.signingkey']).trim()).toBe('existing-signing-key');
      expect(runGit(tmpDir, ['config', '--local', '--get', 'commit.gpgsign']).trim()).toBe('false');
    }
    await setLocalIdentity(tmpDir, { ...profile, signCommits: true, signingKey: ' /unused/signing.pub ' });
    expect(runGit(tmpDir, ['config', '--local', '--get', 'gpg.format']).trim()).toBe('ssh');
    expect(runGit(tmpDir, ['config', '--local', '--get', 'user.signingkey']).trim()).toBe('/unused/signing.pub');
    expect(runGit(tmpDir, ['config', '--local', '--get', 'commit.gpgsign']).trim()).toBe('true');
  });

  it('commits with the machine author when the repository overrides none, and refuses when there is none at all', async () => {
    const tmpDir = createTempDir();
    runGit(tmpDir, ['init']);
    fs.writeFileSync(path.join(tmpDir, 'README.md'), '# identity\n');
    runGit(tmpDir, ['add', 'README.md']);

    // Nothing anywhere: the refusal says how to fix it rather than naming an internal rule.
    await expect(hasLocalIdentity(tmpDir)).resolves.toBe(false);
    await expect(commit(tmpDir, 'No author')).rejects.toThrow('No Git author is configured');

    // A repository on the System identity has no local author on purpose; the
    // machine's own author answers, exactly as plain Git would resolve it.
    runGit(tmpDir, ['config', '--global', 'user.name', 'Machine Author']);
    runGit(tmpDir, ['config', '--global', 'user.email', 'machine@example.com']);
    await expect(hasLocalIdentity(tmpDir)).resolves.toBe(false);
    await expect(commit(tmpDir, 'System identity')).resolves.toMatchObject({ success: true });
    expect(runGit(tmpDir, ['log', '-1', '--format=%an <%ae>']).trim()).toBe('Machine Author <machine@example.com>');

    // An applied identity still decides: its author is the repository's own.
    fs.writeFileSync(path.join(tmpDir, 'README.md'), '# identity two\n');
    runGit(tmpDir, ['add', 'README.md']);
    runGit(tmpDir, ['config', '--local', 'user.name', 'Test User']);
    runGit(tmpDir, ['config', '--local', 'user.email', 'test@example.com']);
    await expect(hasLocalIdentity(tmpDir)).resolves.toBe(true);
    await expect(commit(tmpDir, 'Complete identity')).resolves.toMatchObject({ success: true });
    expect(runGit(tmpDir, ['log', '-1', '--format=%an <%ae>']).trim()).toBe('Test User <test@example.com>');
  });

  // Author profiles no longer carry transport configuration: `setLocalIdentity`
  // writes only user.name, user.email and commit signing. Transport lives in the
  // repository binding, and HTTPS credentials come from the loopback credential
  // broker as single-use leases instead of a plaintext `credential.helper store`.
  it('writes only author fields and never a transport credential helper', async () => {
    const { tmpDir } = await createTempRepo();

    await setLocalIdentity(tmpDir, {
      userName: 'Token User',
      userEmail: 'token@example.com',
      authType: 'token',
      host: 'github.com',
    });

    expect(runGit(tmpDir, ['config', '--local', '--get', 'user.name']).trim()).toBe('Token User');
    expect(runGit(tmpDir, ['config', '--local', '--get', 'user.email']).trim()).toBe('token@example.com');
    expect(() => runGit(tmpDir, ['config', '--local', '--get', 'credential.helper'])).toThrow();
    expect(() => runGit(tmpDir, ['config', '--local', '--get', 'core.sshCommand'])).toThrow();
  });

  it('never writes an ssh command for an ssh author profile', async () => {
    const { tmpDir } = await createTempRepo();

    await setLocalIdentity(tmpDir, {
      userName: 'SSH User',
      userEmail: 'ssh@example.com',
      authType: 'ssh',
      sshKey: '/tmp/test key',
    });

    expect(runGit(tmpDir, ['config', '--local', '--get', 'user.email']).trim()).toBe('ssh@example.com');
    expect(() => runGit(tmpDir, ['config', '--local', '--get', 'core.sshCommand'])).toThrow();
    expect(() => runGit(tmpDir, ['config', '--local', '--get', 'credential.helper'])).toThrow();
  });
});

// ---------------------------------------------------------------------------
// applyHunk (per-hunk stage / unstage / discard)
// ---------------------------------------------------------------------------

// Exercise the actual client splitter against the server apply boundary.
import { splitPatchIntoHunks as splitHunks } from '../../../../ui/src/lib/diff/patchFileDiff.ts';

const writeFile = (repo, name, contents) =>
  fs.promises.writeFile(path.join(repo, name), contents, 'utf8');

// Build a 20-line file so changes on line 1 and line 20 stay in separate hunks
// (default 3-line diff context would merge closer edits into one hunk).
const makeFile = (first, last) =>
  [first, ...Array.from({ length: 18 }, (_, i) => `line${i + 2}`), last].join('\n') + '\n';
const ORIGINAL_FILE = makeFile('line1', 'line20');
const EDITED_FILE = makeFile('TOP', 'BOTTOM');

const readWorking = (repo) => fs.promises.readFile(path.join(repo, 'file.txt'), 'utf8').then((c) => c.replace(/\r\n/g, '\n'));
const readStaged = async (git) => (await git.raw(['show', ':file.txt'])).replace(/\r\n/g, '\n');

describe('applyHunk', () => {
  it('stages successive hunks and never discards a stale staged or committed patch', async () => {
    if (!canRunGit()) return;
    const { tmpDir, git } = await createTempRepo();
    const original = Array.from({ length: 60 }, (_, index) => `line${index}`);
    const changed = [...original];
    changed[1] = 'FIRST'; changed[25] = 'SECOND'; changed[50] = 'THIRD';
    await writeFile(tmpDir, 'file.txt', original.join('\n') + '\n');
    await git.add('file.txt'); await git.commit('Initial');
    await writeFile(tmpDir, 'file.txt', changed.join('\n') + '\n');
    const historical = splitHunks(await getDiff(tmpDir, { path: 'file.txt' }));
    expect(historical).toHaveLength(3);
    await applyHunk(tmpDir, 'file.txt', { patch: historical[0], action: 'stage' });
    const remaining = splitHunks(await getDiff(tmpDir, { path: 'file.txt' }));
    expect(remaining).toHaveLength(2);
    await applyHunk(tmpDir, 'file.txt', { patch: remaining[0], action: 'stage' });
    const stalePath = path.join(tmpDir, 'stale.patch');
    await fs.promises.writeFile(stalePath, historical[0]);
    // Git's reverse applicability check accepts it, but it is no longer an
    // unstaged hunk. The server must reject it before touching the working file.
    await git.raw(['apply', '--reverse', '--check', stalePath]);
    await expect(applyHunk(tmpDir, 'file.txt', { patch: historical[0], action: 'discard' })).rejects.toThrow('refresh and try again');
    expect(await readWorking(tmpDir)).toBe(changed.join('\n') + '\n');
    const last = splitHunks(await getDiff(tmpDir, { path: 'file.txt' }));
    expect(last).toHaveLength(1);
    await applyHunk(tmpDir, 'file.txt', { patch: last[0], action: 'discard' });
    changed[50] = original[50];
    expect(await readWorking(tmpDir)).toBe(changed.join('\n') + '\n');
    expect(await readStaged(git)).toBe(changed.join('\n') + '\n');
    const staged = splitHunks(await getDiff(tmpDir, { path: 'file.txt', staged: true }));
    await applyHunk(tmpDir, 'file.txt', { patch: staged[0], action: 'unstage' });
    expect(await readWorking(tmpDir)).toBe(changed.join('\n') + '\n');
    await git.add('file.txt'); await git.commit('Committed changes');
    await expect(applyHunk(tmpDir, 'file.txt', { patch: historical[0], action: 'discard' })).rejects.toThrow('refresh and try again');
  });

  it.each(['crlf', 'mixed'])('preserves %s file bytes through stage, unstage and discard', async (endings) => {
    if (!canRunGit()) return;
    const { tmpDir, git } = await createTempRepo();
    await git.addConfig('core.autocrlf', 'false');
    const serialize = (first, last) => Array.from({ length: 30 }, (_, index) => {
      const text = index === 0 ? first : index === 29 ? last : `line${index}`;
      return text + (endings === 'crlf' || index % 2 === 0 ? '\r\n' : '\n');
    }).join('');
    const original = serialize('first', 'last');
    const edited = serialize('FIRST', 'LAST');
    await writeFile(tmpDir, 'file.txt', original);
    await git.add('file.txt'); await git.commit('Initial');
    await writeFile(tmpDir, 'file.txt', edited);
    const hunks = splitHunks(await getDiff(tmpDir, { path: 'file.txt' }));
    await applyHunk(tmpDir, 'file.txt', { patch: hunks[0], action: 'stage' });
    expect(await git.raw(['show', ':file.txt'])).toBe(serialize('FIRST', 'last'));
    const staged = splitHunks(await getDiff(tmpDir, { path: 'file.txt', staged: true }));
    await applyHunk(tmpDir, 'file.txt', { patch: staged[0], action: 'unstage' });
    expect(await git.raw(['show', ':file.txt'])).toBe(original);
    const working = splitHunks(await getDiff(tmpDir, { path: 'file.txt' }));
    await applyHunk(tmpDir, 'file.txt', { patch: working[0], action: 'discard' });
    expect(await fs.promises.readFile(path.join(tmpDir, 'file.txt'), 'utf8')).toBe(serialize('first', 'LAST'));
  });

  it('rejects extra files hidden before the requested patch', async () => {
    if (!canRunGit()) return;
    const { tmpDir, git } = await createTempRepo();
    for (const name of ['file.txt', 'other.txt']) await writeFile(tmpDir, name, ORIGINAL_FILE);
    await git.add('.'); await git.commit('Initial');
    for (const name of ['file.txt', 'other.txt']) await writeFile(tmpDir, name, EDITED_FILE);
    const other = splitHunks(await getDiff(tmpDir, { path: 'other.txt' }))[0];
    const requested = splitHunks(await getDiff(tmpDir, { path: 'file.txt' }))[0];
    await expect(applyHunk(tmpDir, 'file.txt', { patch: requested + other, action: 'stage' })).rejects.toThrow('refresh and try again');
    expect(await git.raw(['diff', '--cached'])).toBe('');
  });

  it('rejects an invalid action or a patch without a hunk header', async () => {
    const { tmpDir } = await createTempRepo();
    await expect(applyHunk(tmpDir, 'file.txt', { patch: '@@ -1 +1 @@\n a\n', action: 'bogus' })).rejects.toThrow(
      'Invalid hunk action'
    );
    await expect(applyHunk(tmpDir, 'file.txt', { patch: 'no hunk here', action: 'stage' })).rejects.toThrow(
      'hunk header'
    );
  });

  it('stages a single hunk while leaving the rest unstaged', async () => {
    if (!canRunGit()) return;
    const { tmpDir, git } = await createTempRepo();
    await writeFile(tmpDir, 'file.txt', ORIGINAL_FILE);
    await git.add('file.txt');
    await git.commit('Initial');

    await writeFile(tmpDir, 'file.txt', EDITED_FILE);
    const diff = await getDiff(tmpDir, { path: 'file.txt' });
    const hunks = splitHunks(diff);
    expect(hunks.length).toBe(2);

    await applyHunk(tmpDir, 'file.txt', { patch: hunks[0], action: 'stage' });

    expect(await readStaged(git)).toBe(makeFile('TOP', 'line20'));
    expect(await readWorking(tmpDir)).toBe(EDITED_FILE);
  });

  it('discards a single hunk from the working tree', async () => {
    if (!canRunGit()) return;
    const { tmpDir, git } = await createTempRepo();
    await writeFile(tmpDir, 'file.txt', ORIGINAL_FILE);
    await git.add('file.txt');
    await git.commit('Initial');

    await writeFile(tmpDir, 'file.txt', EDITED_FILE);
    const diff = await getDiff(tmpDir, { path: 'file.txt' });
    const hunks = splitHunks(diff);
    expect(hunks.length).toBe(2);

    await applyHunk(tmpDir, 'file.txt', { patch: hunks[1], action: 'discard' });

    expect(await readWorking(tmpDir)).toBe(makeFile('TOP', 'line20'));
  });

  it('unstages a single hunk from the index', async () => {
    if (!canRunGit()) return;
    const { tmpDir, git } = await createTempRepo();
    await writeFile(tmpDir, 'file.txt', ORIGINAL_FILE);
    await git.add('file.txt');
    await git.commit('Initial');

    await writeFile(tmpDir, 'file.txt', EDITED_FILE);
    await git.add('file.txt');

    const stagedDiff = await getDiff(tmpDir, { path: 'file.txt', staged: true });
    const hunks = splitHunks(stagedDiff);
    expect(hunks.length).toBe(2);

    await applyHunk(tmpDir, 'file.txt', { patch: hunks[0], action: 'unstage' });

    // Only the first hunk (line1 -> TOP) was reverted in the index;
    // the second hunk (BOTTOM) stays staged.
    expect(await readStaged(git)).toBe(makeFile('line1', 'BOTTOM'));
  });

  it('rejects a patch whose target path does not match the requested file', async () => {
    if (!canRunGit()) return;
    const { tmpDir, git } = await createTempRepo();
    await writeFile(tmpDir, 'file.txt', ORIGINAL_FILE);
    await git.add('file.txt');
    await git.commit('Initial');
    await writeFile(tmpDir, 'file.txt', makeFile('CHANGED', 'line20'));

    const diff = await getDiff(tmpDir, { path: 'file.txt' });
    const [hunk] = splitHunks(diff);
    const retargeted = hunk.replace(/file\.txt/g, 'other.txt');
    await expect(applyHunk(tmpDir, 'file.txt', { patch: retargeted, action: 'stage' })).rejects.toThrow(
      'patch target path does not match'
    );
  });

  // Git quotes the name of café.ts in the patch header.
  it('asks to refresh a stale hunk of a file whose name git quotes', async () => {
    if (!canRunGit()) return;
    const { tmpDir, git } = await createTempRepo();
    await writeFile(tmpDir, 'café.ts', ORIGINAL_FILE);
    await git.add('café.ts');
    await git.commit('Initial');
    await writeFile(tmpDir, 'café.ts', makeFile('CHANGED', 'line20'));
    const [hunk] = splitHunks(await getDiff(tmpDir, { path: 'café.ts' }));
    await writeFile(tmpDir, 'café.ts', makeFile('CHANGED AGAIN', 'line20'));

    await expect(applyHunk(tmpDir, 'café.ts', { patch: hunk, action: 'stage' })).rejects.toThrow('Hunk no longer applies');
  });

  it.each(['file name.txt', 'зміни.txt'])('accepts hunk patches for %s', async (filePath) => {
    if (!canRunGit()) return;
    const { tmpDir, git } = await createTempRepo();
    await writeFile(tmpDir, filePath, ORIGINAL_FILE);
    await git.add(filePath);
    await git.commit('Initial');

    await writeFile(tmpDir, filePath, EDITED_FILE);
    const diff = await getDiff(tmpDir, { path: filePath });
    const hunks = splitHunks(diff);
    expect(hunks.length).toBe(2);

    await applyHunk(tmpDir, filePath, { patch: hunks[0], action: 'stage' });

    const staged = (await git.raw(['show', `:${filePath}`])).replace(/\r\n/g, '\n');
    expect(staged).toBe(makeFile('TOP', 'line20'));
  });
});

describe.runIf(canRunGit())('untracked diffs', () => {
  it.each(['false', 'warn'])('returns only the patch with core.safecrlf=%s', async (safecrlf) => {
    const { tmpDir, git } = await createTempRepo();
    await git.addConfig('core.autocrlf', 'true');
    await git.addConfig('core.safecrlf', safecrlf);
    fs.writeFileSync(path.join(tmpDir, 'new file.txt'), 'first\nsecond\n');

    // Confirm this fixture produces a real diff exit, including stderr in the warning case.
    let expectedPatch;
    try {
      runGit(tmpDir, ['diff', '--no-color', '--full-index', '--no-index', '--', '/dev/null', 'new file.txt']);
      throw new Error('Expected git diff to exit with differences');
    } catch (error) {
      expect(error.status).toBe(1);
      expectedPatch = error.stdout;
      if (safecrlf === 'warn') {
        expect(error.stderr).toContain('LF will be replaced by CRLF');
      }
    }

    const diff = await getDiff(tmpDir, { path: 'new file.txt' });
    expect(diff).toBe(expectedPatch);
    expect(diff).toContain('+first\n+second\n');
    expect(diff).not.toContain('warning:');
    expect(await getUntrackedDiffs(tmpDir, ['new file.txt'])).toEqual([diff]);
  });

  it('accepts an empty untracked file without a process error', async () => {
    const { tmpDir } = await createTempRepo();
    fs.writeFileSync(path.join(tmpDir, 'empty.txt'), '');
    const diff = await getDiff(tmpDir, { path: 'empty.txt' });
    expect(diff).toContain('new file mode 100644');
    expect(diff).not.toContain('@@');
    expect(await getUntrackedDiffs(tmpDir, ['empty.txt'])).toEqual([diff]);
  });

  it.each(['Binary files.md', 'GIT binary patch.md'])('shows the new text file %s as text', async (name) => {
    const { tmpDir } = await createTempRepo();
    fs.writeFileSync(path.join(tmpDir, name), 'notes\n');
    expect(await getFileDiff(tmpDir, { path: name })).toMatchObject({ original: '', modified: 'notes\n', isBinary: false });
  });

  it('reads a conflicted file as a unified patch of its working copy against HEAD on both sides', async () => {
    const { tmpDir } = await createTempRepo();
    fs.writeFileSync(path.join(tmpDir, 'f.txt'), 'a\nb\nc\n');
    runGit(tmpDir, ['add', 'f.txt']);
    runGit(tmpDir, ['commit', '-qm', 'base']);
    runGit(tmpDir, ['checkout', '-qb', 'other']);
    fs.writeFileSync(path.join(tmpDir, 'f.txt'), 'a\nB-other\nc\n');
    runGit(tmpDir, ['commit', '-qam', 'other']);
    runGit(tmpDir, ['checkout', '-q', '-']);
    fs.writeFileSync(path.join(tmpDir, 'f.txt'), 'a\nB-main\nc\n');
    runGit(tmpDir, ['commit', '-qam', 'main']);
    expect(() => runGit(tmpDir, ['merge', 'other'])).toThrow();

    for (const staged of [false, true]) {
      const diff = await getDiff(tmpDir, { path: 'f.txt', staged });
      expect(diff).toMatch(/^diff --git a\/f\.txt b\/f\.txt$/m);
      expect(diff).toMatch(/^@@ -1,3 \+1,7 @@/m);
      expect(diff).toContain('\n a\n+<<<<<<< HEAD\n B-main\n+=======\n+B-other\n+>>>>>>> other\n c\n');
    }
    await expect(applyHunk(tmpDir, 'f.txt', { patch: splitHunks(await getDiff(tmpDir, { path: 'f.txt' }))[0], action: 'discard' }))
      .rejects.toThrow('Resolve the merge conflict');
    expect(fs.readFileSync(path.join(tmpDir, 'f.txt'), 'utf8')).toContain('<<<<<<< HEAD');
  });

  it('rejects fatal conversion errors while preserving other batch entries', async () => {
    const { tmpDir } = await createTempRepo();
    runGit(tmpDir, ['config', 'diff.broken.textconv', 'false']);
    fs.writeFileSync(path.join(tmpDir, '.gitattributes'), 'bad.txt diff=broken\n');
    fs.writeFileSync(path.join(tmpDir, 'first.safe'), 'first\n');
    fs.writeFileSync(path.join(tmpDir, 'bad.txt'), 'bad\n');
    fs.writeFileSync(path.join(tmpDir, 'last.safe'), 'last\n');

    await expect(getDiff(tmpDir, { path: 'bad.txt' })).rejects.toThrow('unable to read files to diff');
    const diffs = await getUntrackedDiffs(tmpDir, ['first.safe', 'bad.txt', 'last.safe'], { concurrency: 1 });
    expect(diffs).toHaveLength(3);
    expect(diffs[0]).toContain('+first\n');
    expect(diffs[1]).toBe('');
    expect(diffs[2]).toContain('+last\n');
  });

  it('rejects truncated patches when the process output exceeds the buffer limit', async () => {
    const { tmpDir } = await createTempRepo();
    fs.writeFileSync(path.join(tmpDir, 'large.txt'), 'x'.repeat(21 * 1024 * 1024) + '\n');
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await expect(getDiff(tmpDir, { path: 'large.txt' })).rejects.toThrow('maxBuffer');
      expect(await getUntrackedDiffs(tmpDir, ['large.txt'])).toEqual(['']);
    } finally {
      errorSpy.mockRestore();
    }
  });
});

// An external diff configured in git (difftastic via diff.external, or
// GIT_EXTERNAL_DIFF in the session environment) replaces patch text with its own
// format. The UI parses patches as unified diffs, so patch-producing calls must
// always use git's internal diff machinery.
describe.runIf(canRunGit())('diff output with diff.external configured', () => {
  // `echo` runs on every platform's shell and its output is never a unified diff.
  // simple-git's safety plugin refuses to configure diff.external, so the fixture
  // writes it through runGit like any other local git config.
  const useFakeExternalDiff = (tmpDir) => runGit(tmpDir, ['config', 'diff.external', 'echo EXTERNAL-DIFF-OUTPUT']);

  it('returns a unified working-tree diff the UI parser can split', async () => {
    const { tmpDir, git } = await createTempRepo();
    useFakeExternalDiff(tmpDir);
    await git.commit('one', { '--allow-empty': null });
    await writeFile(tmpDir, 'file.txt', ORIGINAL_FILE);
    await git.add('file.txt');
    await git.commit('Initial');
    await writeFile(tmpDir, 'file.txt', EDITED_FILE);

    const diff = await getDiff(tmpDir, { path: 'file.txt' });
    expect(diff).toContain('diff --git');
    expect(diff).not.toContain('EXTERNAL-DIFF-OUTPUT');
    // ORIGINAL_FILE and EDITED_FILE change line 1 and line 20: two hunks. The
    // point is that the parser sees hunks at all — difftastic-format text splits to zero.
    expect(splitHunks(diff)).toHaveLength(2);
  });

  it('keeps untracked-file and range diffs unified', async () => {
    const { tmpDir, git } = await createTempRepo();
    useFakeExternalDiff(tmpDir);
    await git.commit('one', { '--allow-empty': null });
    await git.raw(['branch', 'base-branch']);
    await writeFile(tmpDir, 'file.txt', 'changed\n');
    await git.add('file.txt');
    await git.commit('two');
    await git.raw(['branch', 'head-branch']);
    await writeFile(tmpDir, 'new.txt', 'untracked\n');

    const [untracked] = await getUntrackedDiffs(tmpDir, ['new.txt']);
    expect(untracked).toContain('@@');
    expect(untracked).not.toContain('EXTERNAL-DIFF-OUTPUT');

    const range = await getRangeDiff(tmpDir, { base: 'base-branch', head: 'head-branch' });
    expect(range).toContain('diff --git');
    expect(range).toContain('@@');
    expect(range).not.toContain('EXTERNAL-DIFF-OUTPUT');
  });

  it('keeps a/ and b/ header prefixes when diff.mnemonicPrefix or diff.noprefix is enabled', async () => {
    const { tmpDir, git } = await createTempRepo();
    await writeFile(tmpDir, 'file.txt', 'one\n');
    await git.add('file.txt');
    await git.commit('Initial');
    await git.raw(['branch', 'base-branch']);
    await git.checkoutLocalBranch('head-branch');
    await writeFile(tmpDir, 'file.txt', 'two\n');
    await git.add('file.txt');
    await git.commit('Second');
    const commitHash = (await git.revparse(['HEAD'])).trim();
    await writeFile(tmpDir, 'file.txt', 'three\n');
    await writeFile(tmpDir, 'new.txt', 'untracked\n');

    // Verify diff.mnemonicPrefix alone first (where git would emit c/, w/, and i/
    // prefixes), then with diff.noprefix enabled on top (where noprefix wins).
    for (const [key, value] of [
      ['diff.mnemonicPrefix', 'true'],
      ['diff.noprefix', 'true'],
    ]) {
      runGit(tmpDir, ['config', key, value]);

      const workingDiff = await getDiff(tmpDir, { path: 'file.txt' });
      expect(workingDiff).toContain('diff --git a/file.txt b/file.txt');

      const rangeDiff = await getRangeDiff(tmpDir, { base: 'base-branch', head: 'head-branch' });
      expect(rangeDiff).toContain('diff --git a/file.txt b/file.txt');

      const commitDiff = await getCommitDiff(tmpDir, { hash: commitHash });
      expect(commitDiff).toContain('diff --git a/file.txt b/file.txt');

      for (const [source, expectedPaths] of [
        [{ kind: 'working-tree', scope: 'all' }, ['file.txt', 'new.txt']],
        [{ kind: 'branch', baseRef: 'base-branch', headRef: 'head-branch' }, ['file.txt', 'new.txt']],
        [{ kind: 'commit', hash: commitHash }, ['file.txt']],
      ]) {
        const { sections } = await loadSourceSections(tmpDir, source);
        const files = sections.flatMap((section) => parseDiffFiles(section.patch, section.scope).files);
        expect(files.map((file) => file.path)).toEqual(expectedPaths);
      }
    }
  });
});

describe.runIf(canRunGit())('walkthrough sections of files whose names git quotes', () => {
  it('names a changed file and a new file with accents by their real names', async () => {
    const { tmpDir, git } = await createTempRepo();
    await writeFile(tmpDir, 'café.ts', 'one\n');
    await git.add('.');
    await git.commit('Initial');
    await writeFile(tmpDir, 'café.ts', 'two\n');
    await writeFile(tmpDir, 'résumé.md', 'new\n');

    const { sections } = await loadSourceSections(tmpDir, { kind: 'working-tree', scope: 'all' });
    expect(sections.flatMap((section) => parseDiffFiles(section.patch, section.scope).files.map((file) => file.path))).toEqual(['café.ts', 'résumé.md']);
  });
});

describe('symlink diffs', () => {
  it('treats an untracked directory symlink as a link in patch and split diffs', async () => {
    if (!canRunGit() || process.platform === 'win32') return;
    const { tmpDir } = await createTempRepo();
    fs.mkdirSync(path.join(tmpDir, 'source'));
    fs.symlinkSync('source', path.join(tmpDir, 'linked-source'));

    const patch = await getDiff(tmpDir, { path: 'linked-source' });
    const split = await getFileDiff(tmpDir, { path: 'linked-source' });

    expect(patch).toContain('new file mode 120000');
    expect(patch).toContain('+source');
    expect(split).toMatchObject({
      original: '',
      modified: 'source',
      isBinary: false,
    });
  });
});

// ---------------------------------------------------------------------------
// Status paths that are not plain files (#3586)
// ---------------------------------------------------------------------------

describe.runIf(canRunGit())('diffs for status paths that are not plain files', () => {
  const callDiffRoute = async (endpoint, query, requestBody) => {
    const routes = new Map();
    registerGitRoutes({ get: (url, handler) => routes.set(url, handler), post: (url, handler) => routes.set(url, handler), put() {}, delete() {} });
    let status = 200;
    let body;
    await routes.get(`/api/git/${endpoint}`)({ query, body: requestBody }, {
      status(value) { status = value; return this; },
      json(value) { body = value; },
    });
    return { status, body };
  };

  const createRepositoryWithSubmodule = () => {
    const { repository } = createRepositoryWithRemote();
    const library = createTempDir();
    runGit(library, ['init', '-b', 'main']);
    runGit(library, ['config', 'user.email', 'test@example.com']);
    runGit(library, ['config', 'user.name', 'Test']);
    fs.writeFileSync(path.join(library, 'lib.txt'), 'lib\n');
    runGit(library, ['add', '.']);
    runGit(library, ['commit', '-m', 'lib']);
    runGit(repository, ['-c', 'protocol.file.allow=always', 'submodule', 'add', library, 'sub']);
    runGit(repository, ['commit', '-m', 'add submodule']);
    return { repository, recorded: runGit(repository, ['rev-parse', 'HEAD:sub']).trim() };
  };

  it('answers 404 with a code when a listed file is gone before its diff is requested', async () => {
    const { repository } = createRepositoryWithRemote();
    for (const endpoint of ['diff', 'file-diff']) {
      const { status, body } = await callDiffRoute(endpoint, { directory: repository, path: 'removed.txt' });
      expect(status).toBe(404);
      expect(body).toEqual({ code: 'path_not_found', error: 'Path not found in working tree, index, or HEAD: removed.txt' });
    }
  });

  it('answers 422 for a nested repository that status lists as a directory', async () => {
    const { repository } = createRepositoryWithRemote();
    const nested = path.join(repository, 'nested');
    fs.mkdirSync(nested);
    runGit(nested, ['init', '-b', 'main']);
    fs.writeFileSync(path.join(nested, 'inner.txt'), 'inner\n');
    expect((await getStatus(repository)).files).toContainEqual(expect.objectContaining({ path: 'nested/' }));

    for (const endpoint of ['diff', 'file-diff']) {
      const { status, body } = await callDiffRoute(endpoint, { directory: repository, path: 'nested/' });
      expect(status).toBe(422);
      expect(body.code).toBe('nested_repository');
    }
    await expect(revertFile(repository, 'nested/')).rejects.toMatchObject({ code: 'nested_repository' });
    expect(fs.existsSync(path.join(nested, 'inner.txt'))).toBe(true);
  });

  it('answers a batch of paths with what each single-path read gives', async () => {
    const { repository } = createRepositoryWithRemote();
    fs.writeFileSync(path.join(repository, 'README.md'), '# Test\nchanged\n');
    fs.writeFileSync(path.join(repository, 'new.txt'), 'fresh\n');
    fs.writeFileSync(path.join(repository, 'staged.txt'), 'staged\n');
    runGit(repository, ['add', 'staged.txt']);
    const nested = path.join(repository, 'nested');
    fs.mkdirSync(nested);
    runGit(nested, ['init', '-b', 'main']);

    const routes = new Map();
    registerGitRoutes({ get() {}, post: (url, handler) => routes.set(url, handler), put() {}, delete() {} });
    const postDiffs = async (body) => {
      let status = 200;
      let payload;
      await routes.get('/api/git/diffs')({ query: { directory: repository }, body }, {
        status(value) { status = value; return this; },
        json(value) { payload = value; },
      });
      return { status, payload };
    };

    const paths = ['README.md', 'new.txt', 'removed.txt', 'nested/'];
    const { status, payload } = await postDiffs({ paths, context: 3 });
    expect(status).toBe(200);
    expect(payload.diffs.map((entry) => entry.path)).toEqual(paths);
    for (const filePath of ['README.md', 'new.txt']) {
      const single = await getPathDiff(repository, { path: filePath, contextLines: 3 });
      expect(payload.diffs.find((entry) => entry.path === filePath)).toEqual({ path: filePath, ...single });
    }
    expect(payload.diffs[2]).toMatchObject({ path: 'removed.txt', code: 'path_not_found' });
    expect(payload.diffs[3]).toMatchObject({ path: 'nested/', code: 'nested_repository' });

    // The service answers the same entries in input order, whatever finishes first.
    expect(await getPathDiffs(repository, { paths, contextLines: 3, concurrency: 2 })).toEqual(payload.diffs);

    const stagedBatch = await postDiffs({ paths: ['staged.txt'], staged: true });
    expect(stagedBatch.payload.diffs[0]).toEqual({ path: 'staged.txt', ...(await getPathDiff(repository, { path: 'staged.txt', staged: true })) });

    expect((await postDiffs({ paths: [] })).status).toBe(400);
    expect((await postDiffs({ paths: ['ok', 7] })).status).toBe(400);
  });

  it.each(['plain directory', 'removed .git'])('reports a non-repository without logging for %s', async (scenario) => {
    const directory = scenario === 'plain directory' ? createTempDir() : createRepositoryWithRemote().repository;
    if (scenario === 'removed .git') {
      for (const endpoint of ['diff', 'file-diff', 'diffs']) {
        expect((await callDiffRoute(endpoint, { directory, path: 'README.md' }, { paths: ['README.md'] })).status).toBe(200);
      }
      fs.renameSync(path.join(directory, '.git'), path.join(directory, 'removed-git'));
    }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const endpoint of ['diff', 'file-diff', 'diffs']) {
        const result = await callDiffRoute(endpoint, { directory, path: 'notes.md' }, { paths: ['z.md', 'a.md'] });
        expect(result).toEqual({ status: 409, body: { error: 'This directory is not a Git repository.', code: 'not_repository' } });
      }
      expect(warn).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
      expect((await callDiffRoute('diffs', { directory }, { paths: [] })).status).toBe(400);
      expect((await callDiffRoute('diffs', { directory }, { paths: ['ok', 7] })).status).toBe(400);
    } finally {
      warn.mockRestore();
      error.mockRestore();
    }
  });

  it('describes a submodule whose checked-out commit moved', async () => {
    const { repository, recorded } = createRepositoryWithSubmodule();
    const submodulePath = path.join(repository, 'sub');
    runGit(submodulePath, ['config', 'user.email', 'test@example.com']);
    runGit(submodulePath, ['config', 'user.name', 'Test']);
    runGit(submodulePath, ['commit', '--allow-empty', '-m', 'moved']);
    const moved = runGit(submodulePath, ['rev-parse', 'HEAD']).trim();
    const submodule = { headCommit: recorded, indexCommit: recorded, worktreeCommit: moved, hasTrackedChanges: false, hasUntrackedFiles: false, hasConflict: false };

    const patch = await callDiffRoute('diff', { directory: repository, path: 'sub' });
    expect(patch.status).toBe(200);
    expect(patch.body.diff).toContain(`+Subproject commit ${moved}`);
    expect(patch.body.submodule).toEqual(submodule);

    const split = await callDiffRoute('file-diff', { directory: repository, path: 'sub' });
    expect(split.body).toEqual({
      original: `Subproject commit ${recorded}\n`,
      modified: `Subproject commit ${moved}\n`,
      path: 'sub',
      isBinary: false,
      submodule,
    });
  });

  it('reports a submodule merge conflict instead of an unchanged commit', async () => {
    const { repository } = createRepositoryWithRemote();
    const library = createTempDir();
    runGit(library, ['init', '-b', 'main']);
    runGit(library, ['config', 'user.email', 'test@example.com']);
    runGit(library, ['config', 'user.name', 'Test']);
    runGit(library, ['commit', '--allow-empty', '-m', 'base']);
    runGit(library, ['checkout', '-b', 'left']);
    runGit(library, ['commit', '--allow-empty', '-m', 'left']);
    runGit(library, ['checkout', '-b', 'right', 'main']);
    runGit(library, ['commit', '--allow-empty', '-m', 'right']);
    runGit(library, ['checkout', 'main']);
    runGit(repository, ['-c', 'protocol.file.allow=always', 'submodule', 'add', library, 'sub']);
    runGit(repository, ['commit', '-m', 'add submodule']);
    const submodulePath = path.join(repository, 'sub');
    for (const [branch, commit] of [['other', 'right'], ['next', 'left']]) {
      if (branch === 'other') runGit(repository, ['checkout', '-b', 'other']);
      else runGit(repository, ['checkout', 'next']);
      runGit(submodulePath, ['checkout', commit]);
      runGit(repository, ['add', 'sub']);
      runGit(repository, ['commit', '-m', `move to ${commit}`]);
    }
    expect(() => runGit(repository, ['merge', 'other'])).toThrow();

    const { submodule } = await getPathDiff(repository, { path: 'sub' });
    expect(submodule).toMatchObject({
      headCommit: runGit(repository, ['rev-parse', 'HEAD:sub']).trim(),
      indexCommit: null,
      hasConflict: true,
    });
  });

  it('reports untracked files inside a submodule even though its patch is empty', async () => {
    const { repository, recorded } = createRepositoryWithSubmodule();
    fs.writeFileSync(path.join(repository, 'sub', 'scratch.txt'), 'scratch\n');

    const result = await getPathDiff(repository, { path: 'sub' });
    expect(result).toEqual({
      diff: '',
      submodule: { headCommit: recorded, indexCommit: recorded, worktreeCommit: recorded, hasTrackedChanges: false, hasUntrackedFiles: true, hasConflict: false },
    });
  });
});

// ---------------------------------------------------------------------------
// getStatus
// ---------------------------------------------------------------------------

describe('getStatus', () => {
  it('names a rename\'s source path, and only both paths read as a rename diff', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'old-name.txt'), 'alpha\nbeta\n');
    runGit(repo, ['add', 'old-name.txt']);
    runGit(repo, ['commit', '-m', 'Initial commit']);
    runGit(repo, ['mv', 'old-name.txt', 'new-name.txt']);

    const status = await getStatus(repo);
    expect(status.files).toEqual([
      { path: 'new-name.txt', index: 'R', working_dir: ' ', previousPath: 'old-name.txt' },
    ]);

    // The destination alone reads as a new file; naming both sides reads as a rename.
    expect(await getDiff(repo, { path: 'new-name.txt', staged: true })).toContain('new file mode');
    const patch = await getDiff(repo, { path: 'new-name.txt', staged: true, previousPath: 'old-name.txt' });
    expect(patch).toContain('rename from old-name.txt');
    expect(patch).toContain('rename to new-name.txt');

    const fileDiff = await getFileDiff(repo, { path: 'new-name.txt', previousPath: 'old-name.txt' });
    expect(fileDiff.original).toBe('alpha\nbeta\n');
    expect(fileDiff.modified).toBe('alpha\nbeta\n');
  });

  it('reads a staged, edited rename HEAD-to-index when staged and index-to-working-tree when not', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'notes.txt'), 'one\ntwo\nthree\nfour\n');
    runGit(repo, ['add', 'notes.txt']);
    runGit(repo, ['commit', '-m', 'Initial commit']);
    runGit(repo, ['mv', 'notes.txt', 'journal.txt']);
    fs.writeFileSync(path.join(repo, 'journal.txt'), 'one\ntwo\nthree\nfour\nstaged\n');
    runGit(repo, ['add', 'journal.txt']);
    fs.writeFileSync(path.join(repo, 'journal.txt'), 'one\ntwo\nthree\nfour\nstaged\nunstaged\n');

    const stagedVersions = await getFileDiff(repo, { path: 'journal.txt', staged: true, previousPath: 'notes.txt' });
    expect(stagedVersions.original).toBe('one\ntwo\nthree\nfour\n');
    expect(stagedVersions.modified).toBe('one\ntwo\nthree\nfour\nstaged\n');

    const unstagedVersions = await getFileDiff(repo, { path: 'journal.txt', previousPath: 'notes.txt' });
    expect(unstagedVersions.original).toBe('one\ntwo\nthree\nfour\nstaged\n');
    expect(unstagedVersions.modified).toBe('one\ntwo\nthree\nfour\nstaged\nunstaged\n');
  });

  // The Files editor shows a Windows-1252 file decoded; its change gutter compares
  // against these sides, so they decode the same way (#7936).
  it('reads both sides of a Windows-1252 file in its own encoding', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'prices.txt'), Buffer.from('Caf\xe9 3,50 \x80\r\nTea\r\n', 'latin1'));
    runGit(repo, ['add', 'prices.txt']);
    runGit(repo, ['commit', '-m', 'Initial commit']);
    fs.writeFileSync(path.join(repo, 'prices.txt'), Buffer.from('Caf\xe9 3,50 \x80\r\nTea 2,00\r\n', 'latin1'));

    const fileDiff = await getFileDiff(repo, { path: 'prices.txt' });
    expect(fileDiff.original).toBe('Café 3,50 €\nTea\n');
    expect(fileDiff.modified).toBe('Café 3,50 €\nTea 2,00\n');
  });

  it('keeps the old side of a staged rename that was edited in the working tree', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    const before = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]);
    const after = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x02]);
    fs.writeFileSync(path.join(repo, 'logo.png'), before);
    runGit(repo, ['add', 'logo.png']);
    runGit(repo, ['commit', '-m', 'Initial commit']);
    runGit(repo, ['mv', 'logo.png', 'logo-mark.png']);
    fs.writeFileSync(path.join(repo, 'logo-mark.png'), after);

    const status = await getStatus(repo);
    expect(status.files).toEqual([
      { path: 'logo-mark.png', index: 'R', working_dir: 'M', previousPath: 'logo.png' },
    ]);

    const fileDiff = await getFileDiff(repo, { path: 'logo-mark.png', previousPath: 'logo.png' });
    expect(fileDiff.original).toBe(`data:image/png;base64,${before.toString('base64')}`);
    expect(fileDiff.modified).toBe(`data:image/png;base64,${after.toString('base64')}`);
  });

  it('handles repositories without upstream tracking', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
    runGit(repo, ['add', 'README.md']);
    runGit(repo, ['commit', '-m', 'Initial commit']);

    await expect(getStatus(repo)).resolves.toMatchObject({ current: 'main' });
  });

  it.each(['OPENCHAMBER_GIT_BINARY', 'GIT_BINARY'])('runs Git through %s outside Windows', async (name) => {
    if (process.platform === 'win32' || !canRunGit()) return;

    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    const log = path.join(createTempDir(), 'calls.log');
    const wrapper = path.join(createTempDir(), 'git-wrapper');
    fs.writeFileSync(wrapper, `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\nexec git "$@"\n`, { mode: 0o755 });
    const original = process.env[name];
    process.env[name] = wrapper;
    try {
      await expect(getStatus(repo)).resolves.toMatchObject({ current: 'main' });
      expect(fs.readFileSync(log, 'utf8')).toContain('status');

      // An override that is not an executable file leaves Git to PATH.
      fs.rmSync(log);
      process.env[name] = path.join(repo, 'missing-git');
      await expect(getStatus(repo)).resolves.toMatchObject({ current: 'main' });
      expect(fs.existsSync(log)).toBe(false);
    } finally {
      if (original === undefined) delete process.env[name];
      else process.env[name] = original;
    }
  });

  it('reports a branch with no commit yet as unborn until the first commit (#4886)', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');

    await expect(getStatus(repo)).resolves.toMatchObject({ current: 'main', unborn: true });

    runGit(repo, ['add', 'README.md']);
    runGit(repo, ['commit', '-m', 'Initial commit']);

    await expect(getStatus(repo)).resolves.toMatchObject({ current: 'main', unborn: false });
    runGit(repo, ['checkout', '--detach']);
    await expect(getStatus(repo)).resolves.toMatchObject({ unborn: false });
  });

  it('never rewrites the index, so a terminal commit does not meet its lock (#2229)', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
    runGit(repo, ['add', 'README.md']);
    runGit(repo, ['commit', '-m', 'Initial commit']);
    // Same content under an older timestamp: the index entry is stale, and a
    // status that takes the optional lock rewrites the index to refresh it.
    const older = new Date(Date.now() - 60_000);
    fs.utimesSync(path.join(repo, 'README.md'), older, older);
    const indexPath = path.join(repo, '.git', 'index');
    const indexBefore = fs.readFileSync(indexPath);

    await expect(getStatus(repo)).resolves.toMatchObject({ isClean: true });

    expect(fs.readFileSync(indexPath).equals(indexBefore)).toBe(true);
  });

  it('names the base an upstream-less branch was counted against, and only then', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'trunk']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Initial commit']);
    runGit(repo, ['checkout', '-b', 'feature']);

    // No main/master or origin ref to compare with: ahead 0 proves nothing.
    await expect(getStatus(repo)).resolves.toMatchObject({ tracking: null, ahead: 0, aheadBase: null });

    runGit(repo, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    await expect(getStatus(repo)).resolves.toMatchObject({ tracking: null, ahead: 0, aheadBase: 'origin/main' });

    runGit(repo, ['commit', '--allow-empty', '-m', 'Unpublished work']);
    await expect(getStatus(repo)).resolves.toMatchObject({ tracking: null, ahead: 1, aheadBase: 'origin/main' });

    // A contributor's PR head fetched as a fork remote-tracking branch is
    // already published, though the branch tracks nothing.
    runGit(repo, ['update-ref', 'refs/remotes/pr-fork/feature', 'HEAD']);
    await expect(getStatus(repo)).resolves.toMatchObject({ tracking: null, ahead: 0, aheadBase: 'origin/main' });

    runGit(repo, ['commit', '--allow-empty', '-m', 'Work after checkout']);
    await expect(getStatus(repo)).resolves.toMatchObject({ tracking: null, ahead: 1, aheadBase: 'origin/main' });
  });

  it('counts a branch whose upstream branch is gone the way it counts a branch without an upstream', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'trunk']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Initial commit']);
    runGit(repo, ['remote', 'add', 'origin', 'https://example.invalid/repo.git']);
    runGit(repo, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    runGit(repo, ['checkout', '-q', '-b', 'feature']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Pushed work']);
    runGit(repo, ['update-ref', 'refs/remotes/origin/feature', 'HEAD']);
    runGit(repo, ['branch', '-q', '--set-upstream-to=origin/feature']);
    await expect(getStatus(repo)).resolves.toMatchObject({ tracking: 'origin/feature', ahead: 0, aheadBase: null });

    // Deleted on the remote and pruned: git reports nothing ahead of a branch that is gone.
    runGit(repo, ['commit', '--allow-empty', '-m', 'Local work']);
    runGit(repo, ['update-ref', '-d', 'refs/remotes/origin/feature']);
    await expect(getStatus(repo)).resolves.toMatchObject({ tracking: 'origin/feature', ahead: 2, aheadBase: 'origin/main' });

    // A base ref that is also a path in the worktree is still read as a ref.
    fs.mkdirSync(path.join(repo, 'origin'));
    fs.writeFileSync(path.join(repo, 'origin', 'main'), 'not a ref\n');
    await expect(getStatus(repo)).resolves.toMatchObject({ tracking: 'origin/feature', ahead: 2, aheadBase: 'origin/main' });
    fs.rmSync(path.join(repo, 'origin'), { recursive: true });

    runGit(repo, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    await expect(getStatus(repo)).resolves.toMatchObject({ tracking: 'origin/feature', ahead: 0, aheadBase: 'origin/main' });

    // With no base ref, the commits no remote branch has still count.
    runGit(repo, ['update-ref', '-d', 'refs/remotes/origin/main']);
    await expect(getStatus(repo)).resolves.toMatchObject({ tracking: 'origin/feature', ahead: 3, aheadBase: null });

    // A remote-tracking ref left pointing at a missing object does not stop the count.
    fs.mkdirSync(path.join(repo, '.git', 'refs', 'remotes', 'origin'), { recursive: true });
    fs.writeFileSync(path.join(repo, '.git', 'refs', 'remotes', 'origin', 'stale'), `${'2'.repeat(40)}\n`);
    await expect(getStatus(repo)).resolves.toMatchObject({ tracking: 'origin/feature', ahead: 3, aheadBase: null });

    // A count that fails is an error, because `ahead: 0` here would read as everything pushed.
    const brokenCommit = path.join(createTempDir(), 'commit');
    fs.writeFileSync(brokenCommit, `tree ${runGit(repo, ['rev-parse', 'HEAD^{tree}']).trim()}\nparent ${'1'.repeat(40)}\nauthor A <a@example.com> 0 +0000\ncommitter A <a@example.com> 0 +0000\n\nParent missing\n`);
    runGit(repo, ['update-ref', 'refs/heads/feature', runGit(repo, ['hash-object', '-t', 'commit', '-w', '--literally', brokenCommit]).trim()]);
    await expect(getStatus(repo)).rejects.toThrow();
  });

  it('still reports the unpushed commits of a worktree whose published branch was deleted on the remote and pruned', async () => {
    if (!canRunGit()) return;

    const { remote, repository } = createRepositoryWithRemote({ defaultBranch: 'main' });
    const linked = path.join(createTempDir(), 'feature');
    runGit(repository, ['worktree', 'add', '-q', '-b', 'feature', linked, 'origin/main']);
    runGit(linked, ['commit', '--allow-empty', '-m', 'Published work']);
    runGit(linked, ['push', '-q', '-u', 'origin', 'feature']);
    runGit(linked, ['commit', '--allow-empty', '-m', 'Unpublished work']);
    await expect(getStatus(linked)).resolves.toMatchObject({ tracking: 'origin/feature', ahead: 1 });

    // Someone deletes the branch on the remote; the next fetch prunes it here.
    runGit(remote, ['branch', '-D', 'feature']);
    runGit(linked, ['fetch', '-q', '--prune', 'origin']);
    const head = runGit(linked, ['rev-parse', 'HEAD']).trim();

    // Shift+click deletion needs `ahead: 0`; both commits are on no remote branch now.
    await expect(getStatus(linked)).resolves.toMatchObject({ tracking: 'origin/feature', ahead: 2, aheadBase: 'origin/main' });

    // Reading the status leaves the folder, the branch and its commits as they were.
    expect(fs.existsSync(linked)).toBe(true);
    expect(runGit(repository, ['rev-parse', 'refs/heads/feature']).trim()).toBe(head);
    expect(runGit(repository, ['log', '--format=%s', 'origin/main..feature']).trim().split('\n')).toEqual(['Unpublished work', 'Published work']);
  });

  it('counts an upstream-less branch from the branch it was made on, as Changes does', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Initial commit']);
    runGit(repo, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    runGit(repo, ['checkout', '-q', '-b', 'feat/form']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Feature work']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'More feature work']);
    runGit(repo, ['checkout', '-q', '-b', 'task']);
    runGit(repo, ['config', 'branch.task.gh-merge-base', 'feat/form']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Task work']);

    // The feature branch's own commits are not this branch's unpublished work.
    await expect(getStatus(repo)).resolves.toMatchObject({ current: 'task', tracking: null, ahead: 1, aheadBase: 'feat/form' });

    // A revision of its own line is no parent: the commit would be lost with the branch.
    runGit(repo, ['branch', 'scratch', 'HEAD~0']);
    runGit(repo, ['checkout', '-q', 'scratch']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Scratch work']);
    await expect(getStatus(repo)).resolves.toMatchObject({ current: 'scratch', tracking: null, ahead: 4, aheadBase: 'origin/main' });
  });

  it('falls back to a local main as the base, but never to the branch itself', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    const linked = path.join(createTempDir(), 'linked');
    runGit(repo, ['init', '-b', 'trunk']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Initial commit']);
    runGit(repo, ['branch', 'main']);
    runGit(repo, ['worktree', 'add', '-q', linked, 'main']);
    runGit(linked, ['commit', '--allow-empty', '-m', 'Only on main']);

    // No origin: `main` is measured against the branch it was made from, never against itself.
    await expect(getStatus(linked)).resolves.toMatchObject({ current: 'main', tracking: null, ahead: 1, aheadBase: 'trunk' });

    runGit(repo, ['checkout', '-q', '-b', 'feature', 'main']);
    await expect(getStatus(repo)).resolves.toMatchObject({ current: 'feature', tracking: null, ahead: 0, aheadBase: 'main' });
  });

  it('finds a merge in progress from a subdirectory and in a linked worktree, also with a git older than 2.31', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.mkdirSync(path.join(repo, 'sub'));
    fs.writeFileSync(path.join(repo, 'sub', 'file.txt'), 'base\n');
    runGit(repo, ['add', '.']);
    runGit(repo, ['commit', '-m', 'Initial commit']);
    runGit(repo, ['branch', 'feature']);
    const linked = path.join(createTempDir(), 'linked');
    runGit(repo, ['worktree', 'add', '-q', '-b', 'linked', linked, 'main']);
    const conflict = (directory, branch) => {
      fs.writeFileSync(path.join(directory, 'sub', 'file.txt'), `${branch}\n`);
      runGit(directory, ['commit', '-qam', `Change on ${branch}`]);
    };
    runGit(repo, ['checkout', '-q', 'feature']);
    conflict(repo, 'feature');
    runGit(repo, ['checkout', '-q', 'main']);
    conflict(repo, 'main');
    conflict(linked, 'linked');
    for (const directory of [repo, linked]) {
      expect(() => runGit(directory, ['merge', 'feature'])).toThrow();
    }
    const featureHead = runGit(repo, ['rev-parse', 'feature']).trim().slice(0, 7);
    const expected = [
      [repo, "Merge branch 'feature'"],
      [path.join(repo, 'sub'), "Merge branch 'feature'"],
      [linked, "Merge branch 'feature' into linked"],
      [path.join(linked, 'sub'), "Merge branch 'feature' into linked"],
    ];
    const readEach = async () => {
      for (const [directory, message] of expected) {
        await expect(getStatus(directory)).resolves.toMatchObject({ unborn: false, mergeInProgress: { head: featureHead, message } });
      }
    };
    await readEach();

    if (process.platform === 'win32') return;
    // A git without `--path-format` prints relative paths: the status falls back to separate reads.
    const oldGitDir = createTempDir();
    const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
    fs.writeFileSync(path.join(oldGitDir, 'git'), `#!/bin/sh\nfor a; do shift; [ "$a" = --path-format=absolute ] || set -- "$@" "$a"; done\nexec "${realGit}" "$@"\n`, { mode: 0o755 });
    vi.stubEnv('PATH', `${oldGitDir}${path.delimiter}${process.env.PATH}`);
    try {
      await readEach();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('rejects a non-git folder without using process.cwd()', async () => {
    if (!canRunGit()) return;

    const nonGit = createTempDir();
    const previousCwd = process.cwd();
    process.chdir(nonGit);
    try {
      await expect(getStatus(nonGit)).rejects.toThrow(/not a git repository/i);
    } finally {
      process.chdir(previousCwd);
    }
  });

  it("tells a folder Git refuses from a folder that is no repository, in Git's words", async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    const plain = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    // Git's own switch for a repository owned by someone else, as a drive
    // formatted elsewhere looks on Windows.
    const keys = ['GIT_TEST_ASSUME_DIFFERENT_OWNER', 'GIT_CONFIG_NOSYSTEM', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS'];
    const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
    const globalConfig = path.join(createTempDir(), 'empty-gitconfig');
    // Ambient trust settings can otherwise bypass Git's ownership check.
    process.env.GIT_CONFIG_NOSYSTEM = '1';
    process.env.GIT_CONFIG_GLOBAL = globalConfig;
    process.env.GIT_CONFIG_COUNT = '0';
    delete process.env.GIT_CONFIG_PARAMETERS;
    process.env.GIT_TEST_ASSUME_DIFFERENT_OWNER = '1';
    try {
      await expect(isGitRepository(repo, { failOnGitError: true })).rejects.toMatchObject({
        code: 'GIT_REPOSITORY_UNREADABLE',
        message: expect.stringContaining('safe.directory'),
      });
      await expect(isGitRepository(plain, { failOnGitError: true })).resolves.toBe(false);
      await expect(isGitRepository(path.join(plain, 'missing'), { failOnGitError: true })).resolves.toBe(false);
      // Callers that keep the best-effort probe still read a refusal as no repository.
      await expect(isGitRepository(repo)).resolves.toBe(false);
    } finally {
      for (const key of keys) {
        if (previous[key] === undefined) delete process.env[key];
        else process.env[key] = previous[key];
      }
    }
    await expect(isGitRepository(repo, { failOnGitError: true })).resolves.toBe(true);
  });

  it('reads status for a git repo when process.cwd() is elsewhere', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    const neutralCwd = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
    runGit(repo, ['add', 'README.md']);
    runGit(repo, ['commit', '-m', 'Initial commit']);

    const previousCwd = process.cwd();
    process.chdir(neutralCwd);
    try {
      await expect(getStatus(repo)).resolves.toMatchObject({ current: 'main', isClean: true });
      await expect(isGitRepository(repo)).resolves.toBe(true);
      await expect(isGitRepository(neutralCwd)).resolves.toBe(false);
    } finally {
      process.chdir(previousCwd);
    }
  });

  it('supports a folder with nested git repositories from a foreign cwd', async () => {
    if (!canRunGit()) return;

    const parent = createTempDir();
    const nested = path.join(parent, 'nested');
    const neutralCwd = createTempDir();
    fs.mkdirSync(nested, { recursive: true });

    runGit(parent, ['init', '-b', 'main']);
    runGit(parent, ['config', 'user.email', 'test@example.com']);
    runGit(parent, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(parent, 'README.md'), '# Parent\n');
    runGit(parent, ['add', 'README.md']);
    runGit(parent, ['commit', '-m', 'Parent commit']);

    runGit(nested, ['init', '-b', 'feature']);
    runGit(nested, ['config', 'user.email', 'test@example.com']);
    runGit(nested, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(nested, 'nested.txt'), 'nested\n');
    runGit(nested, ['add', 'nested.txt']);
    runGit(nested, ['commit', '-m', 'Nested commit']);

    const previousCwd = process.cwd();
    process.chdir(neutralCwd);
    try {
      await expect(getStatus(parent)).resolves.toMatchObject({ current: 'main' });
      await expect(getStatus(nested)).resolves.toMatchObject({ current: 'feature' });
      // Enumeration must continue when one path is not a repo.
      const results = await Promise.allSettled([
        getStatus(parent),
        getStatus(neutralCwd),
        getStatus(nested),
      ]);
      expect(results[0].status).toBe('fulfilled');
      expect(results[1].status).toBe('rejected');
      expect(results[1].reason?.message || String(results[1].reason)).toMatch(/not a git repository/i);
      expect(results[2].status).toBe('fulfilled');
    } finally {
      process.chdir(previousCwd);
    }
  });

  it('scopes diff stats by staged and working instead of combining a partially staged file', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    const file = 'test.txt';
    const filePath = path.join(repo, file);
    fs.writeFileSync(filePath, 'one\ntwo\nthree\n');
    runGit(repo, ['add', file]);
    runGit(repo, ['commit', '-m', 'initial']);

    // Stage one new line, then keep editing without staging another.
    fs.writeFileSync(filePath, 'one\ntwo\nthree\nstaged\n');
    runGit(repo, ['add', file]);
    fs.writeFileSync(filePath, 'one\ntwo\nthree\nstaged\nworking\n');

    const status = await getStatus(repo);

    expect(status.diffStats.staged[file]).toEqual({ insertions: 1, deletions: 0 });
    expect(status.diffStats.working[file]).toEqual({ insertions: 1, deletions: 0 });
  });

  it('scopes untracked files to working stats and staged additions to staged stats', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'tracked.txt'), 'tracked\n');
    runGit(repo, ['add', 'tracked.txt']);
    runGit(repo, ['commit', '-m', 'initial']);

    fs.writeFileSync(path.join(repo, 'untracked.txt'), 'a\nb\n');
    fs.writeFileSync(path.join(repo, 'staged.txt'), 'c\nd\ne\n');
    runGit(repo, ['add', 'staged.txt']);

    const status = await getStatus(repo);

    expect(status.diffStats.working['untracked.txt']).toEqual({ insertions: 2, deletions: 0 });
    expect(status.diffStats.staged['staged.txt']).toEqual({ insertions: 3, deletions: 0 });
    expect(status.diffStats.working['staged.txt']).toBeUndefined();
  });

  it('keys diff stats for non-ASCII paths by the same path status reports', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    const file = 'docs/中文/说明.md';
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), 'one\ntwo\n');
    runGit(repo, ['add', file]);
    runGit(repo, ['commit', '-m', 'initial']);

    // Stage one new line, then keep editing without staging another.
    fs.appendFileSync(path.join(repo, file), 'staged\n');
    runGit(repo, ['add', file]);
    fs.appendFileSync(path.join(repo, file), 'working\n');

    const status = await getStatus(repo);

    // Keys must match the path the file list reports, or the row falls back
    // to +0/-0 in the UI.
    expect(status.diffStats.staged[file]).toEqual({ insertions: 1, deletions: 0 });
    expect(status.diffStats.working[file]).toEqual({ insertions: 1, deletions: 0 });

    const light = await getStatus(repo, { mode: 'light' });
    expect(light.diffStats).toBeUndefined();
  });

  it("keys a renamed file's staged stats by its destination path", async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['config', 'diff.renames', 'true']);
    const source = 'source.md';
    const destination = 'docs/renamed.md';
    fs.writeFileSync(path.join(repo, source), 'one\ntwo\nthree\n');
    runGit(repo, ['add', source]);
    runGit(repo, ['commit', '-m', 'initial']);

    fs.mkdirSync(path.dirname(path.join(repo, destination)), { recursive: true });
    runGit(repo, ['mv', source, destination]);
    fs.appendFileSync(path.join(repo, destination), 'four\n');
    runGit(repo, ['add', destination]);

    const status = await getStatus(repo);

    expect(status.diffStats.staged[destination]).toEqual({ insertions: 1, deletions: 0 });
    expect(status.diffStats.staged[source]).toBeUndefined();
  });

  it('keys a working file whose name contains a quote character', async () => {
    if (!canRunGit()) return;
    // Windows file names cannot contain a quote character.
    if (process.platform === 'win32') return;

    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    const file = 'quo"te.txt';
    fs.writeFileSync(path.join(repo, file), 'one\n');
    runGit(repo, ['add', file]);
    runGit(repo, ['commit', '-m', 'initial']);

    fs.appendFileSync(path.join(repo, file), 'two\n');

    const status = await getStatus(repo);

    expect(status.diffStats.working[file]).toEqual({ insertions: 1, deletions: 0 });
  });

  it('starts one Git process per question a status read asks (#5481)', async () => {
    if (!canRunGit()) return;
    // The wrapper is a shell script.
    if (process.platform === 'win32') return;

    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'README.md'), 'one\n');
    runGit(repo, ['add', 'README.md']);
    runGit(repo, ['commit', '-m', 'initial']);
    runGit(repo, ['remote', 'add', 'origin', createTempDir()]);
    runGit(repo, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    runGit(repo, ['branch', '--set-upstream-to=origin/main']);
    fs.appendFileSync(path.join(repo, 'README.md'), 'two\n');

    const wrapperDirectory = createTempDir();
    const invocations = path.join(createTempDir(), 'invocations');
    const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
    fs.writeFileSync(path.join(wrapperDirectory, 'git'), `#!/bin/sh
if [ "$1" = -C ]; then cd "$2" || exit 128; shift 2; fi
echo "$*" >> "${invocations}"
exec "${realGit}" "$@"
`);
    fs.chmodSync(path.join(wrapperDirectory, 'git'), 0o755);
    vi.stubEnv('PATH', `${wrapperDirectory}${path.delimiter}${process.env.PATH || ''}`);

    let status;
    try {
      status = await getStatus(repo);
    } finally {
      vi.unstubAllEnvs();
    }

    expect(status).toMatchObject({ current: 'main', tracking: 'origin/main', mergeInProgress: null, rebaseInProgress: null });
    // `remote get-url` runs because this repository is new to the remote
    // existence cache; later reads within its window skip it.
    const commands = fs.readFileSync(invocations, 'utf8').trim().split('\n').sort();
    // The probe also answers where the merge and rebase state lives and whether HEAD resolves.
    const probe = 'rev-parse --git-dir --show-toplevel --path-format=absolute --git-path MERGE_HEAD --git-path MERGE_MSG --git-path rebase-merge --git-path rebase-apply --verify --quiet HEAD';
    // A branch level with its upstream is asked whether that remote branch still exists.
    expect(commands).toEqual([
      'diff --cached --numstat -z',
      'diff-files -M --numstat -z',
      'remote get-url -- upstream',
      probe,
      'rev-parse --verify --quiet @{upstream}^{commit}',
      'status --porcelain -b -u --null -unormal',
    ]);

    // A branch with no commit yet has nothing to count, so no base is looked for.
    const unborn = createTempDir();
    runGit(unborn, ['init', '-b', 'main']);
    fs.rmSync(invocations);
    vi.stubEnv('PATH', `${wrapperDirectory}${path.delimiter}${process.env.PATH || ''}`);
    try {
      await expect(getStatus(unborn)).resolves.toMatchObject({ current: 'main', unborn: true, aheadBase: null });
    } finally {
      vi.unstubAllEnvs();
    }
    expect(fs.readFileSync(invocations, 'utf8').trim().split('\n').sort()).toEqual([
      'diff --cached --numstat -z',
      'diff-files -M --numstat -z',
      'remote get-url -- upstream',
      probe,
      'status --porcelain -b -u --null -unormal',
    ]);
  });

  it('says a folder without a working tree cannot be read, answers it quietly, and still reads its worktrees', async () => {
    if (!canRunGit()) return;

    const source = createTempDir();
    runGit(source, ['init', '-b', 'main']);
    runGit(source, ['config', 'user.email', 'test@example.com']);
    runGit(source, ['config', 'user.name', 'Test User']);
    runGit(source, ['commit', '--allow-empty', '-m', 'init']);

    // A project folder whose git dir is its `.git` child, a `clone --bare` directory, and the `.git` folder of an ordinary repository.
    const bareRoot = path.join(createTempDir(), 'repo');
    fs.mkdirSync(bareRoot);
    runGit(source, ['clone', '--bare', source, path.join(bareRoot, '.git')]);
    const bareClone = path.join(createTempDir(), 'repo.git');
    runGit(source, ['clone', '--bare', source, bareClone]);
    const linked = path.join(createTempDir(), 'linked');
    runGit(bareClone, ['worktree', 'add', linked, 'main']);

    const routes = new Map();
    registerGitRoutes({ get: (url, handler) => routes.set(url, handler), post() {}, put() {}, delete() {} });
    const callStatusRoute = async (directory) => {
      let status = 200;
      let body;
      await routes.get('/api/git/status')({ query: { directory } }, {
        status(value) { status = value; return this; },
        json(value) { body = value; },
      });
      return { status, body };
    };

    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const directory of [bareRoot, path.join(bareRoot, '.git'), bareClone, path.join(source, '.git')]) {
        expect(await isGitRepository(directory)).toBe(true);
        await expect(getStatus(directory)).rejects.toMatchObject({ code: 'GIT_REPOSITORY_UNREADABLE', message: expect.stringContaining('no working tree') });
        expect(await callStatusRoute(directory)).toEqual({
          status: 500,
          body: { error: expect.stringContaining('no working tree'), code: 'GIT_REPOSITORY_UNREADABLE' },
        });
      }
      expect(error).not.toHaveBeenCalled();

      await expect(getStatus(linked)).resolves.toMatchObject({ current: 'main', isClean: true });
    } finally {
      error.mockRestore();
    }
  });
});

describe.runIf(canRunGit())('isExistingBranchAvailableLocally', () => {
  it('matches exact refs and never fetches a missing tracking ref, even when a local branch shares its short spelling', async () => {
    const origin = createTempDir();
    runGit(origin, ['init', '-b', 'main']);
    runGit(origin, ['config', 'user.email', 'test@example.com']);
    runGit(origin, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(origin, 'README.md'), 'initial\n');
    runGit(origin, ['add', 'README.md']);
    runGit(origin, ['commit', '-m', 'Initial commit']);
    runGit(origin, ['branch', 'topic']);
    runGit(origin, ['branch', 'fetched']);

    const repo = path.join(createTempDir(), 'clone');
    runGit(path.dirname(repo), ['clone', '--single-branch', '-b', 'main', origin, repo]);
    runGit(repo, ['fetch', 'origin', 'fetched:refs/remotes/origin/fetched']);
    // A local branch whose `git branch -a` spelling collides with the
    // missing remote-tracking ref origin/topic.
    runGit(repo, ['branch', 'remotes/origin/topic']);

    expect(await isExistingBranchAvailableLocally(repo, 'origin/topic')).toBe(false);
    expect(() => runGit(repo, ['show-ref', '--verify', 'refs/remotes/origin/topic'])).toThrow();
    expect(await isExistingBranchAvailableLocally(repo, 'origin/fetched')).toBe(true);
    expect(await isExistingBranchAvailableLocally(repo, 'main')).toBe(true);
    expect(await isExistingBranchAvailableLocally(repo, 'missing')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// worktree root resolution
// ---------------------------------------------------------------------------

describe('worktree root resolution', () => {
  it.each(['repo', 'repo space', 'repo-\u4e2d\u6587'])('uses filesystem paths returned by Git for %s', async (name) => {
    if (!canRunGit()) return;
    const parent = createTempDir();
    const repo = path.join(parent, name);
    const subdirectory = path.join(repo, 'packages', 'app');
    fs.mkdirSync(subdirectory, { recursive: true });
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'core.autocrlf', 'false']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);

    for (const directory of [repo, subdirectory]) {
      expect(await isGitRepository(directory)).toBe(true);
      expect(fs.realpathSync(await getRepositoryRoot(directory))).toBe(fs.realpathSync(repo));
      expect(fs.realpathSync((await resolveWorktreeTopLevel(directory)).root)).toBe(fs.realpathSync(repo));
      expect((await getStatus(directory)).isClean).toBe(true);
    }

    fs.writeFileSync(path.join(repo, 'README.md'), 'before\n');
    runGit(repo, ['add', 'README.md']);
    runGit(repo, ['commit', '-m', 'Initial commit']);
    fs.writeFileSync(path.join(repo, 'README.md'), 'after /c/keep-this-content\n');
    expect((await getBranches(subdirectory)).current).toBe('main');
    expect((await getStatus(repo)).files).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: 'README.md', working_dir: 'M' }),
    ]));
    expect(await getDiff(repo, { path: 'README.md' })).toContain('+after /c/keep-this-content');

    const entries = await getWorktrees(subdirectory);
    expect(entries).toHaveLength(1);
    expect(fs.realpathSync(entries[0].path)).toBe(fs.realpathSync(repo));
  });

  it('creates and queries a managed worktree using native filesystem paths', async () => {
    if (!canRunGit()) return;
    const previousDataHome = process.env.XDG_DATA_HOME;
    const parent = createTempDir();
    process.env.XDG_DATA_HOME = path.join(parent, 'data space');
    try {
      const repo = path.join(parent, 'repo space');
      fs.mkdirSync(repo);
      runGit(repo, ['init', '-b', 'main']);
      runGit(repo, ['config', 'core.autocrlf', 'false']);
      runGit(repo, ['config', 'user.email', 'test@example.com']);
      runGit(repo, ['config', 'user.name', 'Test User']);
      fs.writeFileSync(path.join(repo, 'README.md'), 'initial\n');
      runGit(repo, ['add', 'README.md']);
      runGit(repo, ['commit', '-m', 'Initial commit']);

      const created = await createWorktree(repo, {
        mode: 'new', branchName: 'feature/native-paths', worktreeName: 'native-paths',
      });
      await expect.poll(
        async () => (await getWorktreeBootstrapStatus(created.path)).status,
        { timeout: 20_000 },
      ).not.toBe('pending');
      expect(await getWorktreeBootstrapStatus(created.path)).toMatchObject({ status: 'ready', error: null });
      expect(fs.readFileSync(path.join(created.path, 'README.md'), 'utf8')).toBe('initial\n');
      expect(fs.realpathSync(await getRepositoryRoot(created.path))).toBe(fs.realpathSync(created.path));
      expect(fs.realpathSync((await resolvePrimaryWorktreeRoot(created.path)).root)).toBe(fs.realpathSync(repo));
      expect((await getStatus(created.path)).isClean).toBe(true);
      const entries = await getWorktrees(created.path);
      expect(entries.map((entry) => fs.realpathSync(entry.path)).sort()).toEqual(
        [fs.realpathSync(repo), fs.realpathSync(created.path)].sort(),
      );
      await removeWorktree(repo, { directory: created.path });
      expect(fs.existsSync(created.path)).toBe(false);
      expect(await getWorktrees(repo)).toHaveLength(1);
    } finally {
      if (previousDataHome === undefined) delete process.env.XDG_DATA_HOME;
      else process.env.XDG_DATA_HOME = previousDataHome;
    }
  });

  it('creates and removes a managed worktree from a bare repository project directory', async () => {
    if (!canRunGit()) return;
    const previousDataHome = process.env.XDG_DATA_HOME;
    const parent = createTempDir();
    process.env.XDG_DATA_HOME = path.join(parent, 'data');
    try {
      const source = path.join(parent, 'source');
      fs.mkdirSync(source);
      runGit(source, ['init', '-b', 'main']);
      runGit(source, ['config', 'user.email', 'test@example.com']);
      runGit(source, ['config', 'user.name', 'Test User']);
      fs.writeFileSync(path.join(source, 'README.md'), 'initial\n');
      runGit(source, ['add', 'README.md']);
      runGit(source, ['commit', '-m', 'Initial commit']);

      // The layout this covers: a bare git dir at <project>/.git with linked
      // worktrees as siblings, the project directory itself being bare.
      const bareRoot = path.join(parent, 'project');
      fs.mkdirSync(bareRoot);
      runGit(source, ['clone', '--bare', source, path.join(bareRoot, '.git')]);

      const created = await createWorktree(bareRoot, {
        mode: 'new', branchName: 'feature/from-bare', worktreeName: 'from-bare',
      });
      await expect.poll(
        async () => (await getWorktreeBootstrapStatus(created.path)).status,
        { timeout: 20_000 },
      ).not.toBe('pending');
      expect(await getWorktreeBootstrapStatus(created.path)).toMatchObject({ status: 'ready', error: null });
      expect(fs.readFileSync(path.join(created.path, 'README.md'), 'utf8')).toBe('initial\n');
      // The bare root lists only real checkouts: the created worktree, not itself.
      const entries = await getWorktrees(bareRoot);
      expect(entries.map((entry) => fs.realpathSync(entry.path))).toEqual([fs.realpathSync(created.path)]);
      await removeWorktree(bareRoot, { directory: created.path });
      expect(fs.existsSync(created.path)).toBe(false);
      expect(await getWorktrees(bareRoot)).toHaveLength(0);
    } finally {
      if (previousDataHome === undefined) delete process.env.XDG_DATA_HOME;
      else process.env.XDG_DATA_HOME = previousDataHome;
    }
  });

  it('resolves the git toplevel for a repository subdirectory', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    const subdirectory = path.join(repo, 'packages', 'app');
    runGit(repo, ['init', '-b', 'main']);
    fs.mkdirSync(subdirectory, { recursive: true });

    const resolved = await resolveWorktreeTopLevel(subdirectory);
    expect(fs.realpathSync(resolved.root)).toBe(fs.realpathSync(repo));
    expect(resolved.prefix).toBe('packages/app');
    expect((await resolveWorktreeTopLevel(repo)).prefix).toBe('');
  });

  it('answers without a prefix when git cannot read the directory, so a failure is not "at the root"', async () => {
    if (!canRunGit()) return;

    const missing = path.join(createTempDir(), 'does-not-exist');
    const resolved = await resolveWorktreeTopLevel(missing);
    expect(resolved.root).toBe(missing);
    expect(resolved).not.toHaveProperty('prefix');
  });

  it('resolves the primary worktree root from a linked worktree', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    const worktree = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
    runGit(repo, ['add', 'README.md']);
    runGit(repo, ['commit', '-m', 'Initial commit']);
    fs.rmSync(worktree, { recursive: true, force: true });
    runGit(repo, ['worktree', 'add', '-b', 'feature/test', worktree, 'HEAD']);

    expect(fs.realpathSync((await resolvePrimaryWorktreeRoot(worktree)).root)).toBe(fs.realpathSync(repo));
  });

  it('counts a folder as a linked worktree only inside a linked worktree, also through a symlink', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    const worktree = createTempDir();
    const link = path.join(createTempDir(), 'link');
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.mkdirSync(path.join(repo, 'apps', 'web'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'apps', 'web', 'README.md'), '# Web\n');
    runGit(repo, ['add', '.']);
    runGit(repo, ['commit', '-m', 'Initial commit']);
    fs.rmSync(worktree, { recursive: true, force: true });
    runGit(repo, ['worktree', 'add', '-b', 'feature/test', worktree, 'HEAD']);
    fs.symlinkSync(repo, link, process.platform === 'win32' ? 'junction' : 'dir');

    await expect(isLinkedWorktree(repo)).resolves.toBe(false);
    await expect(isLinkedWorktree(path.join(repo, 'apps', 'web'))).resolves.toBe(false);
    await expect(isLinkedWorktree(path.join(link, 'apps', 'web'))).resolves.toBe(false);
    await expect(isLinkedWorktree(worktree)).resolves.toBe(true);
    await expect(isLinkedWorktree(path.join(worktree, 'apps', 'web'))).resolves.toBe(true);
    // Spelled by hand: path.join would fold the `missing/..` away.
    await expect(isLinkedWorktree([path.dirname(worktree), 'missing', '..', path.basename(worktree)].join(path.sep))).resolves.toBe(true);
    await expect(isLinkedWorktree(createTempDir())).resolves.toBe(false);
  });

  it.skipIf(process.platform === 'win32')('keeps a checkout path holding a newline whole', async () => {
    if (!canRunGit()) return;

    const repo = path.join(createTempDir(), 'mono\nrepo');
    const worktree = path.join(createTempDir(), 'mono\nfix');
    fs.mkdirSync(repo);
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'README.md'), '# Mono\n');
    runGit(repo, ['add', '.']);
    runGit(repo, ['commit', '-m', 'Initial commit']);
    runGit(repo, ['worktree', 'add', '-b', 'fix', worktree, 'HEAD']);

    await expect(isLinkedWorktree(repo)).resolves.toBe(false);
    await expect(isLinkedWorktree(worktree)).resolves.toBe(true);
  });
});

describe.runIf(canRunGit())('isPatchEquivalentOfHead', () => {
  it('finds a rebased commit patch in HEAD history', async () => {
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'file.txt'), 'base\n');
    runGit(repo, ['add', 'file.txt']);
    runGit(repo, ['commit', '-m', 'base']);
    const root = runGit(repo, ['rev-parse', 'HEAD']).trim();
    runGit(repo, ['checkout', '-b', 'feature']);
    fs.appendFileSync(path.join(repo, 'file.txt'), 'feature\n');
    runGit(repo, ['commit', '-am', 'feature change']);
    const original = runGit(repo, ['rev-parse', 'HEAD']).trim();
    runGit(repo, ['tag', 'before-rebase', original]);
    runGit(repo, ['checkout', 'main']);
    fs.writeFileSync(path.join(repo, 'main.txt'), 'main\n');
    runGit(repo, ['add', 'main.txt']);
    runGit(repo, ['commit', '-m', 'main change']);
    runGit(repo, ['checkout', 'feature']);
    runGit(repo, ['rebase', 'main']);

    await expect(isPatchEquivalentOfHead(repo, original)).resolves.toBe(true);
    await expect(isPatchEquivalentOfHead(repo, root)).resolves.toBe(false);
  });

  it('rejects an unrelated commit with a different patch', async () => {
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'base']);
    runGit(repo, ['checkout', '-b', 'old-feature']);
    fs.writeFileSync(path.join(repo, 'old.txt'), 'old\n');
    runGit(repo, ['add', 'old.txt']);
    runGit(repo, ['commit', '-m', 'old change']);
    const oldCommit = runGit(repo, ['rev-parse', 'HEAD']).trim();
    runGit(repo, ['commit', '--allow-empty', '-m', 'empty change']);
    const emptyCommit = runGit(repo, ['rev-parse', 'HEAD']).trim();
    runGit(repo, ['checkout', 'main']);
    fs.writeFileSync(path.join(repo, 'new.txt'), 'new\n');
    runGit(repo, ['add', 'new.txt']);
    runGit(repo, ['commit', '-m', 'new change']);

    await expect(isPatchEquivalentOfHead(repo, oldCommit)).resolves.toBe(false);
    await expect(isPatchEquivalentOfHead(repo, emptyCommit)).resolves.toBe(false);
    await expect(isPatchEquivalentOfHead(repo, 'missing')).resolves.toBe(false);
  });
});

// ---------------------------------------------------------------------------
// getWorktrees
// ---------------------------------------------------------------------------

describe('getWorktrees', () => {
  if (!canRunGit()) {
    it.skip('git binary not available', () => {});
    return;
  }

  const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

  afterEach(() => {
    warnSpy.mockClear();
  });

  afterAll(() => {
    warnSpy.mockRestore();
  });

  it('returns an empty list for a non-git directory without warning, even with localized Git and tracing', async () => {
    const nonGit = createTempDir();
    if (process.platform !== 'win32') {
      // Exercise translated Git diagnostics even on machines without the locale installed.
      const wrapper = path.join(createTempDir(), 'git-wrapper');
      fs.writeFileSync(wrapper, `#!/bin/sh
if [ "$LC_ALL" = C ]; then exec git "$@"; fi
printf '%s\n' 'Schwerwiegend: Kein Git-Repository (oder irgendeines der Elternverzeichnisse): .git' >&2
exit 128
`, { mode: 0o755 });
      vi.stubEnv('GIT_BINARY', wrapper);
      vi.stubEnv('LC_ALL', 'de_DE.UTF-8');
    }
    for (const flag of ['GIT_TRACE', 'GIT_TRACE2', 'GIT_TRACE2_EVENT', 'GIT_TRACE2_PERF']) vi.stubEnv(flag, '1');

    try {
      await expect(getWorktrees(nonGit)).resolves.toEqual([]);
    } finally {
      vi.unstubAllEnvs();
    }
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('returns an empty list for a non-git directory when Git warns before its diagnostic', async () => {
    const nonGit = createTempDir();
    vi.stubEnv('GIT_CONFIG_GLOBAL', createTempDir());
    vi.stubEnv('GIT_TRACE_PERFORMANCE', 'bogus');
    try {
      await expect(getWorktrees(nonGit)).resolves.toEqual([]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('rejects a checkout whose gitfile points at a missing repository', async () => {
    const checkout = createTempDir();
    const targets = ['missing'];
    if (process.platform !== 'win32') targets.push('missing\nfatal: not a git repository (or any of the parent directories): .git');
    vi.stubEnv('LC_ALL', 'C');
    try {
      for (const target of targets) {
        fs.writeFileSync(path.join(checkout, '.git'), `gitdir: ${target}\n`);
        await expect(getWorktrees(checkout)).rejects.toMatchObject({ code: 'GIT_REPOSITORY_UNREADABLE' });
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('returns the worktrees for a real git repository', async () => {
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
    runGit(repo, ['add', 'README.md']);
    runGit(repo, ['commit', '-m', 'init']);

    const result = await getWorktrees(repo);

    expect(Array.isArray(result)).toBe(true);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('lists linked checkouts when the primary checkout is the home directory', async () => {
    const { tmpDir: repo } = await createTempRepo();
    const linked = path.join(createTempDir(), 'linked');
    runGit(repo, ['commit', '--allow-empty', '-m', 'init']);
    runGit(repo, ['worktree', 'add', '-b', 'linked', linked]);

    vi.stubEnv(process.platform === 'win32' ? 'USERPROFILE' : 'HOME', repo);
    try {
      expect((await getWorktrees(repo)).map((entry) => fs.realpathSync(entry.path))).toEqual([
        fs.realpathSync(repo), fs.realpathSync(linked),
      ]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('lists the linked worktrees of a bare repository used as the project directory', async () => {
    if (!canRunGit()) return;

    const source = createTempDir();
    runGit(source, ['init', '-b', 'main']);
    runGit(source, ['config', 'user.email', 'test@example.com']);
    runGit(source, ['config', 'user.name', 'Test User']);
    runGit(source, ['commit', '--allow-empty', '-m', 'init']);

    // Two bare layouts in the wild: a `clone --bare` directory whose git dir
    // is the directory itself, and one whose git dir is a `.git` child.
    const bareRoots = [path.join(createTempDir(), 'repo.git'), path.join(createTempDir(), 'repo')];
    if (process.platform !== 'win32') bareRoots.push(path.join(createTempDir(), 'repo\nname.git'));
    for (const bareRoot of bareRoots) {
      const gitDir = bareRoot.endsWith('.git') ? bareRoot : path.join(bareRoot, '.git');
      fs.mkdirSync(path.dirname(gitDir), { recursive: true });
      runGit(source, ['clone', '--bare', source, gitDir]);
      const linked = path.join(createTempDir(), 'linked');
      runGit(gitDir, ['worktree', 'add', linked, 'main']);

      for (const directory of [bareRoot, gitDir, linked]) {
        expect(await isGitRepository(directory)).toBe(true);
        const entries = await getWorktrees(directory);
        // The bare repository lists itself as a worktree; it has no working
        // tree, so only the linked checkout is a worktree anyone can open.
        expect(entries.map((entry) => fs.realpathSync(entry.path))).toEqual([fs.realpathSync(linked)]);
        expect(entries[0].branch).toBe('main');
      }
    }
    expect(warnSpy).not.toHaveBeenCalled();
  });
  it('notifies subscribers only when another git process changes the worktree set', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'init']);
    const worktreePath = path.join(createTempDir(), 'feature');

    const events = [];
    const unsubscribe = subscribeWorktreeTopologyChanges((event) => events.push(event));
    try {
      await observeWorktreeTopology(repo);
      await observeWorktreeTopology(repo);
      expect(events).toHaveLength(0);

      runGit(repo, ['worktree', 'add', worktreePath, '-b', 'feature']);
      await observeWorktreeTopology(worktreePath);
      expect(events).toHaveLength(1);
      expect(events[0].directories).toEqual(expect.arrayContaining([repo, worktreePath]));

      await observeWorktreeTopology(repo);
      expect(events).toHaveLength(1);

      // Renaming the checked-out branch from a terminal (as an agent does
      // for a generated name) shows up too.
      runGit(worktreePath, ['branch', '-m', 'feature', 'fix/login-timeout']);
      await observeWorktreeTopology(repo);
      expect(events).toHaveLength(2);

      runGit(repo, ['worktree', 'remove', worktreePath]);
      await observeWorktreeTopology(repo);
      expect(events).toHaveLength(3);
    } finally {
      unsubscribe();
    }
  });

  it('renames a worktree branch, tells subscribers, and names the worktree that holds a taken name', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'init']);
    const first = path.join(createTempDir(), 'first');
    const second = path.join(createTempDir(), 'second');
    runGit(repo, ['worktree', 'add', first, '-b', 'feature-one']);
    runGit(repo, ['worktree', 'add', second, '-b', 'feature-two']);
    runGit(repo, ['branch', 'parked']);

    const events = [];
    const unsubscribe = subscribeWorktreeTopologyChanges((event) => events.push(event));
    try {
      await expect(renameBranch(first, 'feature-one', 'feature-two'))
        .rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining(second) });
      await expect(renameBranch(first, 'feature-one', 'parked'))
        .rejects.toMatchObject({ statusCode: 409, message: 'A branch named parked already exists' });
      expect(events).toHaveLength(0);

      await renameBranch(first, 'feature-one', 'login-form');
      expect(runGit(first, ['branch', '--show-current']).trim()).toBe('login-form');
      expect(events).toHaveLength(1);
    } finally {
      unsubscribe();
    }
  });

  it('publishes worktrees this server creates and removes', async () => {
    if (!canRunGit()) return;

    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    process.env.XDG_DATA_HOME = createTempDir();
    const events = [];
    const unsubscribe = subscribeWorktreeTopologyChanges((event) => events.push(event));
    try {
      const repo = createTempDir();
      runGit(repo, ['init', '-b', 'main']);
      runGit(repo, ['config', 'user.email', 'test@example.com']);
      runGit(repo, ['config', 'user.name', 'Test User']);
      runGit(repo, ['commit', '--allow-empty', '-m', 'init']);
      await observeWorktreeTopology(repo);

      const created = await createWorktree(repo, {
        mode: 'new',
        worktreeName: 'published',
        branchName: 'openchamber/published',
      });
      expect(events).toHaveLength(1);
      expect(events[0].directories).toContain(repo);

      // The publish refreshed the baseline, so the next observation is quiet.
      await observeWorktreeTopology(repo);
      expect(events).toHaveLength(1);

      await removeWorktree(repo, { directory: created.path });
      expect(events).toHaveLength(2);
    } finally {
      unsubscribe();
      if (previousXdgDataHome === undefined) {
        delete process.env.XDG_DATA_HOME;
      } else {
        process.env.XDG_DATA_HOME = previousXdgDataHome;
      }
    }
  });

  it('flags a worktree whose directory was deleted outside git as prunable', async () => {
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'init']);
    const worktreePath = path.join(createTempDir(), 'feature');
    runGit(repo, ['worktree', 'add', worktreePath, '-b', 'feature']);

    const before = await getWorktrees(repo);
    expect(before.find((entry) => entry.branch === 'feature')).toMatchObject({ prunable: false });

    fs.rmSync(worktreePath, { recursive: true, force: true });

    const after = await getWorktrees(repo);
    expect(after.find((entry) => entry.branch === 'feature')).toMatchObject({ path: expect.any(String), prunable: true });
    expect(after.find((entry) => entry.branch === 'main')).toMatchObject({ prunable: false });
  });
});

// ---------------------------------------------------------------------------
// createWorktree
// ---------------------------------------------------------------------------

describe('createWorktree', () => {
  it('reports the failed attempt after fast creation rolls back its empty directory', async () => {
    if (!canRunGit()) return;
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Initial commit']);
    runGit(repo, ['branch', 'team/stable']);
    const previousDataHome = process.env.XDG_DATA_HOME;
    process.env.XDG_DATA_HOME = createTempDir();
    const bootstrapStore = createWorktreeBootstrapStore({ filePath: path.join(createTempDir(), 'bootstrap.json') });
    try {
      const created = await createWorktree(repo, {
        mode: 'new', branchName: 'team/stable/feature', worktreeName: 'failed-ref', returnAfterDirectoryCreated: true,
      }, { bootstrapStore });
      // Git refuses the nested branch name; the rollback finishes before the first poll.
      await waitForActiveWorktreeBootstrap(created.path);

      expect(fs.existsSync(created.path)).toBe(false);
      // The rollback itself releases the durable record and its capacity.
      await expect(bootstrapStore.read(created.path)).resolves.toBeNull();
      // The attempt's watcher and waiters still read the failure, on every poll.
      for (let poll = 0; poll < 2; poll += 1) {
        await expect(getWorktreeBootstrapStatus(created.path, { bootstrapStore }))
          .resolves.toMatchObject({ status: 'failed', phase: 'directory-created' });
      }
      await expect(getWorktreeBootstrapGateStatus(created.path, { bootstrapStore }))
        .resolves.toMatchObject({ status: 'failed' });
    } finally {
      if (previousDataHome === undefined) delete process.env.XDG_DATA_HOME;
      else process.env.XDG_DATA_HOME = previousDataHome;
    }
  });

  it('keeps the rolled-back failure across a store read that fails once', async () => {
    if (!canRunGit()) return;
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Initial commit']);
    runGit(repo, ['branch', 'team/stable']);
    const previousDataHome = process.env.XDG_DATA_HOME;
    process.env.XDG_DATA_HOME = createTempDir();
    const store = createWorktreeBootstrapStore({ filePath: path.join(createTempDir(), 'bootstrap.json') });
    let failNextRead = false;
    const bootstrapStore = {
      ...store,
      read: async (directory) => {
        if (failNextRead) {
          failNextRead = false;
          throw Object.assign(new Error('Busy'), { code: 'EBUSY' });
        }
        return store.read(directory);
      },
    };
    try {
      const created = await createWorktree(repo, {
        mode: 'new', branchName: 'team/stable/feature', worktreeName: 'failed-ref-read', returnAfterDirectoryCreated: true,
      }, { bootstrapStore });
      await waitForActiveWorktreeBootstrap(created.path);
      expect(fs.existsSync(created.path)).toBe(false);

      const first = await getWorktreeBootstrapStatus(created.path, { bootstrapStore });
      expect(first).toMatchObject({ status: 'failed', phase: 'directory-created' });
      failNextRead = true;
      await expect(getWorktreeBootstrapStatus(created.path, { bootstrapStore }))
        .resolves.toBe(first);
      await expect(getWorktreeBootstrapStatus(created.path, { bootstrapStore }))
        .resolves.toMatchObject({ status: 'failed', errorCode: first.errorCode, error: first.error });
      await expect(getWorktreeBootstrapGateStatus(created.path, { bootstrapStore }))
        .resolves.toMatchObject({ status: 'failed', errorCode: first.errorCode });
    } finally {
      if (previousDataHome === undefined) delete process.env.XDG_DATA_HOME;
      else process.env.XDG_DATA_HOME = previousDataHome;
    }
  });

  it('still reports the failed attempt when rollback cannot release its record', async () => {
    if (!canRunGit()) return;
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Initial commit']);
    runGit(repo, ['branch', 'team/stable']);
    const previousDataHome = process.env.XDG_DATA_HOME;
    process.env.XDG_DATA_HOME = createTempDir();
    const store = createWorktreeBootstrapStore({ filePath: path.join(createTempDir(), 'bootstrap.json') });
    const bootstrapStore = {
      ...store,
      remove: async () => { throw Object.assign(new Error('Busy'), { code: 'EBUSY' }); },
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const created = await createWorktree(repo, {
        mode: 'new', branchName: 'team/stable/feature', worktreeName: 'failed-ref-kept', returnAfterDirectoryCreated: true,
      }, { bootstrapStore });
      await waitForActiveWorktreeBootstrap(created.path);

      expect(fs.existsSync(created.path)).toBe(false);
      await expect(store.read(created.path)).resolves.toMatchObject({ status: 'failed' });
      await expect(getWorktreeBootstrapStatus(created.path, { bootstrapStore }))
        .resolves.toMatchObject({ status: 'failed', phase: 'directory-created' });
    } finally {
      warn.mockRestore();
      if (previousDataHome === undefined) delete process.env.XDG_DATA_HOME;
      else process.env.XDG_DATA_HOME = previousDataHome;
    }
  });

  // A directory this server never bootstrapped is not being populated. Reading
  // it as failed refused every ordinary repository once the OpenCode proxy
  // started gating on this status.
  it('reads a directory with no bootstrap record as ready', async () => {
    const directory = path.join(createTempDir(), 'missing-worktree');

    await expect(getWorktreeBootstrapStatus(directory)).resolves.toMatchObject({
      status: 'ready',
      phase: 'setup-ready',
    });
  });

  it('still inspects a record left pending with no live bootstrap into a repair blocker', async () => {
    const directory = path.join(createTempDir(), 'crashed-worktree');
    const bootstrapStore = {
      read: vi.fn(async () => ({ status: 'pending', phase: 'directory-created', error: null, updatedAt: 1 })),
      write: vi.fn(async (_directory, state) => state),
    };

    await expect(getWorktreeBootstrapStatus(directory, { bootstrapStore })).resolves.toMatchObject({
      status: 'failed',
      errorCode: 'OUTCOME_UNKNOWN',
      error: expect.stringContaining('repair'),
    });
    expect(bootstrapStore.write).toHaveBeenCalledOnce();
  });

  it('fails closed when the bootstrap store cannot be read', async () => {
    const directory = path.join(createTempDir(), 'unreadable-store');
    const bootstrapStore = {
      read: vi.fn(async () => { throw new Error('store unreadable'); }),
      write: vi.fn(),
    };

    await expect(getWorktreeBootstrapStatus(directory, { bootstrapStore })).resolves.toMatchObject({
      status: 'failed',
      errorCode: 'OUTCOME_UNKNOWN',
    });
  });

  it('reports directory, Git, and setup bootstrap phases while preserving legacy status', async () => {
    if (!canRunGit()) return;

    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    const dataHome = createTempDir();
    const setupMarker = path.join(dataHome, 'setup-started');
    const setupScript = path.join(dataHome, 'setup-phase.cjs');
    process.env.XDG_DATA_HOME = dataHome;

    fs.writeFileSync(
      setupScript,
      `require('node:fs').writeFileSync(${JSON.stringify(setupMarker)}, 'started'); setTimeout(() => {}, 1000);\n`,
    );

    try {
      const repo = createTempDir();
      runGit(repo, ['init', '-b', 'main']);
      runGit(repo, ['config', 'user.email', 'test@example.com']);
      runGit(repo, ['config', 'user.name', 'Test User']);
      fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
      runGit(repo, ['add', 'README.md']);
      runGit(repo, ['commit', '-m', 'Initial commit']);

      const created = await createWorktree(repo, {
        mode: 'new',
        branchName: 'feature/bootstrap-phases',
        worktreeName: 'bootstrap-phases',
        returnAfterDirectoryCreated: true,
        startCommand: `${JSON.stringify(process.execPath)} ${JSON.stringify(setupScript)}`,
      });

      expect(created.bootstrapStatus).toMatchObject({
        status: 'pending',
        phase: 'directory-created',
        error: null,
      });

      await expect.poll(() => fs.existsSync(setupMarker), { timeout: 5_000 }).toBe(true);
      await expect(getWorktreeBootstrapStatus(created.path)).resolves.toMatchObject({
        status: 'pending',
        phase: 'git-ready',
        error: null,
      });

      await waitForActiveWorktreeBootstrap(created.path);
      await expect(getWorktreeBootstrapStatus(created.path)).resolves.toMatchObject({
        status: 'ready',
        phase: 'setup-ready',
        error: null,
      });
    } finally {
      if (previousXdgDataHome === undefined) {
        delete process.env.XDG_DATA_HOME;
      } else {
        process.env.XDG_DATA_HOME = previousXdgDataHome;
      }
    }
  });

  it('runs the start command OpenCode keeps for the project in the new worktree', async () => {
    if (!canRunGit()) return;

    // The project is a subfolder of the repository: the read goes to that
    // folder, which OpenCode already serves, and the command runs at the root
    // of the new worktree.
    const repo = createTempDir();
    const projectFolder = path.join(repo, 'app');
    fs.mkdirSync(projectFolder);
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(projectFolder, 'README.md'), '# Test\n');
    runGit(repo, ['add', 'app/README.md']);
    runGit(repo, ['commit', '-m', 'Initial commit']);

    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    process.env.XDG_DATA_HOME = createTempDir();
    const askedFor = [];
    const markerScript = path.join(createTempDir(), 'project-start.cjs');
    fs.writeFileSync(markerScript, "require('node:fs').writeFileSync('START_RAN', process.cwd());\n");
    configureProjectStartCommandSource({
      read: async (directory) => {
        askedFor.push(directory);
        return `${JSON.stringify(process.execPath)} ${JSON.stringify(markerScript)}`;
      },
    });

    try {
      const created = await createWorktree(projectFolder, {
        mode: 'new',
        branchName: 'feature/project-start',
        worktreeName: 'project-start',
        returnAfterDirectoryCreated: true,
      });

      await expect.poll(
        async () => (await getWorktreeBootstrapStatus(created.path)).phase,
        { timeout: 5_000 },
      ).toBe('setup-ready');
      expect(fs.readFileSync(path.join(created.path, 'START_RAN'), 'utf8')).toBe(fs.realpathSync(created.path));
      expect(askedFor.map((directory) => fs.realpathSync(directory))).toEqual([fs.realpathSync(projectFolder)]);
    } finally {
      configureProjectStartCommandSource(null);
      if (previousXdgDataHome === undefined) delete process.env.XDG_DATA_HOME;
      else process.env.XDG_DATA_HOME = previousXdgDataHome;
    }
  });

  describe('with a project create command', () => {
    let previousXdgDataHome;
    beforeEach(() => {
      previousXdgDataHome = process.env.XDG_DATA_HOME;
      process.env.XDG_DATA_HOME = createTempDir();
    });
    afterEach(() => {
      if (previousXdgDataHome === undefined) delete process.env.XDG_DATA_HOME;
      else process.env.XDG_DATA_HOME = previousXdgDataHome;
    });

    const createRepo = () => {
      const repo = createTempDir();
      runGit(repo, ['init', '-b', 'main']);
      runGit(repo, ['config', 'user.email', 'test@example.com']);
      runGit(repo, ['config', 'user.name', 'Test User']);
      fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
      runGit(repo, ['add', 'README.md']);
      runGit(repo, ['commit', '-m', 'Initial commit']);
      return repo;
    };
    const branchExists = (repo, branch) => {
      try {
        runGit(repo, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`]);
        return true;
      } catch {
        return false;
      }
    };

    it('adopts a locked worktree a copy-on-write tool keeps in its store behind a symlink, and removes it', async () => {
      if (!canRunGit() || process.platform === 'win32') return;
      const repo = createRepo();
      const store = fs.realpathSync(createTempDir());
      // What such a tool does: the checkout lives in its store, locked, and the
      // path that was asked for is a symlink to it.
      const createCommand = `target="${store}/$(basename "$WORKTREE_PATH")" && git worktree add "$target" "$WORKTREE_BRANCH" && git worktree lock "$target" && ln -s "$target" "$WORKTREE_PATH"`;

      const created = await createWorktree(repo, {
        mode: 'new',
        branchName: 'feature/cow',
        worktreeName: 'cow',
        returnAfterDirectoryCreated: true,
        createCommand,
        startCommand: 'echo setup > SETUP_RAN',
      });

      // The request waited for the command and answers with the real checkout.
      expect(created.path).toBe(path.join(store, 'cow'));
      expect(created.branch).toBe('feature/cow');
      expect(created.head).toBe(runGit(repo, ['rev-parse', 'main']).trim());
      await waitForActiveWorktreeBootstrap(created.path);
      await expect(getWorktreeBootstrapStatus(created.path)).resolves.toMatchObject({ status: 'ready', phase: 'setup-ready' });
      expect(fs.readFileSync(path.join(created.path, 'SETUP_RAN'), 'utf8')).toBe('setup\n');
      expect(fs.readFileSync(path.join(created.path, 'README.md'), 'utf8')).toBe('# Test\n');
      const worktreeRoot = path.join(process.env.XDG_DATA_HOME, 'opencode', 'worktree');
      const link = path.join(worktreeRoot, fs.readdirSync(worktreeRoot)[0], 'cow');
      expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);

      const checkedRemoval = { directory: created.path, deleteLocalBranch: true, keepUncommittedChanges: true };
      await expect(removeWorktree(repo, checkedRemoval)).rejects.toThrow();
      expect(runGit(repo, ['worktree', 'list', '--porcelain'])).toContain('locked');
      expect(fs.readFileSync(path.join(created.path, 'SETUP_RAN'), 'utf8')).toBe('setup\n');
      fs.unlinkSync(path.join(created.path, 'SETUP_RAN'));
      await removeWorktree(repo, checkedRemoval);
      expect(fs.existsSync(created.path)).toBe(false);
      expect(branchExists(repo, 'feature/cow')).toBe(false);
      // The tool's link goes with the worktree, so the name is free again.
      expect(() => fs.lstatSync(link)).toThrow();
    });

    it('preserves a replacement lock on a worktree created by a command', async () => {
      if (!canRunGit() || process.platform === 'win32') return;
      const repo = createRepo();
      const created = await createWorktree(repo, {
        mode: 'new', branchName: 'replacement-lock', worktreeName: 'replacement-lock',
        createCommand: 'git worktree add "$WORKTREE_PATH" "$WORKTREE_BRANCH" && git worktree lock "$WORKTREE_PATH"',
      });
      runGit(repo, ['worktree', 'unlock', created.path]);
      runGit(repo, ['worktree', 'lock', '--reason', 'someone else', created.path]);
      await expect(removeWorktree(repo, { directory: created.path })).rejects.toThrow();
      expect(runGit(repo, ['worktree', 'list', '--porcelain'])).toContain('locked someone else');
    });

    it('checks out an existing branch through the command', async () => {
      if (!canRunGit()) return;
      const repo = createRepo();
      runGit(repo, ['branch', 'feature/kept']);

      const created = await createWorktree(repo, {
        mode: 'existing',
        existingBranch: 'feature/kept',
        worktreeName: 'kept',
        createCommand: 'git worktree add "$WORKTREE_PATH" "$WORKTREE_BRANCH"',
      });

      expect(created.branch).toBe('feature/kept');
      expect(runGit(created.path, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()).toBe('feature/kept');
      await waitForActiveWorktreeBootstrap(created.path);
      await expect(getWorktreeBootstrapStatus(created.path)).resolves.toMatchObject({ status: 'ready' });
    });

    it('fails with the command output and drops the branch it made when the command fails', async () => {
      if (!canRunGit()) return;
      const repo = createRepo();

      const failure = await createWorktree(repo, {
        mode: 'new',
        branchName: 'feature/failed-cow',
        worktreeName: 'failed-cow',
        returnAfterDirectoryCreated: true,
        createCommand: 'echo "source checkout is dirty" >&2; exit 3',
      }).catch((error) => error);

      expect(failure).toBeInstanceOf(Error);
      expect(failure.code).toBe('WORKTREE_CREATE_COMMAND_FAILED');
      // The tool's own words, without the command the user wrote repeated.
      expect(failure.message).toBe('Worktree create command failed: source checkout is dirty');
      expect(branchExists(repo, 'feature/failed-cow')).toBe(false);
    });

    it('keeps a local branch it did not make when making the branch fails', async () => {
      if (!canRunGit()) return;
      const remote = createTempDir();
      runGit(remote, ['init', '--bare', '-b', 'main']);
      const repo = createRepo();
      runGit(repo, ['remote', 'add', 'origin', remote]);
      runGit(repo, ['push', '-q', 'origin', 'main:topic']);
      runGit(repo, ['fetch', '-q', 'origin']);
      // A local branch of the same name that is not checked out anywhere.
      fs.writeFileSync(path.join(repo, 'local.txt'), 'local\n');
      runGit(repo, ['add', 'local.txt']);
      runGit(repo, ['commit', '-qm', 'local work']);
      runGit(repo, ['branch', 'topic']);
      runGit(repo, ['reset', '-q', '--hard', 'HEAD~1']);
      const localTip = runGit(repo, ['rev-parse', 'topic']).trim();

      const failure = await createWorktree(repo, {
        mode: 'existing',
        existingBranch: 'origin/topic',
        worktreeName: 'topic',
        createCommand: 'git worktree add "$WORKTREE_PATH" "$WORKTREE_BRANCH"',
      }).catch((error) => error);

      expect(failure).toBeInstanceOf(Error);
      expect(runGit(repo, ['rev-parse', 'topic']).trim()).toBe(localTip);
    });

    it('keeps a worktree the failed command made and locked removable', async () => {
      if (!canRunGit()) return;
      const repo = createRepo();

      const failure = await createWorktree(repo, {
        mode: 'new',
        branchName: 'feature/half',
        worktreeName: 'half',
        createCommand: 'git worktree add "$WORKTREE_PATH" "$WORKTREE_BRANCH" && git worktree lock "$WORKTREE_PATH" && exit 3',
      }).catch((error) => error);
      expect(failure.code).toBe('WORKTREE_CREATE_COMMAND_FAILED');

      const half = (await getWorktrees(repo)).find((entry) => entry.branch === 'feature/half');
      expect(half).toBeDefined();
      await removeWorktree(repo, { directory: half.path, deleteLocalBranch: true });
      expect(fs.existsSync(half.path)).toBe(false);
      expect(branchExists(repo, 'feature/half')).toBe(false);
    });

    it('fails when the command leaves no worktree at the path', async () => {
      if (!canRunGit()) return;
      const repo = createRepo();

      const failure = await createWorktree(repo, {
        mode: 'new',
        branchName: 'feature/nothing',
        worktreeName: 'nothing',
        createCommand: 'true',
      }).catch((error) => error);

      expect(failure.code).toBe('WORKTREE_CREATE_COMMAND_FAILED');
      expect(failure.message).toContain('no worktree of this repository');
      expect(branchExists(repo, 'feature/nothing')).toBe(false);
    });
  });

  it('does not report Git-ready when checkout hydration is incomplete', async () => {
    if (!canRunGit()) return;
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
    runGit(repo, ['add', 'README.md']);
    runGit(repo, ['commit', '-m', 'Initial commit']);
    const hydration = {
      status: 'authorization-required',
      submodules: [{
        path: 'vendor/private', status: 'authorization-required',
        error: { code: 'AUTHENTICATION_REQUIRED', message: 'Explicit grant required' },
      }],
      lfs: [{ path: '.', status: 'not-needed' }],
    };
    const hydrateCheckout = vi.fn(async () => hydration);
    const bootstrapStore = createWorktreeBootstrapStore({
      filePath: path.join(createTempDir(), 'bootstrap.json'),
    });
    const created = await createWorktree(repo, {
      mode: 'new', branchName: 'feature/hydration-failure', worktreeName: 'hydration-failure',
      returnAfterDirectoryCreated: true,
    }, { hydrateCheckout, bootstrapStore });

    await expect.poll(
      async () => (await getWorktreeBootstrapStatus(created.path, { bootstrapStore })).status,
      { timeout: 5_000 },
    ).toBe('failed');
    const expectedFailure = {
      status: 'failed',
      phase: 'directory-created',
      errorCode: 'AUTHENTICATION_REQUIRED',
      hydration: {
        status: 'authorization-required',
        submodules: [{
          path: 'vendor/private',
          status: 'authorization-required',
          error: { code: 'AUTHENTICATION_REQUIRED' },
        }],
        lfs: [{ path: '.', status: 'not-needed' }],
      },
    };
    await expect(getWorktreeBootstrapStatus(created.path, { bootstrapStore })).resolves.toMatchObject(expectedFailure);
    await expect(bootstrapStore.read(created.path)).resolves.toMatchObject(expectedFailure);
    expect(hydrateCheckout).toHaveBeenCalledWith({ directory: created.path, parentRemoteName: '' });
  });

  it('archives a worktree whose files landed but whose submodules failed to download (#5811)', async () => {
    if (!canRunGit()) return;
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
    runGit(repo, ['add', 'README.md']);
    runGit(repo, ['commit', '-m', 'Initial commit']);
    const hydrateCheckout = vi.fn(async () => ({
      status: 'cancelled',
      submodules: [{ path: 'vendor/slow', status: 'cancelled', error: { code: 'TIMEOUT', message: 'Checkout hydration timed out' } }],
      lfs: [],
    }));
    const bootstrapStore = createWorktreeBootstrapStore({ filePath: path.join(createTempDir(), 'bootstrap.json') });
    const created = await createWorktree(repo, {
      mode: 'new', branchName: 'feature/submodule-timeout', worktreeName: 'submodule-timeout',
      returnAfterDirectoryCreated: true,
    }, { hydrateCheckout, bootstrapStore });
    await expect.poll(
      async () => (await getWorktreeBootstrapStatus(created.path, { bootstrapStore })).status,
      { timeout: 5_000 },
    ).toBe('failed');

    const archived = await archiveWorktree(repo, { directory: created.path, id: 'hydration-failed' }, { bootstrapStore });

    expect(archived).toMatchObject({ id: 'hydration-failed', branch: 'feature/submodule-timeout' });
    expect(fs.existsSync(created.path)).toBe(false);
    // Every file was on disk, so the snapshot records no change.
    expect(runGit(repo, ['diff', '--name-only', archived.head, archived.commit]).trim()).toBe('');
  });

  it('removes a worktree whose bootstrap failed without its teardown command, since setup never ran there', async () => {
    if (!canRunGit()) return;
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Initial commit']);
    const hydrateCheckout = vi.fn(async () => ({
      status: 'cancelled',
      submodules: [{ path: 'vendor/slow', status: 'cancelled', error: { code: 'TIMEOUT', message: 'Checkout hydration timed out' } }],
      lfs: [],
    }));
    const bootstrapStore = createWorktreeBootstrapStore({ filePath: path.join(createTempDir(), 'bootstrap.json') });
    const created = await createWorktree(repo, {
      mode: 'new', branchName: 'feature/never-set-up', worktreeName: 'never-set-up',
      returnAfterDirectoryCreated: true,
    }, { hydrateCheckout, bootstrapStore });
    await expect.poll(
      async () => (await getWorktreeBootstrapStatus(created.path, { bootstrapStore })).status,
      { timeout: 5_000 },
    ).toBe('failed');

    await expect(removeWorktree(repo, { directory: created.path, teardownCommand: 'exit 1' }, { bootstrapStore })).resolves.toBe(true);
    expect(fs.existsSync(created.path)).toBe(false);
  });

  it('hydrates a checkout made from a local branch through the branch\'s own remote', async () => {
    if (!canRunGit()) return;
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
    runGit(repo, ['add', 'README.md']);
    runGit(repo, ['commit', '-m', 'Initial commit']);
    runGit(repo, ['remote', 'add', 'upstream', 'https://example.com/team/repo.git']);
    runGit(repo, ['remote', 'add', 'origin', 'https://example.com/me/repo.git']);
    runGit(repo, ['config', 'branch.main.remote', 'upstream']);
    const hydrateCheckout = vi.fn(async () => ({ status: 'not-needed', submodules: [], lfs: [] }));
    const bootstrapStore = createWorktreeBootstrapStore({ filePath: path.join(createTempDir(), 'bootstrap.json') });
    const created = await createWorktree(repo, {
      mode: 'new', branchName: 'feature/from-local', worktreeName: 'from-local', startRef: 'main',
      returnAfterDirectoryCreated: true,
    }, { hydrateCheckout, bootstrapStore });
    await expect.poll(
      async () => (await getWorktreeBootstrapStatus(created.path, { bootstrapStore })).status,
      { timeout: 5_000 },
    ).not.toBe('pending');
    // The branch's upstream, not the first remote in the list.
    expect(hydrateCheckout).toHaveBeenCalledWith({ directory: created.path, parentRemoteName: 'upstream' });
    // The branch it started from is recorded as its parent.
    expect(readBranchConfig(created.path, 'feature/from-local', 'gh-merge-base')).toBe('main');
  });

  it('reports a known checkout failure by its cause, not as an unknown outcome', async () => {
    if (!canRunGit()) return;
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'init']);
    const hydrateCheckout = vi.fn(async () => {
      throw Object.assign(new Error('Git transport remote binding changed'), { code: 'SOURCE_CONTROL_BINDING_STALE' });
    });
    const bootstrapStore = createWorktreeBootstrapStore({ filePath: path.join(createTempDir(), 'bootstrap.json') });
    const created = await createWorktree(repo, { mode: 'new', branchName: 'stale', worktreeName: 'stale' }, { hydrateCheckout, bootstrapStore });
    await expect.poll(async () => (await getWorktreeBootstrapStatus(created.path, { bootstrapStore })).status, { timeout: 5_000 }).toBe('failed');
    await expect(getWorktreeBootstrapStatus(created.path, { bootstrapStore })).resolves.toMatchObject({
      errorCode: 'STALE_BINDING', error: 'Worktree source control binding changed',
    });
  });

  it('hydrates a checkout whose remote is a path on disk without naming that remote', async () => {
    if (!canRunGit()) return;
    const remote = createTempDir();
    const repo = createTempDir();
    runGit(remote, ['init', '--bare', '-b', 'main']);
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'init']);
    runGit(repo, ['remote', 'add', 'origin', remote]);
    runGit(repo, ['push', '-q', '-u', 'origin', 'main']);
    // Source control transport leaves disk remotes out, so naming one fails the whole bootstrap.
    const hydrateCheckout = vi.fn(async () => ({ status: 'not-needed', submodules: [], lfs: [] }));
    const bootstrapStore = createWorktreeBootstrapStore({ filePath: path.join(createTempDir(), 'bootstrap.json') });
    const created = await createWorktree(repo, { mode: 'new', branchName: 'on-disk', worktreeName: 'on-disk' }, { hydrateCheckout, bootstrapStore });
    await expect.poll(async () => (await getWorktreeBootstrapStatus(created.path, { bootstrapStore })).status, { timeout: 5_000 }).toBe('ready');
    expect(hydrateCheckout).toHaveBeenCalledWith({ directory: created.path, parentRemoteName: '' });

    // A remote that fetches over HTTPS but pushes to disk is left out the same way.
    runGit(repo, ['remote', 'set-url', 'origin', 'https://example.com/team/repo.git']);
    runGit(repo, ['remote', 'set-url', '--push', 'origin', remote]);
    const pushOnDisk = await createWorktree(repo, { mode: 'new', branchName: 'push-on-disk', worktreeName: 'push-on-disk' }, { hydrateCheckout, bootstrapStore });
    await expect.poll(async () => (await getWorktreeBootstrapStatus(pushOnDisk.path, { bootstrapStore })).status, { timeout: 5_000 }).toBe('ready');
    expect(hydrateCheckout).toHaveBeenLastCalledWith({ directory: pushOnDisk.path, parentRemoteName: '' });
  });

  it('records the parent of a branch started from HEAD or from a full branch ref', async () => {
    if (!canRunGit()) return;
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'init']);
    runGit(repo, ['branch', 'feat/form']);
    const bootstrapStore = createWorktreeBootstrapStore({ filePath: path.join(createTempDir(), 'bootstrap.json') });
    // Multi-run, extensions and the agent tool without a startRef all start from the checkout's HEAD.
    const fromHead = await createWorktree(repo, { mode: 'new', branchName: 'from-head', worktreeName: 'from-head' }, { bootstrapStore });
    const fromFullRef = await createWorktree(repo, {
      mode: 'new', branchName: 'from-full-ref', worktreeName: 'from-full-ref', startRef: 'refs/heads/feat/form',
    }, { bootstrapStore });
    expect(readBranchConfig(repo, 'from-head', 'gh-merge-base')).toBe('main');
    expect(readBranchConfig(repo, 'from-full-ref', 'gh-merge-base')).toBe('feat/form');
    expect(await getBranchBase(fromHead.path, 'from-head')).toEqual({ base: 'main' });
    expect(await getBranchBase(fromFullRef.path, 'from-full-ref')).toEqual({ base: 'feat/form' });
  });

  const installPostCheckoutHook = (repo, script, executable = true) => {
    const hookPath = path.join(repo, '.git', 'hooks', 'post-checkout');
    fs.writeFileSync(hookPath, script);
    if (executable) {
      fs.chmodSync(hookPath, 0o755);
    }
    return hookPath;
  };

  it('does not run the post-checkout hook while populating a created worktree', async () => {
    if (!canRunGit()) return;

    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    const dataHome = createTempDir();
    process.env.XDG_DATA_HOME = dataHome;

    try {
      const repo = createTempDir();
      runGit(repo, ['init', '-b', 'main']);
      runGit(repo, ['config', 'user.email', 'test@example.com']);
      runGit(repo, ['config', 'user.name', 'Test User']);
      fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
      runGit(repo, ['add', 'README.md']);
      runGit(repo, ['commit', '-m', 'Initial commit']);
      const hookLog = path.join(dataHome, 'post-checkout.log');
      installPostCheckoutHook(
        repo,
        `#!/bin/sh\nprintf '%s|%s|%s|%s' "$1" "$2" "$3" "$(pwd -P)" > ${JSON.stringify(hookLog)}\n`,
      );

      const created = await createWorktree(repo, {
        mode: 'new',
        worktreeName: 'hook-test',
        branchName: 'openchamber/hook-test',
        returnAfterDirectoryCreated: true,
      });

      await expect.poll(
        async () => (await getWorktreeBootstrapStatus(created.path)).status,
        { timeout: 5_000 },
      ).toBe('ready');
      expect(fs.existsSync(hookLog)).toBe(false);
    } finally {
      if (previousXdgDataHome === undefined) {
        delete process.env.XDG_DATA_HOME;
      } else {
        process.env.XDG_DATA_HOME = previousXdgDataHome;
      }
    }
  });

  it('skips a non-executable post-checkout hook', async () => {
    if (!canRunGit()) return;

    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    const dataHome = createTempDir();
    process.env.XDG_DATA_HOME = dataHome;

    try {
      const repo = createTempDir();
      runGit(repo, ['init', '-b', 'main']);
      runGit(repo, ['config', 'user.email', 'test@example.com']);
      runGit(repo, ['config', 'user.name', 'Test User']);
      fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
      runGit(repo, ['add', 'README.md']);
      runGit(repo, ['commit', '-m', 'Initial commit']);

      const hookLog = path.join(dataHome, 'post-checkout-skipped.log');
      installPostCheckoutHook(
        repo,
        `#!/bin/sh\nprintf 'ran' > ${JSON.stringify(hookLog)}\n`,
        false,
      );

      const created = await createWorktree(repo, {
        mode: 'new',
        worktreeName: 'hook-skip-test',
        branchName: 'openchamber/hook-skip-test',
        returnAfterDirectoryCreated: true,
      });

      await expect.poll(
        async () => (await getWorktreeBootstrapStatus(created.path)).status,
        { timeout: 5_000 },
      ).toBe('ready');
      expect(fs.existsSync(hookLog)).toBe(false);
    } finally {
      if (previousXdgDataHome === undefined) {
        delete process.env.XDG_DATA_HOME;
      } else {
        process.env.XDG_DATA_HOME = previousXdgDataHome;
      }
    }
  });

  it('does not execute a failing post-checkout hook during bootstrap', async () => {
    if (!canRunGit()) return;

    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    const dataHome = createTempDir();
    process.env.XDG_DATA_HOME = dataHome;

    try {
      const repo = createTempDir();
      runGit(repo, ['init', '-b', 'main']);
      runGit(repo, ['config', 'user.email', 'test@example.com']);
      runGit(repo, ['config', 'user.name', 'Test User']);
      fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
      runGit(repo, ['add', 'README.md']);
      runGit(repo, ['commit', '-m', 'Initial commit']);

      const hookLog = path.join(dataHome, 'post-checkout-failed.log');
      installPostCheckoutHook(
        repo,
        `#!/bin/sh\nprintf 'ran' > ${JSON.stringify(hookLog)}\nexit 1\n`,
      );

      const created = await createWorktree(repo, {
        mode: 'new',
        worktreeName: 'hook-fail-test',
        branchName: 'openchamber/hook-fail-test',
        returnAfterDirectoryCreated: true,
      });

      await expect.poll(
        async () => (await getWorktreeBootstrapStatus(created.path)).status,
        { timeout: 5_000 },
      ).toBe('ready');
      expect(fs.existsSync(hookLog)).toBe(false);
    } finally {
      if (previousXdgDataHome === undefined) {
        delete process.env.XDG_DATA_HOME;
      } else {
        process.env.XDG_DATA_HOME = previousXdgDataHome;
      }
    }
  });

  it('waits for active bootstrap work before removing through a checkout alias', async () => {
    if (!canRunGit()) return;

    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    const dataHome = createTempDir();
    const setupStarted = path.join(dataHome, 'remove-race-started');
    const setupCompleted = path.join(dataHome, 'remove-race-completed');
    const setupScript = path.join(dataHome, 'remove-race.cjs');
    let createdPath = '';
    const bootstrapStore = {
      write: vi.fn(async (_directory, state) => state),
      read: vi.fn(async () => null),
      remove: vi.fn(async () => {
        expect(fs.existsSync(setupCompleted)).toBe(true);
        expect(fs.existsSync(createdPath)).toBe(true);
        return true;
      }),
    };
    process.env.XDG_DATA_HOME = dataHome;

    fs.writeFileSync(
      setupScript,
      `const fs = require('node:fs'); fs.writeFileSync(${JSON.stringify(setupStarted)}, 'started'); setTimeout(() => fs.writeFileSync(${JSON.stringify(setupCompleted)}, 'completed'), 300);\n`,
    );

    try {
      const repo = createTempDir();
      runGit(repo, ['init', '-b', 'main']);
      runGit(repo, ['config', 'user.email', 'test@example.com']);
      runGit(repo, ['config', 'user.name', 'Test User']);
      fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
      runGit(repo, ['add', 'README.md']);
      runGit(repo, ['commit', '-m', 'Initial commit']);

      const created = await createWorktree(repo, {
        mode: 'new',
        branchName: 'feature/remove-bootstrap-race',
        worktreeName: 'remove-bootstrap-race',
        returnAfterDirectoryCreated: true,
        startCommand: `${JSON.stringify(process.execPath)} ${JSON.stringify(setupScript)}`,
      }, {
        bootstrapStore,
        hydrateCheckout: async () => ({ status: 'not-needed', submodules: [], lfs: [] }),
      });
      createdPath = created.path;

      await expect.poll(() => fs.existsSync(setupStarted), { timeout: 5_000 }).toBe(true);
      let removalTarget = created.path;
      if (process.platform !== 'win32') {
        const aliasParent = createTempDir();
        const aliasRoot = path.join(aliasParent, 'worktrees');
        fs.symlinkSync(path.dirname(created.path), aliasRoot, 'dir');
        removalTarget = path.join(aliasRoot, path.basename(created.path));
      }
      let removalCompleted = false;
      const removal = removeWorktree(repo, { directory: removalTarget }, { bootstrapStore }).then(() => {
        removalCompleted = true;
      });

      await new Promise((resolve) => setTimeout(resolve, 25));
      expect(removalCompleted).toBe(false);
      await removal;

      expect(fs.existsSync(setupCompleted)).toBe(true);
      expect(fs.existsSync(created.path)).toBe(false);
      expect(bootstrapStore.remove).toHaveBeenCalledOnce();
      // Removal drops the record, so no stale pending state is left behind.
      await expect(getWorktreeBootstrapStatus(created.path)).resolves.toMatchObject({
        status: 'ready',
        phase: 'setup-ready',
      });
    } finally {
      if (previousXdgDataHome === undefined) {
        delete process.env.XDG_DATA_HOME;
      } else {
        process.env.XDG_DATA_HOME = previousXdgDataHome;
      }
    }
  });

  it('stops a setup command that never exits, and what it started, for a removal that cancels setup', async () => {
    if (!canRunGit() || process.platform === 'win32') return;

    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    const dataHome = createTempDir();
    const heartbeat = path.join(dataHome, 'heartbeat');
    process.env.XDG_DATA_HOME = dataHome;

    try {
      const repo = createTempDir();
      runGit(repo, ['init', '-b', 'main']);
      runGit(repo, ['config', 'user.email', 'test@example.com']);
      runGit(repo, ['config', 'user.name', 'Test User']);
      fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
      runGit(repo, ['add', 'README.md']);
      runGit(repo, ['commit', '-m', 'Initial commit']);

      const created = await createWorktree(repo, {
        mode: 'new',
        branchName: 'feature/endless-setup',
        worktreeName: 'endless-setup',
        returnAfterDirectoryCreated: true,
        // The loop is a child of the shell, and writes into the checkout too.
        startCommand: `bash -c 'while true; do echo beat >> "${heartbeat}"; echo beat > left-behind.txt; sleep 0.02; done' & wait`,
      }, {
        bootstrapStore: { write: vi.fn(async (_directory, state) => state), read: vi.fn(async () => null), remove: vi.fn(async () => true) },
        hydrateCheckout: async () => ({ status: 'not-needed', submodules: [], lfs: [] }),
      });

      await expect.poll(() => fs.existsSync(heartbeat), { timeout: 5_000 }).toBe(true);

      await removeWorktree(repo, { directory: created.path, deleteLocalBranch: true, cancelSetup: true }, {
        bootstrapStore: { write: vi.fn(async (_directory, state) => state), read: vi.fn(async () => null), remove: vi.fn(async () => true) },
      });

      expect(fs.existsSync(created.path)).toBe(false);
      expect(String(runGit(repo, ['branch', '--list', 'feature/endless-setup'])).trim()).toBe('');
      const beats = fs.readFileSync(heartbeat, 'utf8');
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(fs.readFileSync(heartbeat, 'utf8')).toBe(beats);
      expect(fs.existsSync(created.path)).toBe(false);
    } finally {
      if (previousXdgDataHome === undefined) {
        delete process.env.XDG_DATA_HOME;
      } else {
        process.env.XDG_DATA_HOME = previousXdgDataHome;
      }
    }
  });

  it('recovers from an unchanged stale index lock while populating a worktree', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    const worktree = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'core.autocrlf', 'false']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
    runGit(repo, ['add', 'README.md']);
    runGit(repo, ['commit', '-m', 'Initial commit']);
    fs.rmSync(worktree, { recursive: true, force: true });
    runGit(repo, ['worktree', 'add', '--no-checkout', '-b', 'feature/stale-lock', worktree, 'HEAD']);

    const lockPath = normalizeGitOutputPath(runGit(worktree, ['rev-parse', '--git-path', 'index.lock']).trim());
    fs.writeFileSync(lockPath, 'stale');

    await expect(populateWorktreeWithLockRecovery(worktree)).resolves.toBeUndefined();
    expect(fs.existsSync(lockPath)).toBe(false);
    expect(fs.readFileSync(path.join(worktree, 'README.md'), 'utf8')).toBe('# Test\n');
  });

  it('disables configured smudge filters while populating a worktree', async () => {
    if (!canRunGit() || process.platform === 'win32') return;

    const repo = createTempDir();
    const worktree = createTempDir();
    const marker = path.join(createTempDir(), 'smudge-ran');
    const filterScript = path.join(createTempDir(), 'smudge.cjs');
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, '.gitattributes'), 'payload.txt filter=populate-smudge\n');
    fs.writeFileSync(path.join(repo, 'payload.txt'), 'checkout content\n');
    runGit(repo, ['add', '.gitattributes', 'payload.txt']);
    runGit(repo, ['commit', '-m', 'Initial commit']);
    fs.writeFileSync(
      filterScript,
      `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'ran'); process.stdin.pipe(process.stdout);\n`,
    );
    runGit(repo, ['config', 'filter.populate-smudge.smudge', `${JSON.stringify(process.execPath)} ${JSON.stringify(filterScript)}`]);
    runGit(repo, ['config', 'filter.populate-smudge.required', 'true']);
    fs.rmSync(worktree, { recursive: true, force: true });
    runGit(repo, ['worktree', 'add', '--no-checkout', '-b', 'feature/filter-neutral', worktree, 'HEAD']);

    await expect(populateWorktreeWithLockRecovery(worktree)).resolves.toBeUndefined();

    expect(fs.existsSync(marker)).toBe(false);
    expect(fs.readFileSync(path.join(worktree, 'payload.txt'), 'utf8')).toBe('checkout content\n');
  });

  it('preflights fast create branch-in-use failures before creating the candidate directory', async () => {
    if (!canRunGit()) return;

    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    const dataHome = createTempDir();
    process.env.XDG_DATA_HOME = dataHome;

    try {
      const repo = createTempDir();
      const worktree = createTempDir();
      runGit(repo, ['init', '-b', 'main']);
      runGit(repo, ['config', 'user.email', 'test@example.com']);
      runGit(repo, ['config', 'user.name', 'Test User']);
      fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
      runGit(repo, ['add', 'README.md']);
      runGit(repo, ['commit', '-m', 'Initial commit']);
      const projectID = runGit(repo, ['rev-list', '--max-parents=0', '--all']).trim();

      fs.rmSync(worktree, { recursive: true, force: true });
      runGit(repo, ['worktree', 'add', '-b', 'feature/in-use', worktree, 'HEAD']);
      const canonicalWorktree = fs.realpathSync(worktree);

      const error = await createWorktree(repo, {
        mode: 'existing',
        existingBranch: 'feature/in-use',
        branchName: 'feature/in-use',
        worktreeName: 'feature-in-use',
        returnAfterDirectoryCreated: true,
      }).then(() => null, (error) => error);
      expect(error).toBeInstanceOf(Error);
      expect(error.message.replace(/\\/g, '/')).toBe(
        `Branch is already checked out in ${canonicalWorktree.replace(/\\/g, '/')}`,
      );

      const candidateDirectory = path.join(dataHome, 'opencode', 'worktree', projectID, 'feature-in-use');
      expect(fs.existsSync(candidateDirectory)).toBe(false);
    } finally {
      if (previousXdgDataHome === undefined) {
        delete process.env.XDG_DATA_HOME;
      } else {
        process.env.XDG_DATA_HOME = previousXdgDataHome;
      }
    }
  });

  it('records a branch name Git cannot create as that name conflict, not unknown (#6690)', async () => {
    if (!canRunGit()) return;

    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    const dataHome = createTempDir();
    process.env.XDG_DATA_HOME = dataHome;

    try {
      const repo = createTempDir();
      const baseWorktree = createTempDir();
      runGit(repo, ['init', '-b', 'main']);
      runGit(repo, ['config', 'user.email', 'test@example.com']);
      runGit(repo, ['config', 'user.name', 'Test User']);
      fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
      runGit(repo, ['add', 'README.md']);
      runGit(repo, ['commit', '-m', 'Initial commit']);

      // A branch that a new nested name cannot sit under: Git refuses to create
      // `team/stable/feat` while `refs/heads/team/stable` exists.
      fs.rmSync(baseWorktree, { recursive: true, force: true });
      runGit(repo, ['worktree', 'add', '-b', 'team/stable', baseWorktree, 'HEAD']);

      const bootstrapStore = createWorktreeBootstrapStore({
        filePath: path.join(createTempDir(), 'bootstrap.json'),
      });
      const created = await createWorktree(repo, {
        mode: 'new',
        branchName: 'team/stable/feat/export',
        worktreeName: 'export',
        startRef: 'team/stable',
        returnAfterDirectoryCreated: true,
      }, { bootstrapStore });

      await expect.poll(
        async () => (await getWorktreeBootstrapStatus(created.path, { bootstrapStore })).status,
        { timeout: 5_000 },
      ).toBe('failed');
      await waitForActiveWorktreeBootstrap(created.path);
      await expect(getWorktreeBootstrapStatus(created.path, { bootstrapStore })).resolves.toMatchObject({
        status: 'failed',
        phase: 'directory-created',
        errorCode: 'BRANCH_NAME_CONFLICT',
        error: expect.stringContaining('clashes with an existing branch'),
      });
      // The rollback released the durable record; the attempt's failure stays in memory.
      await expect(bootstrapStore.read(created.path)).resolves.toBeNull();
    } finally {
      if (previousXdgDataHome === undefined) {
        delete process.env.XDG_DATA_HOME;
      } else {
        process.env.XDG_DATA_HOME = previousXdgDataHome;
      }
    }
  }, 30_000);

  // Git translates its diagnostics with the user's locale, so the code comes
  // from the refs: a Git whose `worktree add` fails in German still reads as a
  // name conflict when one exists, and as unknown when none does.
  it.each([
    ['team/stable/feat/export', 'BRANCH_NAME_CONFLICT'],
    ['standalone/export', 'UNKNOWN'],
  ])('classifies a failed %s worktree from refs, not Git\'s translated message', async (branchName, errorCode) => {
    if (process.platform === 'win32' || !canRunGit()) return;

    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    const previousGitBinary = process.env.OPENCHAMBER_GIT_BINARY;
    process.env.XDG_DATA_HOME = createTempDir();
    const germanDiagnostic = 'fatal: Konnte Referenz nicht sperren: /geheim/pfad';
    const wrapper = path.join(createTempDir(), 'git-de');
    fs.writeFileSync(wrapper, [
      '#!/bin/sh',
      'if [ "$1" = -C ]; then cd "$2" || exit 128; shift 2; fi',
      `if [ "$1" = worktree ] && [ "$2" = add ]; then echo '${germanDiagnostic}' >&2; exit 128; fi`,
      'exec git "$@"',
      '',
    ].join('\n'), { mode: 0o755 });

    try {
      const repo = createTempDir();
      runGit(repo, ['init', '-b', 'main']);
      runGit(repo, ['config', 'user.email', 'test@example.com']);
      runGit(repo, ['config', 'user.name', 'Test User']);
      fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
      runGit(repo, ['add', 'README.md']);
      runGit(repo, ['commit', '-m', 'Initial commit']);
      runGit(repo, ['branch', 'team/stable']);
      // A sibling under the same folder is no conflict.
      runGit(repo, ['branch', 'standalone/other']);
      process.env.OPENCHAMBER_GIT_BINARY = wrapper;

      const bootstrapStore = createWorktreeBootstrapStore({
        filePath: path.join(createTempDir(), 'bootstrap.json'),
      });
      const created = await createWorktree(repo, {
        mode: 'new',
        branchName,
        worktreeName: 'export',
        returnAfterDirectoryCreated: true,
      }, { bootstrapStore });

      await expect.poll(
        async () => (await getWorktreeBootstrapStatus(created.path, { bootstrapStore })).status,
        { timeout: 5_000 },
      ).toBe('failed');
      await waitForActiveWorktreeBootstrap(created.path);
      // The rollback released the durable record; the attempt's failure stays in memory.
      await expect(bootstrapStore.read(created.path)).resolves.toBeNull();
      const record = await getWorktreeBootstrapStatus(created.path, { bootstrapStore });
      expect(record).toMatchObject({ status: 'failed', errorCode });
      expect(JSON.stringify(record)).not.toContain('geheim');
    } finally {
      if (previousGitBinary === undefined) delete process.env.OPENCHAMBER_GIT_BINARY;
      else process.env.OPENCHAMBER_GIT_BINARY = previousGitBinary;
      if (previousXdgDataHome === undefined) delete process.env.XDG_DATA_HOME;
      else process.env.XDG_DATA_HOME = previousXdgDataHome;
    }
  }, 30_000);

  // Real Git creates the new branch, then fails on the occupied directory and
  // leaves that branch behind; the branch this attempt made is no conflict.
  it('does not read the branch a failed worktree add created as a name conflict', async () => {
    if (process.platform === 'win32' || !canRunGit()) return;

    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    const previousGitBinary = process.env.OPENCHAMBER_GIT_BINARY;
    process.env.XDG_DATA_HOME = createTempDir();
    const wrapper = path.join(createTempDir(), 'git-occupy');
    fs.writeFileSync(wrapper, [
      '#!/bin/sh',
      'if [ "$1" = -C ]; then cd "$2" || exit 128; shift 2; fi',
      'if [ "$1" = worktree ] && [ "$2" = add ]; then',
      '  seen=""; for arg in "$@"; do',
      '    if [ "$seen" = name ]; then seen=dir; continue; fi',
      '    if [ "$seen" = dir ]; then touch "$arg/occupied"; break; fi',
      '    if [ "$arg" = -b ]; then seen=name; fi',
      '  done',
      'fi',
      'exec git "$@"',
      '',
    ].join('\n'), { mode: 0o755 });

    try {
      const repo = createTempDir();
      runGit(repo, ['init', '-b', 'main']);
      runGit(repo, ['config', 'user.email', 'test@example.com']);
      runGit(repo, ['config', 'user.name', 'Test User']);
      fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
      runGit(repo, ['add', 'README.md']);
      runGit(repo, ['commit', '-m', 'Initial commit']);
      process.env.OPENCHAMBER_GIT_BINARY = wrapper;

      const bootstrapStore = createWorktreeBootstrapStore({
        filePath: path.join(createTempDir(), 'bootstrap.json'),
      });
      const created = await createWorktree(repo, {
        mode: 'new',
        branchName: 'feat/occupied',
        worktreeName: 'occupied',
        returnAfterDirectoryCreated: true,
      }, { bootstrapStore });

      await expect.poll(
        async () => (await getWorktreeBootstrapStatus(created.path, { bootstrapStore })).status,
        { timeout: 5_000 },
      ).toBe('failed');
      await waitForActiveWorktreeBootstrap(created.path);
      // Git's own text stays out of the record; the failure is reported as one, not as an unknown outcome.
      await expect(bootstrapStore.read(created.path)).resolves.toMatchObject({
        errorCode: 'UNKNOWN', error: 'Worktree setup failed. Git\'s message is in the server log.',
      });
    } finally {
      if (previousGitBinary === undefined) delete process.env.OPENCHAMBER_GIT_BINARY;
      else process.env.OPENCHAMBER_GIT_BINARY = previousGitBinary;
      if (previousXdgDataHome === undefined) delete process.env.XDG_DATA_HOME;
      else process.env.XDG_DATA_HOME = previousXdgDataHome;
    }
  }, 30_000);

  it('does not auto-track the remote start ref when creating a new branch from it', async () => {
    if (!canRunGit()) return;

    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    const dataHome = createTempDir();
    process.env.XDG_DATA_HOME = dataHome;

    try {
      const { repository } = createRepositoryWithRemote({ defaultBranch: 'main' });

      const created = await createWorktree(repository, {
        mode: 'new',
        branchName: 'openchamber/feature',
        worktreeName: 'feature-wt',
        startRef: 'remotes/origin/main',
        setUpstream: true,
        upstreamRemote: 'origin',
        upstreamBranch: 'openchamber/feature',
      });

      expect(created.branch).toBe('openchamber/feature');

      await expect.poll(
        () => getWorktreeBootstrapStatus(created.path).then((status) => status.status === 'ready' || status.status === 'failed'),
        { timeout: 5_000 }
      ).toBe(true);

      expect(readBranchConfig(created.path, 'openchamber/feature', 'remote')).toBe('');
      expect(readBranchConfig(created.path, 'openchamber/feature', 'merge')).toBe('');
      // A remote start names its branch as the parent.
      expect(readBranchConfig(created.path, 'openchamber/feature', 'gh-merge-base')).toBe('main');
    } finally {
      if (previousXdgDataHome === undefined) {
        delete process.env.XDG_DATA_HOME;
      } else {
        process.env.XDG_DATA_HOME = previousXdgDataHome;
      }
    }
  }, 30_000);

  it('falls back to the remote start ref for upstream tracking when no explicit keys are given', async () => {
    if (!canRunGit()) return;

    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    const dataHome = createTempDir();
    process.env.XDG_DATA_HOME = dataHome;

    try {
      const { repository } = createRepositoryWithRemote({ defaultBranch: 'main' });

      const created = await createWorktree(repository, {
        mode: 'new',
        branchName: 'openchamber/fallback-wt',
        worktreeName: 'fallback-wt',
        startRef: 'remotes/origin/main',
        setUpstream: true,
      });

      await expect.poll(
        () => readBranchConfig(created.path, 'openchamber/fallback-wt', 'merge'),
        { timeout: 5_000 }
      ).toBe('refs/heads/main');
      expect(readBranchConfig(created.path, 'openchamber/fallback-wt', 'remote')).toBe('origin');
    } finally {
      if (previousXdgDataHome === undefined) {
        delete process.env.XDG_DATA_HOME;
      } else {
        process.env.XDG_DATA_HOME = previousXdgDataHome;
      }
    }
  }, 30_000);

  it('falls back to the tracked local branch when the source fetch fails', async () => {
    if (!canRunGit()) return;

    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    const dataHome = createTempDir();
    process.env.XDG_DATA_HOME = dataHome;

    try {
      const { repository } = createRepositoryWithRemote({ defaultBranch: 'main' });
      runGit(repository, ['branch', '--set-upstream-to=origin/main', 'next']);
      runGit(repository, ['remote', 'set-url', 'origin', '/nonexistent/openchamber-unreachable.git']);

      const created = await createWorktree(repository, {
        mode: 'new',
        branchName: 'openchamber/stale-ref-wt',
        worktreeName: 'stale-ref-wt',
        startRef: 'remotes/origin/main',
      });

      expect(created.branch).toBe('openchamber/stale-ref-wt');
      expect(created.sourceFetchFailed).toBe(true);
      const expectedHead = runGit(repository, ['rev-parse', 'next']).trim();
      expect(runGit(created.path, ['rev-parse', 'HEAD']).trim()).toBe(expectedHead);
    } finally {
      if (previousXdgDataHome === undefined) {
        delete process.env.XDG_DATA_HOME;
      } else {
        process.env.XDG_DATA_HOME = previousXdgDataHome;
      }
    }
  }, 30_000);

  const withDataHome = async (run) => {
    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    process.env.XDG_DATA_HOME = createTempDir();
    try {
      await run();
    } finally {
      if (previousXdgDataHome === undefined) {
        delete process.env.XDG_DATA_HOME;
      } else {
        process.env.XDG_DATA_HOME = previousXdgDataHome;
      }
    }
  };

  describe('from a local base branch', () => {

    // The repository sits on `next` with a local `main` tracking origin/main;
    // a teammate then pushes one commit to main that was never pulled.
    const createRepositoryBehindItsRemote = () => {
      const { remote, repository } = createRepositoryWithRemote({ defaultBranch: 'main' });
      runGit(repository, ['branch', '--track', 'main', 'origin/main']);
      const teammate = createTempDir();
      runGit(teammate, ['clone', remote, '.']);
      runGit(teammate, ['config', 'user.email', 'teammate@example.com']);
      runGit(teammate, ['config', 'user.name', 'Teammate']);
      fs.writeFileSync(path.join(teammate, 'pushed.txt'), 'pushed\n');
      runGit(teammate, ['add', 'pushed.txt']);
      runGit(teammate, ['commit', '-m', 'pushed later']);
      runGit(teammate, ['push', 'origin', 'HEAD:main']);
      return { repository, pushedHead: runGit(teammate, ['rev-parse', 'HEAD']).trim() };
    };

    it('starts from the freshly fetched upstream when nothing is unpublished', async () => {
      if (!canRunGit()) return;
      await withDataHome(async () => {
        const { repository, pushedHead } = createRepositoryBehindItsRemote();
        const localMain = runGit(repository, ['rev-parse', 'main']).trim();

        const created = await createWorktree(repository, {
          mode: 'new',
          branchName: 'openchamber/fresh-base',
          worktreeName: 'fresh-base',
          startRef: 'main',
        });

        expect(created.sourceFetchFailed).toBeUndefined();
        expect(runGit(created.path, ['rev-parse', 'HEAD']).trim()).toBe(pushedHead);
        expect(runGit(repository, ['rev-parse', 'main']).trim()).toBe(localMain);
      });
    }, 30_000);

    it('keeps the local branch when it has unpublished commits', async () => {
      if (!canRunGit()) return;
      await withDataHome(async () => {
        const { repository } = createRepositoryBehindItsRemote();
        runGit(repository, ['checkout', 'main']);
        fs.writeFileSync(path.join(repository, 'local.txt'), 'local\n');
        runGit(repository, ['add', 'local.txt']);
        runGit(repository, ['commit', '-m', 'unpublished']);
        runGit(repository, ['checkout', 'next']);
        const localMain = runGit(repository, ['rev-parse', 'main']).trim();

        const created = await createWorktree(repository, {
          mode: 'new',
          branchName: 'openchamber/local-base',
          worktreeName: 'local-base',
          startRef: 'main',
        });

        expect(runGit(created.path, ['rev-parse', 'HEAD']).trim()).toBe(localMain);
      });
    }, 30_000);

    it('keeps the local branch and reports it when the fetch fails', async () => {
      if (!canRunGit()) return;
      await withDataHome(async () => {
        const { repository } = createRepositoryBehindItsRemote();
        runGit(repository, ['remote', 'set-url', 'origin', '/nonexistent/openchamber-unreachable.git']);
        const localMain = runGit(repository, ['rev-parse', 'main']).trim();

        const created = await createWorktree(repository, {
          mode: 'new',
          branchName: 'openchamber/offline-base',
          worktreeName: 'offline-base',
          startRef: 'main',
        });

        expect(created.sourceFetchFailed).toBe(true);
        expect(runGit(created.path, ['rev-parse', 'HEAD']).trim()).toBe(localMain);
      });
    }, 30_000);
  });

  // A collaborator pushes straight to the remote; the repository never
  // fetches, so the branch list offers `remotes/origin/collab` with no local ref.
  const pushCollaboratorBranch = (remote) => {
    const collaborator = createTempDir();
    runGit(collaborator, ['clone', remote, '.']);
    runGit(collaborator, ['config', 'user.email', 'test@example.com']);
    runGit(collaborator, ['config', 'user.name', 'Test']);
    runGit(collaborator, ['checkout', '-b', 'collab']);
    fs.writeFileSync(path.join(collaborator, 'collab.txt'), 'collab\n');
    runGit(collaborator, ['add', 'collab.txt']);
    runGit(collaborator, ['commit', '-m', 'collab']);
    runGit(collaborator, ['push', 'origin', 'collab']);
    return runGit(collaborator, ['rev-parse', 'HEAD']).trim();
  };

  it('fetches a never-fetched remote branch for an existing-branch worktree', async () => {
    if (!canRunGit()) return;
    await withDataHome(async () => {
      const { repository, remote } = createRepositoryWithRemote();
      const collabHead = pushCollaboratorBranch(remote);
      const input = { mode: 'existing', existingBranch: 'remotes/origin/collab', worktreeName: 'collab-wt' };

      const validation = await validateWorktreeCreate(repository, input);
      expect(validation.errors).toEqual([]);

      const created = await createWorktree(repository, input);
      expect(runGit(created.path, ['rev-parse', 'HEAD']).trim()).toBe(collabHead);
      expect(runGit(created.path, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()).toBe('collab');
    });
  }, 30_000);

  it('fetches a never-fetched remote start ref for a new-branch worktree', async () => {
    if (!canRunGit()) return;
    await withDataHome(async () => {
      const { repository, remote } = createRepositoryWithRemote();
      const collabHead = pushCollaboratorBranch(remote);
      const input = {
        mode: 'new',
        branchName: 'openchamber/from-collab',
        worktreeName: 'from-collab',
        startRef: 'remotes/origin/collab',
      };

      const validation = await validateWorktreeCreate(repository, input);
      expect(validation.errors).toEqual([]);

      const created = await createWorktree(repository, input);
      expect(runGit(created.path, ['rev-parse', 'HEAD']).trim()).toBe(collabHead);
    });
  }, 30_000);

  it('reports a remote branch that cannot be fetched as not found', async () => {
    if (!canRunGit()) return;
    await withDataHome(async () => {
      const { repository } = createRepositoryWithRemote();
      const validation = await validateWorktreeCreate(repository, {
        mode: 'existing',
        existingBranch: 'remotes/origin/never-pushed',
        worktreeName: 'never-pushed-wt',
      });
      expect(validation.ok).toBe(false);
      expect(validation.errors.some((error) => /Remote branch not found/.test(error.message))).toBe(true);
    });
  }, 30_000);

  it('rejects creation from a remote start ref that was never fetched and cannot be fetched', async () => {
    if (!canRunGit()) return;

    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    const dataHome = createTempDir();
    process.env.XDG_DATA_HOME = dataHome;

    try {
      const { repository } = createRepositoryWithRemote({ defaultBranch: 'main' });
      runGit(repository, ['update-ref', '-d', 'refs/remotes/origin/main']);
      runGit(repository, ['remote', 'set-url', 'origin', '/nonexistent/openchamber-unreachable.git']);

      await expect(createWorktree(repository, {
        mode: 'new',
        branchName: 'openchamber/never-fetched-wt',
        worktreeName: 'never-fetched-wt',
        startRef: 'remotes/origin/main',
      })).rejects.toThrow(/does not appear to be a git repository|Could not read from remote repository/i);
    } finally {
      if (previousXdgDataHome === undefined) {
        delete process.env.XDG_DATA_HOME;
      } else {
        process.env.XDG_DATA_HOME = previousXdgDataHome;
      }
    }
  }, 30_000);
});

// ---------------------------------------------------------------------------
// createWorktree with OpenCode worktree.directory
// ---------------------------------------------------------------------------

describe('createWorktree with OpenCode worktree.directory', () => {
  const initRepo = () => {
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
    runGit(repo, ['add', 'README.md']);
    runGit(repo, ['commit', '-m', 'Initial commit']);
    return repo;
  };

  const withDataHome = (test) => async () => {
    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    const dataHome = createTempDir();
    process.env.XDG_DATA_HOME = dataHome;
    try {
      await test(dataHome);
    } finally {
      if (previousXdgDataHome === undefined) {
        delete process.env.XDG_DATA_HOME;
      } else {
        process.env.XDG_DATA_HOME = previousXdgDataHome;
      }
    }
  };

  it('returns preview and creation paths that match Git when home is a symlink', async () => {
    if (!canRunGit()) return;
    const parent = createTempDir();
    const realRoot = path.join(parent, 'real');
    const aliasRoot = path.join(parent, 'alias');
    fs.mkdirSync(realRoot);
    fs.symlinkSync(realRoot, aliasRoot, process.platform === 'win32' ? 'junction' : 'dir');
    const repo = initRepo();
    fs.writeFileSync(path.join(repo, 'opencode.json'), JSON.stringify({ worktree: null }));
    vi.stubEnv('OPENCODE_CONFIG', path.join(repo, 'opencode.json'));
    vi.stubEnv('HOME', aliasRoot);
    vi.stubEnv('USERPROFILE', aliasRoot);
    vi.stubEnv('XDG_CONFIG_HOME', path.join(realRoot, '.config'));
    vi.stubEnv('XDG_DATA_HOME', undefined);
    try {
      const input = {
        mode: 'new', worktreeName: 'canonical-tree', branchName: 'openchamber/canonical-tree',
        returnAfterDirectoryCreated: true,
      };
      const preview = await previewWorktreeCreate(repo, input);
      const created = await createWorktree(repo, input);
      await waitForActiveWorktreeBootstrap(created.path);
      const listed = (await getWorktrees(repo)).find((entry) => entry.branch === created.branch);
      expect(listed).toBeDefined();
      expect(created.path.replaceAll('\\', '/')).toBe(listed.path.replaceAll('\\', '/'));
      expect(preview.path.replaceAll('\\', '/')).toBe(listed.path.replaceAll('\\', '/'));
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('creates and previews under a configured relative folder', withDataHome(async () => {
    if (!canRunGit()) return;

    const repo = initRepo();
    fs.writeFileSync(
      path.join(repo, 'opencode.json'),
      JSON.stringify({ worktree: { directory: '.worktrees' } }),
    );

    const preview = await previewWorktreeCreate(repo, { mode: 'new', worktreeName: 'preview-tree' });
    expect(path.basename(preview.path)).toBe('preview-tree');
    expect(fs.realpathSync(path.dirname(preview.path))).toBe(fs.realpathSync(path.join(repo, '.worktrees')));

    const created = await createWorktree(repo, {
      mode: 'new',
      branchName: 'openchamber/configured-tree',
      worktreeName: 'configured-tree',
    });
    expect(fs.realpathSync(created.path)).toBe(fs.realpathSync(path.join(repo, '.worktrees', 'configured-tree')));

    await removeWorktree(repo, { directory: created.path });
    expect(fs.existsSync(created.path)).toBe(false);
  }));

  it('inherits the worktree folder from an ancestor config outside the repository', withDataHome(async () => {
    if (!canRunGit()) return;

    const workspace = createTempDir();
    const repo = path.join(workspace, 'repository');
    fs.mkdirSync(repo);
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Initial commit']);
    fs.mkdirSync(path.join(workspace, '.opencode'));
    fs.writeFileSync(
      path.join(workspace, '.opencode', 'opencode.jsonc'),
      '{ // Shared workspace setting\n "worktree": { "directory": "../.worktrees" }\n}',
    );
    const customConfig = path.join(workspace, 'custom.json');
    fs.writeFileSync(customConfig, JSON.stringify({ worktree: { directory: '.custom-trees' } }));
    vi.stubEnv('OPENCODE_CONFIG', customConfig);
    try {
      const input = { mode: 'new', worktreeName: 'inherited-tree', branchName: 'inherited-tree' };
      const preview = await previewWorktreeCreate(repo, input);
      const created = await createWorktree(repo, input);
      const expected = path.join(fs.realpathSync(workspace), '.worktrees', 'inherited-tree');
      expect(created.path).toBe(expected);
      expect(preview.path).toBe(expected);

      // A request from the linked checkout still uses its canonical checkout's config.
      const next = await createWorktree(created.path, {
        mode: 'new', worktreeName: 'next-tree', branchName: 'next-tree',
      });
      expect(next.path).toBe(fs.realpathSync(path.join(workspace, '.worktrees', 'next-tree')));
      await removeWorktree(repo, { directory: next.path });
      await removeWorktree(repo, { directory: created.path });
    } finally {
      vi.unstubAllEnvs();
    }
  }));

  it('uses an absolute configured folder as-is', withDataHome(async () => {
    if (!canRunGit()) return;

    const repo = initRepo();
    const target = createTempDir();
    fs.writeFileSync(
      path.join(repo, 'opencode.json'),
      JSON.stringify({ worktree: { directory: target } }),
    );

    const created = await createWorktree(repo, {
      mode: 'new',
      branchName: 'openchamber/absolute-tree',
      worktreeName: 'absolute-tree',
    });
    expect(fs.realpathSync(created.path)).toBe(fs.realpathSync(path.join(target, 'absolute-tree')));
  }));

  it('falls back to the data-dir folder when the setting is unset', withDataHome(async (dataHome) => {
    if (!canRunGit()) return;

    const repo = initRepo();
    const projectID = runGit(repo, ['rev-list', '--max-parents=0', '--all']).trim();

    // `worktree: null` in the custom layer forces the setting off even if the
    // machine running the tests has a global `worktree.directory`.
    const previousOpenCodeConfig = process.env.OPENCODE_CONFIG;
    const customConfig = path.join(createTempDir(), 'opencode.json');
    fs.writeFileSync(customConfig, JSON.stringify({ worktree: null }));
    process.env.OPENCODE_CONFIG = customConfig;
    try {
      const created = await createWorktree(repo, {
        mode: 'new',
        branchName: 'openchamber/fallback-tree',
        worktreeName: 'fallback-tree',
      });

      expect(fs.realpathSync(created.path))
        .toBe(fs.realpathSync(path.join(dataHome, 'opencode', 'worktree', projectID, 'fallback-tree')));
    } finally {
      if (previousOpenCodeConfig === undefined) {
        delete process.env.OPENCODE_CONFIG;
      } else {
        process.env.OPENCODE_CONFIG = previousOpenCodeConfig;
      }
    }
  }));

  it('still removes a leftover under the data-dir root after the setting moves new worktrees', withDataHome(async (dataHome) => {
    if (!canRunGit()) return;

    const repo = initRepo();
    const projectID = runGit(repo, ['rev-list', '--max-parents=0', '--all']).trim();
    const legacyOrphan = path.join(dataHome, 'opencode', 'worktree', projectID, 'legacy-orphan');
    fs.mkdirSync(legacyOrphan, { recursive: true });
    fs.writeFileSync(path.join(legacyOrphan, 'leftover.txt'), 'x');

    fs.writeFileSync(
      path.join(repo, 'opencode.json'),
      JSON.stringify({ worktree: { directory: '.worktrees' } }),
    );

    await removeWorktree(repo, { directory: legacyOrphan });
    expect(fs.existsSync(legacyOrphan)).toBe(false);
  }));

  it('leaves an unregistered directory alone when the configured folder is the repository parent', withDataHome(async () => {
    if (!canRunGit()) return;

    const parent = createTempDir();
    const repo = path.join(parent, 'project');
    fs.mkdirSync(repo);
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
    runGit(repo, ['add', 'README.md']);
    runGit(repo, ['commit', '-m', 'Initial commit']);
    fs.writeFileSync(path.join(repo, 'opencode.json'), JSON.stringify({ worktree: { directory: '..' } }));

    const sibling = path.join(parent, 'sibling-project');
    fs.mkdirSync(sibling);
    fs.writeFileSync(path.join(sibling, 'keep.txt'), 'x');

    await removeWorktree(repo, { directory: sibling });
    expect(fs.existsSync(path.join(sibling, 'keep.txt'))).toBe(true);
  }));

  it('still removes a worktree when the project config cannot be read', withDataHome(async (dataHome) => {
    if (!canRunGit()) return;

    const repo = initRepo();
    const projectID = runGit(repo, ['rev-list', '--max-parents=0', '--all']).trim();
    const legacyOrphan = path.join(dataHome, 'opencode', 'worktree', projectID, 'unreadable-orphan');
    fs.mkdirSync(legacyOrphan, { recursive: true });
    fs.writeFileSync(path.join(legacyOrphan, 'leftover.txt'), 'x');

    // A directory where the config file is expected makes the read throw. A
    // removal must not depend on the config being readable, so it falls back to
    // the data-dir root instead of failing.
    fs.mkdirSync(path.join(repo, 'opencode.json'));

    await expect(removeWorktree(repo, { directory: legacyOrphan })).resolves.toBe(true);
    expect(fs.existsSync(legacyOrphan)).toBe(false);
  }));
});

// ---------------------------------------------------------------------------
// createWorktree from a forked GitHub PR head (issue #2422)
// ---------------------------------------------------------------------------

describe('createWorktree from a forked GitHub PR', () => {
  const withDataHome = async (test) => {
    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    const dataHome = createTempDir();
    process.env.XDG_DATA_HOME = dataHome;
    try {
      await test(dataHome);
    } finally {
      if (previousXdgDataHome === undefined) {
        delete process.env.XDG_DATA_HOME;
      } else {
        process.env.XDG_DATA_HOME = previousXdgDataHome;
      }
    }
  };

  const publishForkHead = (repository, forkBare, branchName) => {
    fs.writeFileSync(path.join(repository, 'FORK.md'), `# ${branchName}\n`);
    runGit(repository, ['add', 'FORK.md']);
    runGit(repository, ['commit', '-m', `fork ${branchName}`]);
    const sha = runGit(repository, ['rev-parse', 'HEAD']).trim();
    runGit(repository, ['push', forkBare, `HEAD:refs/heads/${branchName}`]);
    return sha;
  };

  const getBranchTrackingRemote = (directory, branch) => {
    try {
      return runGit(directory, ['config', '--get', `branch.${branch}.remote`]).trim();
    } catch {
      return '';
    }
  };

  const getRemoteUrlOrNull = (directory, remote) => {
    try {
      return runGit(directory, ['remote', 'get-url', remote]).trim();
    } catch {
      return null;
    }
  };

  const forkWorktreeInput = ({ fork, worktreeName }) => ({
    mode: 'existing',
    branchName: 'feature/login',
    worktreeName,
    existingBranch: 'remotes/pr-alice/feature/login',
    setUpstream: true,
    upstreamRemote: 'pr-alice',
    upstreamBranch: 'feature/login',
    ensureRemoteName: 'pr-alice',
    ensureRemoteUrl: fork,
  });

  it('rejects direct contributor creation without managed transfer', async () => {
    if (!canRunGit()) return;

    await withDataHome(async () => {
      const { repository } = createRepositoryWithRemote();
      const fork = createTempDir();
      runGit(fork, ['init', '--bare']);
      publishForkHead(repository, fork, 'feature/login');

      await expect(createWorktree(repository, {
        ...forkWorktreeInput({ fork, worktreeName: 'pr-42' }),
        contributorFork: true,
      }))
        .rejects.toMatchObject({ code: 'CONTRIBUTOR_MANAGED_TRANSFER_REQUIRED', status: 409 });
      expect(runGit(repository, ['remote'])).not.toContain('pr-alice');
    });
  }, 30_000);

  it('persists contributor provenance before success and skips hooks, setup, and upstream', async () => {
    if (!canRunGit()) return;

    await withDataHome(async (dataHome) => {
      const { repository } = createRepositoryWithRemote();
      const fork = createTempDir();
      runGit(fork, ['init', '--bare']);
      const sha = publishForkHead(repository, fork, 'feature/login');
      runGit(repository, ['update-ref', 'refs/remotes/pr-alice/feature/login', sha]);
      const hookMarker = path.join(dataHome, 'contributor-hook');
      const setupMarker = path.join(dataHome, 'contributor-setup');
      const setupScript = path.join(dataHome, 'contributor-setup.cjs');
      fs.writeFileSync(path.join(repository, '.git', 'hooks', 'post-checkout'), `#!/bin/sh\n: > ${JSON.stringify(hookMarker)}\n`);
      fs.chmodSync(path.join(repository, '.git', 'hooks', 'post-checkout'), 0o755);
      fs.writeFileSync(setupScript, `require('node:fs').writeFileSync(${JSON.stringify(setupMarker)}, 'ran');\n`);
      const compareAndSwap = vi.fn(async (_directory, expectedRevision, provenance) => ({
        worktreeId: 'worktree_one', repositoryId: 'repo_one', revision: expectedRevision + 1, provenance,
      }));

      const created = await createWorktree(repository, {
        ...forkWorktreeInput({ fork, worktreeName: 'pr-42-safe' }),
        contributorTransferComplete: true,
        setUpstream: false,
        contributorFork: true,
        expectedRevision: sha,
        returnAfterDirectoryCreated: true,
        startCommand: `${JSON.stringify(process.execPath)} ${JSON.stringify(setupScript)}`,
      }, {
        contributorProvenance: { compareAndSwap },
        contributorSource: {
          headRef: 'refs/heads/feature/login', sourceProject: { id: 'alice/app' }, targetProject: { id: 'acme/app' },
          context: { provider: 'github', instance: 'github.com', accountId: 'account_one', bindingRevision: 3, primaryRemote: 'origin' },
        },
      });

      expect(created.provenance).toEqual({
        kind: 'contributor-fork', revision: 1, trust: 'untrusted', push: 'destination-selection-required',
      });
      expect(compareAndSwap).toHaveBeenCalledWith(created.path, 0, {
        kind: 'contributor-fork', remoteName: 'pr-alice',
        endpointFingerprint: expect.any(String), sourceSha: sha,
        sourceRef: 'refs/heads/feature/login', sourceProjectId: 'alice/app', targetProjectId: 'acme/app',
        provider: 'github', instance: 'github.com', accountId: 'account_one', bindingRevision: 3,
        primaryRemote: 'origin', projectId: expect.any(String), setupCommand: expect.any(String),
      });
      await expect.poll(() => getWorktreeBootstrapStatus(created.path).then((status) => status.status), {
        timeout: 5_000,
      }).toBe('ready');
      expect(getBranchTrackingRemote(created.path, 'feature/login')).toBe('');
      expect(fs.existsSync(hookMarker)).toBe(false);
      expect(fs.existsSync(setupMarker)).toBe(false);
    });
  }, 30_000);

  it('does not report contributor creation when provenance persistence fails', async () => {
    if (!canRunGit()) return;
    await withDataHome(async () => {
      const { repository } = createRepositoryWithRemote();
      const fork = createTempDir();
      runGit(fork, ['init', '--bare']);
      const sha = publishForkHead(repository, fork, 'feature/login');
      runGit(repository, ['update-ref', 'refs/remotes/pr-alice/feature/login', sha]);
      await expect(createWorktree(repository, {
        ...forkWorktreeInput({ fork, worktreeName: 'pr-42-provenance-failure' }),
        contributorTransferComplete: true,
        setUpstream: false,
        contributorFork: true,
        expectedRevision: sha,
      }, {
        contributorProvenance: { compareAndSwap: async () => { throw new Error('provenance write failed'); } },
        contributorSource: {
          headRef: 'refs/heads/feature/login', sourceProject: { id: 'alice/app' }, targetProject: { id: 'acme/app' },
          context: { provider: 'github', instance: 'github.com', accountId: 'account_one', bindingRevision: 3, primaryRemote: 'origin' },
        },
      })).rejects.toThrow('provenance write failed');
      expect(runGit(repository, ['worktree', 'list', '--porcelain'])).not.toContain('pr-42-provenance-failure');
    });
  }, 30_000);

  it('fails closed before transferring a contributor head with ambient credentials', async () => {
    if (!canRunGit()) return;
    await withDataHome(async () => {
      const { repository } = createRepositoryWithRemote();
      const fork = createTempDir();
      runGit(fork, ['init', '--bare']);
      const sha = publishForkHead(repository, fork, 'feature/login');
      await expect(createWorktree(repository, {
        ...forkWorktreeInput({ fork, worktreeName: 'pr-42-managed-transfer-required' }),
        contributorFork: true,
        expectedRevision: sha,
      }, { contributorProvenance: { compareAndSwap: vi.fn() } })).rejects.toMatchObject({
        code: 'CONTRIBUTOR_MANAGED_TRANSFER_REQUIRED', status: 409,
      });
      expect(getRemoteUrlOrNull(repository, 'pr-alice')).toBeNull();
    });
  }, 30_000);

  it('requires an explicit contributor transfer before worktree creation', async () => {
    if (!canRunGit()) return;

    await withDataHome(async () => {
      const { repository } = createRepositoryWithRemote();
      const missingFork = path.join(createTempDir(), 'missing-fork.git');
      const before = runGit(repository, ['worktree', 'list', '--porcelain']);

      await expect(createWorktree(repository, forkWorktreeInput({
        fork: missingFork,
        worktreeName: 'pr-42-unreachable',
      }))).rejects.toThrow(/not available locally/i);

      expect(runGit(repository, ['worktree', 'list', '--porcelain'])).toBe(before);
      expect(getRemoteUrlOrNull(repository, 'pr-alice')).toBeNull();

      const validation = await validateWorktreeCreate(repository, forkWorktreeInput({
        fork: missingFork,
        worktreeName: 'pr-42-unreachable',
      }));
      expect(validation.ok).toBe(false);
      expect(validation.errors.some((error) => /not available locally/i.test(error.message))).toBe(true);
    });
  }, 30_000);

  it('never overwrites an existing remote with a different contributor endpoint', async () => {
    if (!canRunGit()) return;

    await withDataHome(async () => {
      const { repository } = createRepositoryWithRemote();
      const originalFork = createTempDir();
      runGit(originalFork, ['init', '--bare']);
      runGit(repository, ['remote', 'add', 'pr-alice', originalFork]);
      const missingFork = path.join(createTempDir(), 'missing-fork.git');
      const marker = path.join(createTempDir(), 'set-url-used');
      const previousPath = process.env.PATH;
      const previousRealGit = process.env.REAL_GIT;
      const previousMarker = process.env.SET_URL_MARKER;
      if (process.platform !== 'win32') {
        const wrapperDirectory = createTempDir();
        const wrapper = path.join(wrapperDirectory, 'git');
        const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
        fs.writeFileSync(wrapper, `#!/bin/sh
if [ "$1" = -C ]; then cd "$2" || exit 128; shift 2; fi
if [ "$1" = "remote" ] && [ "$2" = "set-url" ]; then : > "$SET_URL_MARKER"; fi
exec "$REAL_GIT" "$@"
`);
        fs.chmodSync(wrapper, 0o755);
        process.env.PATH = `${wrapperDirectory}${path.delimiter}${previousPath || ''}`;
        process.env.REAL_GIT = realGit;
        process.env.SET_URL_MARKER = marker;
      }

      try {
        await expect(createWorktree(repository, forkWorktreeInput({
          fork: missingFork,
          worktreeName: 'pr-42-restore-remote',
        }))).rejects.toMatchObject({ code: 'CONTRIBUTOR_REMOTE_COLLISION', status: 409 });

        expect(getRemoteUrlOrNull(repository, 'pr-alice')).toBe(originalFork);
        expect(fs.existsSync(marker)).toBe(false);
      } finally {
        if (previousPath === undefined) delete process.env.PATH;
        else process.env.PATH = previousPath;
        if (previousRealGit === undefined) delete process.env.REAL_GIT;
        else process.env.REAL_GIT = previousRealGit;
        if (previousMarker === undefined) delete process.env.SET_URL_MARKER;
        else process.env.SET_URL_MARKER = previousMarker;
      }
    });
  }, 30_000);

  it('defers a same-repository change request branch to its transfer instead of reporting it missing', async () => {
    if (!canRunGit()) return;

    await withDataHome(async () => {
      const { repository } = createRepositoryWithRemote();
      const input = { ...forkWorktreeInput({ fork: repository, worktreeName: 'mr-7' }), changeRequestTransfer: true };

      // The head is not fetched yet; only the pending transfer is reported.
      const validation = await validateWorktreeCreate(repository, input);
      expect(validation.errors.map((error) => error.code)).toEqual(['contributor_transfer_unavailable']);
    });
  }, 30_000);

  // A worktree of this change request was removed earlier and left its local branch behind.
  const commitOnBranch = (repository, branch, file, start = 'next') => {
    runGit(repository, ['checkout', '-B', branch, start]);
    fs.writeFileSync(path.join(repository, file), `${file}\n`);
    runGit(repository, ['add', file]);
    runGit(repository, ['commit', '-m', file]);
    const sha = runGit(repository, ['rev-parse', 'HEAD']).trim();
    runGit(repository, ['checkout', 'next']);
    return sha;
  };
  const transferredSameRepositoryInput = (remote, worktreeName, expectedRevision) => ({
    mode: 'existing',
    branchName: 'feature/login',
    worktreeName,
    existingBranch: 'remotes/origin/feature/login',
    ensureRemoteName: 'origin',
    ensureRemoteUrl: remote,
    changeRequestTransfer: true,
    contributorTransferComplete: true,
    expectedRevision,
  });

  it('moves a leftover change request branch that trails the head, without a backup', async () => {
    if (!canRunGit()) return;

    await withDataHome(async () => {
      const { remote, repository } = createRepositoryWithRemote();
      const leftover = commitOnBranch(repository, 'feature/login', 'FIRST.md');
      const head = commitOnBranch(repository, 'head-source', 'SECOND.md', leftover);
      runGit(repository, ['update-ref', 'refs/remotes/origin/feature/login', head]);

      const created = await createWorktree(repository, transferredSameRepositoryInput(remote, 'pr-7-behind', head));

      expect(created.branch).toBe('feature/login');
      expect(created.branchBackup).toBeUndefined();
      expect(runGit(created.path, ['rev-parse', 'HEAD']).trim()).toBe(head);
      expect(runGit(repository, ['branch', '--list', 'feature/login-backup-*']).trim()).toBe('');
    });
  }, 30_000);

  it('keeps a diverged leftover change request branch in a backup before moving it to the head', async () => {
    if (!canRunGit()) return;

    await withDataHome(async () => {
      const { remote, repository } = createRepositoryWithRemote();
      const leftover = commitOnBranch(repository, 'feature/login', 'OLD.md');
      const head = commitOnBranch(repository, 'rebased', 'REBASED.md');
      runGit(repository, ['update-ref', 'refs/remotes/origin/feature/login', head]);

      const created = await createWorktree(repository, {
        ...transferredSameRepositoryInput(remote, 'pr-7-diverged', head),
        returnAfterDirectoryCreated: true,
      });

      const backup = `feature/login-backup-${leftover.slice(0, 7)}`;
      expect(created.branchBackup).toBe(backup);
      expect(runGit(repository, ['rev-parse', `refs/heads/${backup}`]).trim()).toBe(leftover);
      await expect.poll(() => getWorktreeBootstrapStatus(created.path).then((status) => status.status), {
        timeout: 5_000,
      }).toBe('ready');
      expect(runGit(created.path, ['rev-parse', 'HEAD']).trim()).toBe(head);
      expect(runGit(created.path, ['branch', '--show-current']).trim()).toBe('feature/login');
    });
  }, 30_000);

  it('rejects a fork branch that moved away from the requested PR head revision', async () => {
    if (!canRunGit()) return;

    await withDataHome(async () => {
      const { repository } = createRepositoryWithRemote();
      const fork = createTempDir();
      runGit(fork, ['init', '--bare']);
      const actualRevision = publishForkHead(repository, fork, 'feature/login');
      runGit(repository, ['update-ref', 'refs/remotes/pr-alice/feature/login', actualRevision]);
      const input = {
        ...forkWorktreeInput({ fork, worktreeName: 'pr-42-stale' }),
        expectedRevision: '1111111111111111111111111111111111111111',
      };

      const validation = await validateWorktreeCreate(repository, input);
      expect(validation.ok).toBe(false);
      expect(validation.errors.some((error) => /revision does not match/i.test(error.message))).toBe(true);
      await expect(createWorktree(repository, input)).rejects.toThrow(/revision does not match/i);
    });
  }, 30_000);

  it('creates from the verified revision when the remote-tracking ref moves before worktree add', async () => {
    if (!canRunGit() || process.platform === 'win32') return;

    await withDataHome(async () => {
      const { repository } = createRepositoryWithRemote();
      const fork = createTempDir();
      runGit(fork, ['init', '--bare']);
      const expectedRevision = publishForkHead(repository, fork, 'feature/login');
      runGit(repository, ['update-ref', 'refs/remotes/pr-alice/feature/login', expectedRevision]);

      fs.writeFileSync(path.join(repository, 'FORK.md'), '# moved\n');
      runGit(repository, ['add', 'FORK.md']);
      runGit(repository, ['commit', '-m', 'move tracking ref during worktree creation']);
      const movedRevision = runGit(repository, ['rev-parse', 'HEAD']).trim();

      const wrapperDirectory = createTempDir();
      const marker = path.join(wrapperDirectory, 'moved');
      const wrapper = path.join(wrapperDirectory, 'git');
      const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
      fs.writeFileSync(wrapper, `#!/bin/sh
if [ "$1" = -C ]; then cd "$2" || exit 128; shift 2; fi
if [ "$1" = "worktree" ] && [ "$2" = "add" ] && [ ! -e "$RACE_MARKER" ]; then
  : > "$RACE_MARKER"
  "$REAL_GIT" -C "$RACE_REPOSITORY" update-ref "$RACE_REF" "$RACE_REVISION" || exit $?
fi
exec "$REAL_GIT" "$@"
`);
      fs.chmodSync(wrapper, 0o755);

      const previousEnvironment = {
        PATH: process.env.PATH,
        REAL_GIT: process.env.REAL_GIT,
        RACE_MARKER: process.env.RACE_MARKER,
        RACE_REPOSITORY: process.env.RACE_REPOSITORY,
        RACE_REF: process.env.RACE_REF,
        RACE_REVISION: process.env.RACE_REVISION,
      };
      Object.assign(process.env, {
        PATH: `${wrapperDirectory}${path.delimiter}${process.env.PATH || ''}`,
        REAL_GIT: realGit,
        RACE_MARKER: marker,
        RACE_REPOSITORY: repository,
        RACE_REF: 'refs/remotes/pr-alice/feature/login',
        RACE_REVISION: movedRevision,
      });

      try {
        const created = await createWorktree(repository, {
          ...forkWorktreeInput({ fork, worktreeName: 'pr-42-race' }),
          expectedRevision,
        });

        expect(fs.existsSync(marker)).toBe(true);
        expect(runGit(created.path, ['rev-parse', 'HEAD']).trim()).toBe(expectedRevision);
        expect(created.branch).toBe('feature/login');
      } finally {
        for (const [key, value] of Object.entries(previousEnvironment)) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
      }
    });
  }, 30_000);

  it('does not write upstream tracking when the upstream ref cannot be fetched', async () => {
    if (!canRunGit()) return;

    await withDataHome(async () => {
      const { repository } = createRepositoryWithRemote();
      runGit(repository, ['branch', 'feature/tracking']);
      const emptyRemote = createTempDir();
      runGit(emptyRemote, ['init', '--bare']);
      runGit(repository, ['remote', 'add', 'broken-upstream', emptyRemote]);

      const created = await createWorktree(repository, {
        mode: 'existing',
        branchName: 'feature/tracking-wt',
        worktreeName: 'feature-tracking-wt',
        existingBranch: 'feature/tracking',
        setUpstream: true,
        upstreamRemote: 'broken-upstream',
        upstreamBranch: 'does-not-exist',
      });

      await expect.poll(
        () => getWorktreeBootstrapStatus(created.path).then((status) => status.status === 'ready' || status.status === 'failed'),
        { timeout: 5_000 }
      ).toBe(true);

      expect(getBranchTrackingRemote(created.path, 'feature/tracking-wt')).toBe('');
    });
  }, 30_000);
});

describe('contributor checkout trust inspection', () => {
  it('inspects the effective relative hooksPath from the worktree directory', async () => {
    const { repository } = createRepositoryWithRemote();
    const hooksDirectory = path.join(repository, 'trusted-hooks');
    fs.mkdirSync(hooksDirectory);
    const hookPath = path.join(hooksDirectory, 'post-checkout');
    fs.writeFileSync(hookPath, '#!/bin/sh\nexit 0\n');
    fs.chmodSync(hookPath, 0o755);
    runGit(repository, ['config', 'core.hooksPath', 'trusted-hooks']);
    const sourceSha = runGit(repository, ['rev-parse', 'HEAD']).trim();

    const inspection = await inspectContributorCheckoutActions(repository, {
      sourceSha, projectId: 'missing_project', setupCommand: '',
    });

    expect(inspection.actions).toEqual([expect.objectContaining({
      kind: 'post-checkout-hook', path: hookPath,
    })]);
  });

  it('binds checkout trust to the hook invocation path as well as its bytes', async () => {
    const { repository } = createRepositoryWithRemote();
    const firstDirectory = path.join(repository, 'first-hooks');
    const secondDirectory = path.join(repository, 'second-hooks');
    fs.mkdirSync(firstDirectory);
    fs.mkdirSync(secondDirectory);
    for (const directory of [firstDirectory, secondDirectory]) {
      const hookPath = path.join(directory, 'post-checkout');
      fs.writeFileSync(hookPath, '#!/bin/sh\nexit 0\n');
      fs.chmodSync(hookPath, 0o755);
    }
    const sourceSha = runGit(repository, ['rev-parse', 'HEAD']).trim();
    const provenance = { sourceSha, projectId: 'missing_project', setupCommand: '' };
    runGit(repository, ['config', 'core.hooksPath', 'first-hooks']);
    const first = await inspectContributorCheckoutActions(repository, provenance);
    runGit(repository, ['config', 'core.hooksPath', 'second-hooks']);
    const second = await inspectContributorCheckoutActions(repository, provenance);

    expect(first.actions[0].contentDigest).toBe(second.actions[0].contentDigest);
    expect(first.digest).not.toBe(second.digest);
  });
});

// ---------------------------------------------------------------------------
// Option-like remote names
// ---------------------------------------------------------------------------

describe('git remote arguments with option-like names', () => {
  const OPTION_LIKE_REMOTE = '--mirror';

  const withDataHome = async (test) => {
    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    const dataHome = createTempDir();
    process.env.XDG_DATA_HOME = dataHome;
    try {
      await test(dataHome);
    } finally {
      if (previousXdgDataHome === undefined) {
        delete process.env.XDG_DATA_HOME;
      } else {
        process.env.XDG_DATA_HOME = previousXdgDataHome;
      }
    }
  };

  const addOptionLikeRemote = (repository, remoteUrl, { fetch = true } = {}) => {
    runGit(repository, ['remote', 'add', '--', OPTION_LIKE_REMOTE, remoteUrl]);
    if (fetch) {
      runGit(repository, ['fetch', '--', OPTION_LIKE_REMOTE]);
    }
  };

  it('creates a worktree with a remote whose name looks like an option', async () => {
    if (!canRunGit()) return;

    await withDataHome(async () => {
      const { remote, repository } = createRepositoryWithRemote();

      const created = await createWorktree(repository, {
        mode: 'new',
        branchName: 'openchamber/option-like-remote',
        worktreeName: 'option-like-remote',
        ensureRemoteName: OPTION_LIKE_REMOTE,
        ensureRemoteUrl: remote,
      });

      expect(created.branch).toBe('openchamber/option-like-remote');
      expect(runGit(repository, ['remote', 'get-url', '--', OPTION_LIKE_REMOTE]).trim()).toBe(remote);
    });
  }, 30_000);

  it('removes an option-like remote', async () => {
    if (!canRunGit()) return;

    const { remote, repository } = createRepositoryWithRemote();
    addOptionLikeRemote(repository, remote, { fetch: false });

    await removeRemote(repository, { remote: OPTION_LIKE_REMOTE });

    expect(runGit(repository, ['remote']).split('\n').map((line) => line.trim())).not.toContain(OPTION_LIKE_REMOTE);
  }, 30_000);

  it('validates a start ref and upstream on an option-like remote', async () => {
    if (!canRunGit()) return;

    await withDataHome(async () => {
      const { remote, repository } = createRepositoryWithRemote();
      fs.writeFileSync(path.join(repository, 'OPTION.md'), '# option\n');
      runGit(repository, ['add', 'OPTION.md']);
      runGit(repository, ['commit', '-m', 'option-like branch']);
      runGit(repository, ['push', '--', remote, 'HEAD:refs/heads/feature/option-like']);
      addOptionLikeRemote(repository, remote);

      const validation = await validateWorktreeCreate(repository, {
        mode: 'new',
        branchName: 'feature/option-like-worktree',
        worktreeName: 'option-like-worktree',
        startRef: `remotes/${OPTION_LIKE_REMOTE}/feature/option-like`,
        setUpstream: true,
        upstreamRemote: OPTION_LIKE_REMOTE,
        upstreamBranch: 'feature/option-like',
      });

      expect(validation.errors).toEqual([]);
      expect(validation.ok).toBe(true);
    });
  }, 30_000);

  it('creates a worktree from an option-like remote start ref', async () => {
    if (!canRunGit()) return;

    await withDataHome(async () => {
      const { remote, repository } = createRepositoryWithRemote();
      fs.writeFileSync(path.join(repository, 'OPTION.md'), '# option\n');
      runGit(repository, ['add', 'OPTION.md']);
      runGit(repository, ['commit', '-m', 'option-like start ref']);
      const sha = runGit(repository, ['rev-parse', 'HEAD']).trim();
      runGit(repository, ['push', '--', remote, 'HEAD:refs/heads/feature/option-like']);
      addOptionLikeRemote(repository, remote, { fetch: false });

      const created = await createWorktree(repository, {
        mode: 'new',
        branchName: 'openchamber/option-like-start-ref',
        worktreeName: 'option-like-start-ref',
        startRef: `remotes/${OPTION_LIKE_REMOTE}/feature/option-like`,
      });

      expect(created.branch).toBe('openchamber/option-like-start-ref');
      expect(runGit(created.path, ['rev-parse', 'HEAD']).trim()).toBe(sha);
      await expect.poll(
        () => getWorktreeBootstrapStatus(created.path).then((status) => status.status === 'ready' || status.status === 'failed'),
        { timeout: 5_000 }
      ).toBe(true);
    });
  }, 30_000);

  it('lists branches without treating an option-like remote as an option', async () => {
    if (!canRunGit()) return;

    const { remote, repository } = createRepositoryWithRemote();
    addOptionLikeRemote(repository, remote);
    runGit(repository, ['symbolic-ref', 'refs/remotes/--mirror/HEAD', 'refs/remotes/--mirror/react']);
    const head = runGit(repository, ['rev-parse', 'HEAD']).trim();
    runGit(repository, ['update-ref', `refs/remotes/${OPTION_LIKE_REMOTE}/gone`, head]);

    const branches = await getBranches(repository, { remote: 'live' });

    expect(branches.all).toContain(`remotes/${OPTION_LIKE_REMOTE}/react`);
    expect(branches.all).not.toContain(`remotes/${OPTION_LIKE_REMOTE}/gone`);
    expect(branches.defaultBranches[OPTION_LIKE_REMOTE]).toBe('react');
  }, 30_000);

  it('does not interpret an option-like ensureRemoteUrl as a git option when validating', async () => {
    if (!canRunGit()) return;

    await withDataHome(async () => {
      const { repository } = createRepositoryWithRemote();
      const markerPath = path.join(createTempDir(), 'upload-pack-ran.marker');
      const scriptPath = path.join(createTempDir(), 'upload-pack-probe.sh');
      fs.writeFileSync(scriptPath, `#!/bin/sh\ntouch ${JSON.stringify(markerPath)}\nexit 1\n`);
      fs.chmodSync(scriptPath, 0o755);

      const validation = await validateWorktreeCreate(repository, {
        mode: 'existing',
        branchName: 'feature/login-wt',
        worktreeName: 'feature-login-wt',
        existingBranch: 'remotes/pr-alice/feature/login',
        ensureRemoteName: 'pr-alice',
        ensureRemoteUrl: `--upload-pack=${scriptPath}`,
      });

      expect(fs.existsSync(markerPath)).toBe(false);
      expect(validation.ok).toBe(false);
    });
  }, 30_000);
});

// ---------------------------------------------------------------------------
// removeWorktree
// ---------------------------------------------------------------------------

describe('removeWorktree', () => {
  const createRemovalWorktree = () => {
    const repo = fs.realpathSync(createTempDir());
    const worktree = path.join(fs.realpathSync(createTempDir()), 'linked');
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
    runGit(repo, ['add', 'README.md']);
    runGit(repo, ['commit', '-m', 'init']);
    runGit(repo, ['worktree', 'add', '-b', 'feature/remove', worktree]);
    const gitEntry = path.join(worktree, '.git');
    const metadata = fs.realpathSync(fs.readFileSync(gitEntry, 'utf8').slice('gitdir: '.length).trim());
    return { repo, worktree, gitEntry, metadata };
  };

  const installGitDirectoryLink = ({ worktree, gitEntry, metadata }, absolute = false) => {
    const linkTarget = absolute ? metadata : path.relative(worktree, metadata);
    fs.unlinkSync(gitEntry);
    fs.symlinkSync(linkTarget, gitEntry, 'dir');
    return linkTarget;
  };

  const interceptGitFileReplacement = (gitEntry, afterReplacement) => {
    const link = fs.promises.link.bind(fs.promises);
    let intercepted = false;
    return vi.spyOn(fs.promises, 'link').mockImplementation(async (source, destination) => {
      await link(source, destination);
      if (destination === gitEntry && !intercepted) {
        intercepted = true;
        afterReplacement();
      }
    });
  };

  it('removes a registered worktree with a relative .git directory symlink', async () => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    installGitDirectoryLink(fixture);

    await expect(removeWorktree(fixture.repo, {
      directory: fixture.worktree,
      deleteLocalBranch: true,
    })).resolves.toBe(true);

    expect(fs.existsSync(fixture.worktree)).toBe(false);
    expect(fs.existsSync(fixture.metadata)).toBe(false);
    expect(() => runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/feature/remove'])).toThrow();
    expect(runGit(fixture.repo, ['worktree', 'list', '--porcelain'])).not.toContain(fixture.worktree);
  });

  it('removes an absolute .git directory symlink only after instance disposal', async () => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    const linkTarget = installGitDirectoryLink(fixture, true);
    const disposalStates = [];

    await expect(removeWorktree(fixture.repo, {
      directory: fixture.worktree,
      disposeInstance: async (directory) => {
        disposalStates.push({
          directory,
          linkTarget: fs.readlinkSync(fixture.gitEntry),
          metadataExists: fs.existsSync(fixture.metadata),
          branch: runGit(directory, ['rev-parse', '--abbrev-ref', 'HEAD']).trim(),
        });
      },
    })).resolves.toBe(true);

    expect(disposalStates).toEqual([{
      directory: fixture.worktree,
      linkTarget,
      metadataExists: true,
      branch: 'feature/remove',
    }]);
    expect(fs.existsSync(fixture.worktree)).toBe(false);
    expect(fs.existsSync(fixture.metadata)).toBe(false);
    expect(runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/feature/remove'])).toContain('refs/heads/feature/remove');
  });

  it.each([false, true])('removes a standard .git file with deleteLocalBranch=%s', async (deleteLocalBranch) => {
    if (!canRunGit()) return;
    const fixture = createRemovalWorktree();
    expect(fs.lstatSync(fixture.gitEntry).isFile()).toBe(true);
    const renameSpy = vi.spyOn(fs.promises, 'rename');
    try {
      await expect(removeWorktree(fixture.repo, {
        directory: fixture.worktree,
        deleteLocalBranch,
      })).resolves.toBe(true);
      expect(renameSpy).not.toHaveBeenCalled();
    } finally {
      renameSpy.mockRestore();
    }

    expect(fs.existsSync(fixture.worktree)).toBe(false);
    expect(fs.existsSync(fixture.metadata)).toBe(false);
    if (deleteLocalBranch) {
      expect(() => runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/feature/remove'])).toThrow();
    } else {
      expect(runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/feature/remove'])).toContain('refs/heads/feature/remove');
    }
  });

  it('keeps a branch another checkout holds and still removes the worktree', async () => {
    if (!canRunGit()) return;
    const fixture = createRemovalWorktree();
    runGit(fixture.worktree, ['checkout', '--ignore-other-worktrees', 'main']);

    await expect(removeWorktree(fixture.repo, {
      directory: fixture.worktree,
      deleteLocalBranch: true,
    })).resolves.toBe(true);

    expect(fs.existsSync(fixture.worktree)).toBe(false);
    expect(runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/main'])).toContain('refs/heads/main');
  });

  it('keeps the branch a remote names as its default', async () => {
    if (!canRunGit()) return;
    const fixture = createRemovalWorktree();
    runGit(fixture.repo, ['checkout', '-b', 'other']);
    runGit(fixture.worktree, ['checkout', 'main']);
    runGit(fixture.repo, ['update-ref', 'refs/remotes/origin/main', 'main']);
    runGit(fixture.repo, ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main']);

    await expect(removeWorktree(fixture.repo, {
      directory: fixture.worktree,
      deleteLocalBranch: true,
    })).resolves.toBe(true);

    expect(fs.existsSync(fixture.worktree)).toBe(false);
    expect(runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/main'])).toContain('refs/heads/main');
  });

  it.each(['file', 'symlink'])('preserves a concurrent .git %s installed before conversion claims the entry', async (kind) => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    const originalTarget = installGitDirectoryLink(fixture);
    const concurrentContents = kind === 'file'
      ? `gitdir: ${fixture.metadata}\nconcurrent entry must survive\n`
      : `./${originalTarget}`;
    runGit(fixture.repo, ['worktree', 'lock', fixture.worktree]);
    const branchHead = runGit(fixture.repo, ['rev-parse', 'feature/remove']).trim();
    const rename = fs.promises.rename.bind(fs.promises);
    let injected = false;
    const renameSpy = vi.spyOn(fs.promises, 'rename').mockImplementation(async (source, destination) => {
      const changesGitEntry = (source === fixture.gitEntry && destination.startsWith(`${fixture.gitEntry}.openchamber-`))
        || (destination === fixture.gitEntry && source.startsWith(`${fixture.gitEntry}.openchamber-`));
      if (!injected && changesGitEntry && fs.lstatSync(fixture.gitEntry).isSymbolicLink()) {
        injected = true;
        execFileSync(process.execPath, ['-e', `
          const fs = require('node:fs');
          const [entry, kind, contents] = process.argv.slice(1);
          const staged = entry + '.concurrent';
          if (kind === 'file') fs.writeFileSync(staged, contents, { flag: 'wx' });
          else fs.symlinkSync(contents, staged, 'dir');
          fs.renameSync(staged, entry);
        `, fixture.gitEntry, kind, concurrentContents], { stdio: 'pipe', timeout: 10_000 });
      }
      await rename(source, destination);
    });
    try {
      await expect(removeWorktree(fixture.repo, {
        directory: fixture.worktree,
        deleteLocalBranch: true,
      })).rejects.toThrow();
    } finally {
      renameSpy.mockRestore();
    }

    expect(injected).toBe(true);
    const entry = fs.lstatSync(fixture.gitEntry);
    if (kind === 'file') {
      expect(entry.isFile()).toBe(true);
      expect(fs.readFileSync(fixture.gitEntry, 'utf8')).toBe(concurrentContents);
    } else {
      expect(entry.isSymbolicLink()).toBe(true);
      expect(fs.readlinkSync(fixture.gitEntry)).toBe(concurrentContents);
    }
    expect(fs.existsSync(fixture.metadata)).toBe(true);
    expect(runGit(fixture.repo, ['rev-parse', 'feature/remove']).trim()).toBe(branchHead);
    expect(fs.readdirSync(fixture.worktree).sort()).toEqual(['.git', 'README.md']);
  });

  it.each(['file', 'symlink'])('preserves a newer .git %s created during exclusive installation', async (kind) => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    const originalTarget = installGitDirectoryLink(fixture);
    const concurrentContents = kind === 'file' ? 'newest concurrent gitdir file\n' : `./${originalTarget}`;
    runGit(fixture.repo, ['worktree', 'lock', fixture.worktree]);
    const link = fs.promises.link.bind(fs.promises);
    let injected = false;
    const linkSpy = vi.spyOn(fs.promises, 'link').mockImplementation(async (source, destination) => {
      if (!injected && destination === fixture.gitEntry) {
        injected = true;
        if (kind === 'file') fs.writeFileSync(destination, concurrentContents, { flag: 'wx' });
        else fs.symlinkSync(concurrentContents, destination, 'dir');
      }
      await link(source, destination);
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(removeWorktree(fixture.repo, {
        directory: fixture.worktree,
        deleteLocalBranch: true,
      })).rejects.toThrow();
      expect(injected).toBe(true);
      if (kind === 'file') expect(fs.readFileSync(fixture.gitEntry, 'utf8')).toBe(concurrentContents);
      else expect(fs.readlinkSync(fixture.gitEntry)).toBe(concurrentContents);
      const claims = fs.readdirSync(fixture.worktree).filter(name => name.startsWith('.git.openchamber-'));
      expect(claims).toHaveLength(1);
      const claim = path.join(fixture.worktree, claims[0]);
      expect(fs.readlinkSync(claim)).toBe(originalTarget);
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(claim));
      expect(fs.existsSync(fixture.metadata)).toBe(true);
      expect(runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/feature/remove'])).toContain('refs/heads/feature/remove');
    } finally {
      linkSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it('leaves the original .git entry untouched when preparation cannot claim it', async () => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    const originalTarget = installGitDirectoryLink(fixture);
    const rename = fs.promises.rename.bind(fs.promises);
    const renameSpy = vi.spyOn(fs.promises, 'rename').mockImplementation(async (source, destination) => {
      if (source === fixture.gitEntry) throw new Error('claim denied');
      await rename(source, destination);
    });
    try {
      await expect(removeWorktree(fixture.repo, {
        directory: fixture.worktree,
        deleteLocalBranch: true,
      })).rejects.toThrow();
    } finally {
      renameSpy.mockRestore();
    }
    expect(fs.readlinkSync(fixture.gitEntry)).toBe(originalTarget);
    expect(fs.readdirSync(fixture.worktree).sort()).toEqual(['.git', 'README.md']);
    expect(fs.existsSync(fixture.metadata)).toBe(true);
    expect(runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/feature/remove'])).toContain('refs/heads/feature/remove');
  });

  it('retains the claimed symlink when preparation cannot install or restore .git', async () => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    const originalTarget = installGitDirectoryLink(fixture);
    runGit(fixture.repo, ['worktree', 'lock', fixture.worktree]);
    const installationError = new Error('installation denied');
    const linkSpy = vi.spyOn(fs.promises, 'link').mockRejectedValue(installationError);
    const symlinkSpy = vi.spyOn(fs.promises, 'symlink').mockRejectedValue(new Error('restoration denied'));
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(removeWorktree(fixture.repo, {
        directory: fixture.worktree,
        deleteLocalBranch: true,
      })).rejects.toBe(installationError);
      expect(fs.lstatSync(fixture.gitEntry, { throwIfNoEntry: false })).toBeUndefined();
      const claims = fs.readdirSync(fixture.worktree).filter(name => name.startsWith('.git.openchamber-'));
      expect(claims).toHaveLength(1);
      const claim = path.join(fixture.worktree, claims[0]);
      expect(fs.readlinkSync(claim)).toBe(originalTarget);
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(claim));
      expect(fs.existsSync(fixture.metadata)).toBe(true);
      expect(runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/feature/remove'])).toContain('refs/heads/feature/remove');
    } finally {
      linkSpy.mockRestore();
      symlinkSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it.each(['worktree', 'metadata'])('does not recreate a %s removed after the preparation claim', async (kind) => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    const originalTarget = installGitDirectoryLink(fixture);
    const removedPath = kind === 'worktree' ? fixture.worktree : fixture.metadata;
    const rename = fs.promises.rename.bind(fs.promises);
    let claimedEntry;
    const renameSpy = vi.spyOn(fs.promises, 'rename').mockImplementation(async (source, destination) => {
      const claimsSymlink = source === fixture.gitEntry && fs.lstatSync(source).isSymbolicLink();
      await rename(source, destination);
      if (claimsSymlink) {
        claimedEntry = destination;
        fs.rmSync(removedPath, { recursive: true, force: true });
      }
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(removeWorktree(fixture.repo, {
        directory: fixture.worktree,
        deleteLocalBranch: true,
      })).rejects.toThrow();
      expect(claimedEntry).toBeDefined();
      expect(fs.existsSync(removedPath)).toBe(false);
      expect(fs.lstatSync(fixture.gitEntry, { throwIfNoEntry: false })).toBeUndefined();
      if (kind === 'metadata') expect(fs.readlinkSync(claimedEntry)).toBe(originalTarget);
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(claimedEntry));
      expect(runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/feature/remove'])).toContain('refs/heads/feature/remove');
    } finally {
      renameSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it.each([false, true])('restores the exact .git symlink target after locked removal fails, absolute=%s', async (absolute) => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    let linkTarget = installGitDirectoryLink(fixture, absolute);
    if (!absolute) {
      fs.unlinkSync(fixture.gitEntry);
      linkTarget = `.//${linkTarget}`;
      fs.symlinkSync(linkTarget, fixture.gitEntry, 'dir');
    }
    const branchHead = runGit(fixture.repo, ['rev-parse', 'feature/remove']).trim();
    runGit(fixture.repo, ['worktree', 'lock', fixture.worktree]);

    const replacementStates = [];
    const recordReplacement = () => replacementStates.push({
      kind: fs.lstatSync(fixture.gitEntry).isSymbolicLink() ? 'symlink' : 'file',
      metadataExists: fs.existsSync(fixture.metadata),
    });
    const link = fs.promises.link.bind(fs.promises);
    const linkSpy = vi.spyOn(fs.promises, 'link').mockImplementation(async (source, destination) => {
      await link(source, destination);
      if (destination === fixture.gitEntry) recordReplacement();
    });
    const symlink = fs.promises.symlink.bind(fs.promises);
    const symlinkSpy = vi.spyOn(fs.promises, 'symlink').mockImplementation(async (target, destination, type) => {
      await symlink(target, destination, type);
      if (destination === fixture.gitEntry) recordReplacement();
    });
    try {
      await expect(removeWorktree(fixture.repo, {
        directory: fixture.worktree,
        deleteLocalBranch: true,
      })).rejects.toThrow(/locked/);
    } finally {
      linkSpy.mockRestore();
      symlinkSpy.mockRestore();
    }

    expect(replacementStates).toEqual([
      { kind: 'file', metadataExists: true },
      { kind: 'symlink', metadataExists: true },
    ]);
    expect(fs.readlinkSync(fixture.gitEntry)).toBe(linkTarget);
    expect(fs.readFileSync(path.join(fixture.metadata, 'commondir'), 'utf8')).toBe('../..\n');
    expect(fs.readFileSync(path.join(fixture.metadata, 'gitdir'), 'utf8').trim()).toBe(fixture.gitEntry);
    expect(fs.readFileSync(path.join(fixture.worktree, 'README.md'), 'utf8')).toBe('# Test\n');
    expect(runGit(fixture.repo, ['rev-parse', 'feature/remove']).trim()).toBe(branchHead);
    expect(fs.readdirSync(fixture.worktree).sort()).toEqual(['.git', 'README.md']);
  });

  it.each(['edited file', 'replacement file', 'symlink'])('does not overwrite a concurrent .git %s after removal fails', async (kind) => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    installGitDirectoryLink(fixture);
    runGit(fixture.repo, ['worktree', 'lock', fixture.worktree]);
    let concurrentEntry;
    let concurrentContents;
    const renameSpy = interceptGitFileReplacement(fixture.gitEntry, () => {
      const contents = fs.readFileSync(fixture.gitEntry, 'utf8');
      expect(contents).toBe(`gitdir: ${fixture.metadata}\n`);
      if (kind === 'edited file') {
        fs.writeFileSync(fixture.gitEntry, `${contents}concurrent change\n`);
      } else if (kind === 'replacement file') {
        const replacement = path.join(fixture.worktree, 'replacement');
        fs.writeFileSync(replacement, contents);
        fs.renameSync(replacement, fixture.gitEntry);
      } else {
        fs.unlinkSync(fixture.gitEntry);
        fs.symlinkSync(fixture.metadata, fixture.gitEntry, 'dir');
      }
      concurrentEntry = fs.lstatSync(fixture.gitEntry);
      concurrentContents = kind === 'symlink'
        ? fs.readlinkSync(fixture.gitEntry) : fs.readFileSync(fixture.gitEntry, 'utf8');
    });
    try {
      await expect(removeWorktree(fixture.repo, {
        directory: fixture.worktree,
        deleteLocalBranch: true,
      })).rejects.toThrow(/locked/);
    } finally {
      renameSpy.mockRestore();
    }

    expect(fs.lstatSync(fixture.gitEntry).ino).toBe(concurrentEntry.ino);
    expect(kind === 'symlink' ? fs.readlinkSync(fixture.gitEntry) : fs.readFileSync(fixture.gitEntry, 'utf8')).toBe(concurrentContents);
    expect(runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/feature/remove'])).toContain('refs/heads/feature/remove');
    expect(fs.readdirSync(fixture.worktree).sort()).toEqual(['.git', 'README.md']);
  });

  it.each(['worktree', 'metadata', '.git'])('does not recreate a %s deleted during failed removal', async (kind) => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    installGitDirectoryLink(fixture);
    runGit(fixture.repo, ['worktree', 'lock', fixture.worktree]);
    const removedPath = kind === 'worktree' ? fixture.worktree
      : kind === 'metadata' ? fixture.metadata : fixture.gitEntry;
    const renameSpy = interceptGitFileReplacement(fixture.gitEntry, () => {
      fs.rmSync(removedPath, { recursive: true, force: true });
    });
    try {
      await expect(removeWorktree(fixture.repo, {
        directory: fixture.worktree,
        deleteLocalBranch: true,
      })).rejects.toThrow();
    } finally {
      renameSpy.mockRestore();
    }

    expect(fs.existsSync(removedPath)).toBe(false);
    if (kind === 'metadata') {
      expect(fs.lstatSync(fixture.gitEntry).isFile()).toBe(true);
      expect(fs.readFileSync(fixture.gitEntry, 'utf8')).toBe(`gitdir: ${fixture.metadata}\n`);
    }
    expect(runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/feature/remove'])).toContain('refs/heads/feature/remove');
  });

  it('does not overwrite a .git edit made while rollback is being prepared', async () => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    installGitDirectoryLink(fixture);
    runGit(fixture.repo, ['worktree', 'lock', fixture.worktree]);
    const symlink = fs.promises.symlink.bind(fs.promises);
    const symlinkSpy = vi.spyOn(fs.promises, 'symlink').mockImplementation(async (target, destination, type) => {
      if (path.dirname(destination) === fixture.worktree) {
        fs.writeFileSync(fixture.gitEntry, 'concurrent gitdir file\n');
      }
      await symlink(target, destination, type);
    });
    try {
      await expect(removeWorktree(fixture.repo, {
        directory: fixture.worktree,
        deleteLocalBranch: true,
      })).rejects.toThrow(/locked/);
    } finally {
      symlinkSpy.mockRestore();
    }

    expect(fs.readFileSync(fixture.gitEntry, 'utf8')).toBe('concurrent gitdir file\n');
    expect(fs.readdirSync(fixture.worktree).sort()).toEqual(['.git', 'README.md']);
    expect(runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/feature/remove'])).toContain('refs/heads/feature/remove');
  });

  it.each(['edit', 'delete'])('preserves a concurrent .git %s at the rollback rename boundary', async (change) => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    installGitDirectoryLink(fixture);
    runGit(fixture.repo, ['worktree', 'lock', fixture.worktree]);
    const rename = fs.promises.rename.bind(fs.promises);
    let injected = false;
    const renameSpy = vi.spyOn(fs.promises, 'rename').mockImplementation(async (source, destination) => {
      const claimsEntry = source === fixture.gitEntry && fs.lstatSync(source).isFile();
      if (!injected && claimsEntry) {
        injected = true;
        if (change === 'edit') fs.writeFileSync(fixture.gitEntry, 'concurrent gitdir contents\n');
        else fs.unlinkSync(fixture.gitEntry);
      }
      await rename(source, destination);
    });
    try {
      await expect(removeWorktree(fixture.repo, {
        directory: fixture.worktree,
        deleteLocalBranch: true,
      })).rejects.toThrow(/locked/);
    } finally {
      renameSpy.mockRestore();
    }

    expect(injected).toBe(true);
    const entry = fs.lstatSync(fixture.gitEntry, { throwIfNoEntry: false });
    if (change === 'edit') {
      expect(entry?.isFile()).toBe(true);
      expect(fs.readFileSync(fixture.gitEntry, 'utf8')).toBe('concurrent gitdir contents\n');
    } else {
      expect(entry).toBeUndefined();
    }
    expect(fs.readdirSync(fixture.worktree).sort()).toEqual(change === 'edit' ? ['.git', 'README.md'] : ['README.md']);
    expect(fs.existsSync(fixture.metadata)).toBe(true);
    expect(runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/feature/remove'])).toContain('refs/heads/feature/remove');
  });

  it.each(['directory', 'file', 'dangling'])('restores a claimed concurrent %s symlink when hardlinks follow source symlinks', async (kind) => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    installGitDirectoryLink(fixture);
    runGit(fixture.repo, ['worktree', 'lock', fixture.worktree]);
    const target = kind === 'directory' ? fixture.metadata : path.join(fixture.repo, 'concurrent.gitdir');
    const contents = `gitdir: ${fixture.metadata}\n`;
    if (kind === 'file') fs.writeFileSync(target, contents);
    const linkTarget = Buffer.from(`.//${path.relative(fixture.worktree, target)}`);
    const rename = fs.promises.rename.bind(fs.promises);
    let claimedEntry;
    const renameSpy = vi.spyOn(fs.promises, 'rename').mockImplementation(async (source, destination) => {
      if (source === fixture.gitEntry && fs.lstatSync(source).isFile()) {
        claimedEntry = destination;
        fs.unlinkSync(source);
        fs.symlinkSync(linkTarget, source, kind === 'directory' ? 'dir' : 'file');
      }
      await rename(source, destination);
    });
    const link = fs.promises.link.bind(fs.promises);
    // Darwin link(2) follows its source symlink; use real filesystem operations
    // with that behaviour so this recovery case runs on Linux too.
    const linkSpy = vi.spyOn(fs.promises, 'link').mockImplementation(async (source, destination) => {
      await link(await fs.promises.realpath(source), destination);
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(removeWorktree(fixture.repo, {
        directory: fixture.worktree,
        deleteLocalBranch: true,
      })).rejects.toThrow(/locked/);
      expect(claimedEntry).toBeDefined();
      expect(fs.lstatSync(fixture.gitEntry, { throwIfNoEntry: false })?.isSymbolicLink()).toBe(true);
      expect(fs.readlinkSync(fixture.gitEntry, { encoding: 'buffer' })).toEqual(linkTarget);
      expect(fs.lstatSync(claimedEntry, { throwIfNoEntry: false })).toBeUndefined();
      expect(fs.readdirSync(fixture.worktree).sort()).toEqual(['.git', 'README.md']);
      expect(runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/feature/remove'])).toContain('refs/heads/feature/remove');
      if (kind === 'file') {
        expect(fs.statSync(target).nlink).toBe(1);
        expect(fs.readFileSync(target, 'utf8')).toBe(contents);
      }
      if (kind === 'dangling') expect(fs.existsSync(target)).toBe(false);
      else expect(runGit(fixture.worktree, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()).toBe('feature/remove');
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      renameSpy.mockRestore();
      linkSpy.mockRestore();
      warnSpy.mockRestore();
    }

  });

  it('retains a claimed concurrent symlink when symlink restoration fails', async () => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    installGitDirectoryLink(fixture);
    runGit(fixture.repo, ['worktree', 'lock', fixture.worktree]);
    const linkTarget = Buffer.from(`.//${path.relative(fixture.worktree, fixture.metadata)}`);
    const rename = fs.promises.rename.bind(fs.promises);
    let claimedEntry;
    const renameSpy = vi.spyOn(fs.promises, 'rename').mockImplementation(async (source, destination) => {
      if (source === fixture.gitEntry && fs.lstatSync(source).isFile()) {
        claimedEntry = destination;
        fs.unlinkSync(source);
        fs.symlinkSync(linkTarget, source, 'dir');
      }
      await rename(source, destination);
    });
    const restoreError = new Error('concurrent symlink restoration denied');
    const symlinkSpy = vi.spyOn(fs.promises, 'symlink').mockRejectedValue(restoreError);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(removeWorktree(fixture.repo, {
        directory: fixture.worktree,
        deleteLocalBranch: true,
      })).rejects.toThrow(/locked/);
      expect(claimedEntry).toBeDefined();
      expect(fs.lstatSync(fixture.gitEntry, { throwIfNoEntry: false })).toBeUndefined();
      expect(fs.readlinkSync(claimedEntry, { encoding: 'buffer' })).toEqual(linkTarget);
      expect(fs.existsSync(fixture.metadata)).toBe(true);
      expect(runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/feature/remove'])).toContain('refs/heads/feature/remove');
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(claimedEntry));
    } finally {
      renameSpy.mockRestore();
      symlinkSpy.mockRestore();
      warnSpy.mockRestore();
    }

  });

  it.each(['file', 'symlink'])('retains a claimed symlink changed to a %s while its target is restored', async (kind) => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    installGitDirectoryLink(fixture);
    runGit(fixture.repo, ['worktree', 'lock', fixture.worktree]);
    const linkTarget = Buffer.from(`.//${path.relative(fixture.worktree, fixture.metadata)}`);
    const rename = fs.promises.rename.bind(fs.promises);
    let claimedEntry;
    const renameSpy = vi.spyOn(fs.promises, 'rename').mockImplementation(async (source, destination) => {
      if (source === fixture.gitEntry && fs.lstatSync(source).isFile()) {
        claimedEntry = destination;
        fs.unlinkSync(source);
        fs.symlinkSync(linkTarget, source, 'dir');
      }
      await rename(source, destination);
    });
    const symlink = fs.promises.symlink.bind(fs.promises);
    const symlinkSpy = vi.spyOn(fs.promises, 'symlink').mockImplementation(async (target, destination, type) => {
      await symlink(target, destination, type);
      if (destination === fixture.gitEntry) {
        fs.unlinkSync(claimedEntry);
        if (kind === 'file') fs.writeFileSync(claimedEntry, 'concurrent recovery contents\n');
        else fs.symlinkSync('other-concurrent-target', claimedEntry);
      }
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(removeWorktree(fixture.repo, {
        directory: fixture.worktree,
        deleteLocalBranch: true,
      })).rejects.toThrow(/locked/);
      expect(fs.readlinkSync(fixture.gitEntry, { encoding: 'buffer' })).toEqual(linkTarget);
      expect(fs.lstatSync(claimedEntry, { throwIfNoEntry: false })).toBeDefined();
      if (kind === 'file') expect(fs.readFileSync(claimedEntry, 'utf8')).toBe('concurrent recovery contents\n');
      else expect(fs.readlinkSync(claimedEntry)).toBe('other-concurrent-target');
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(claimedEntry));
    } finally {
      renameSpy.mockRestore();
      symlinkSpy.mockRestore();
      warnSpy.mockRestore();
    }

    expect(runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/feature/remove'])).toContain('refs/heads/feature/remove');
  });

  it.each(['file', 'symlink'])('retains a claimed concurrent .git %s when a newer entry prevents putting it back', async (kind) => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    installGitDirectoryLink(fixture);
    runGit(fixture.repo, ['worktree', 'lock', fixture.worktree]);
    const rename = fs.promises.rename.bind(fs.promises);
    let claimedEntry;
    const renameSpy = vi.spyOn(fs.promises, 'rename').mockImplementation(async (source, destination) => {
      const claimsTemporaryEntry = source === fixture.gitEntry && fs.lstatSync(source).isFile();
      if (claimsTemporaryEntry) {
        claimedEntry = destination;
        if (kind === 'file') {
          fs.writeFileSync(source, 'older concurrent gitdir file\n');
        } else {
          fs.unlinkSync(source);
          fs.symlinkSync(fixture.metadata, source, 'dir');
        }
      }
      await rename(source, destination);
      if (claimsTemporaryEntry) fs.writeFileSync(source, 'newest concurrent gitdir file\n');
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(removeWorktree(fixture.repo, {
        directory: fixture.worktree,
        deleteLocalBranch: true,
      })).rejects.toThrow(/locked/);
      expect(claimedEntry).toBeDefined();
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(claimedEntry));
    } finally {
      renameSpy.mockRestore();
      warnSpy.mockRestore();
    }

    expect(fs.readFileSync(fixture.gitEntry, 'utf8')).toBe('newest concurrent gitdir file\n');
    if (kind === 'file') expect(fs.readFileSync(claimedEntry, 'utf8')).toBe('older concurrent gitdir file\n');
    else expect(fs.readlinkSync(claimedEntry)).toBe(fixture.metadata);
    expect(runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/feature/remove'])).toContain('refs/heads/feature/remove');
  });

  it('retains a claimed concurrent directory at the logged recovery path', async () => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    installGitDirectoryLink(fixture);
    runGit(fixture.repo, ['worktree', 'lock', fixture.worktree]);
    const rename = fs.promises.rename.bind(fs.promises);
    let claimedEntry;
    const renameSpy = vi.spyOn(fs.promises, 'rename').mockImplementation(async (source, destination) => {
      if (source === fixture.gitEntry && fs.lstatSync(source).isFile()) {
        claimedEntry = destination;
        fs.unlinkSync(source);
        fs.mkdirSync(source);
        fs.writeFileSync(path.join(source, 'canary'), 'concurrent directory contents\n');
      }
      await rename(source, destination);
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(removeWorktree(fixture.repo, {
        directory: fixture.worktree,
        deleteLocalBranch: true,
      })).rejects.toThrow(/locked/);
      expect(claimedEntry).toBeDefined();
      expect(fs.lstatSync(fixture.gitEntry, { throwIfNoEntry: false })).toBeUndefined();
      expect(fs.readFileSync(path.join(claimedEntry, 'canary'), 'utf8')).toBe('concurrent directory contents\n');
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(claimedEntry));
    } finally {
      renameSpy.mockRestore();
      warnSpy.mockRestore();
    }

    expect(fs.existsSync(fixture.metadata)).toBe(true);
    expect(runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/feature/remove'])).toContain('refs/heads/feature/remove');
  });

  it.each(['worktree', 'metadata'])('does not recreate a %s removed after the rollback claim', async (kind) => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    installGitDirectoryLink(fixture);
    runGit(fixture.repo, ['worktree', 'lock', fixture.worktree]);
    const rename = fs.promises.rename.bind(fs.promises);
    const removedPath = kind === 'worktree' ? fixture.worktree : fixture.metadata;
    let claimedEntry;
    const renameSpy = vi.spyOn(fs.promises, 'rename').mockImplementation(async (source, destination) => {
      const claimsTemporaryEntry = source === fixture.gitEntry && fs.lstatSync(source).isFile();
      await rename(source, destination);
      if (claimsTemporaryEntry) {
        claimedEntry = destination;
        fs.rmSync(removedPath, { recursive: true, force: true });
      }
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(removeWorktree(fixture.repo, {
        directory: fixture.worktree,
        deleteLocalBranch: true,
      })).rejects.toThrow(/locked/);
    } finally {
      renameSpy.mockRestore();
      warnSpy.mockRestore();
    }

    expect(claimedEntry).toBeDefined();
    expect(fs.existsSync(removedPath)).toBe(false);
    expect(fs.existsSync(fixture.gitEntry)).toBe(false);
    if (kind === 'metadata') expect(fs.readFileSync(claimedEntry, 'utf8')).toBe(`gitdir: ${fixture.metadata}\n`);
    expect(runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/feature/remove'])).toContain('refs/heads/feature/remove');
  });

  it('preserves the native removal error and gitdir file when symlink restoration fails', async () => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    installGitDirectoryLink(fixture);
    runGit(fixture.repo, ['worktree', 'lock', fixture.worktree]);
    const restoreError = new Error('symlink restoration denied');
    const symlinkSpy = vi.spyOn(fs.promises, 'symlink').mockRejectedValue(restoreError);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(removeWorktree(fixture.repo, {
        directory: fixture.worktree,
        deleteLocalBranch: true,
      })).rejects.toThrow(/locked/);
      expect(warnSpy).toHaveBeenCalledWith(
        'Failed to restore worktree .git symlink after removal failed:',
        restoreError,
      );
    } finally {
      symlinkSpy.mockRestore();
      warnSpy.mockRestore();
    }

    expect(fs.lstatSync(fixture.gitEntry).isFile()).toBe(true);
    expect(fs.readFileSync(fixture.gitEntry, 'utf8')).toBe(`gitdir: ${fixture.metadata}\n`);
    expect(fs.readdirSync(fixture.worktree).sort()).toEqual(['.git', 'README.md']);
    expect(runGit(fixture.worktree, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()).toBe('feature/remove');
  });

  it('restores the original .git symlink when exclusive installation fails', async () => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    const linkTarget = installGitDirectoryLink(fixture);
    const link = fs.promises.link.bind(fs.promises);
    const linkSpy = vi.spyOn(fs.promises, 'link').mockImplementation(async (source, destination) => {
      if (destination === fixture.gitEntry) throw new Error('replacement denied');
      await link(source, destination);
    });
    try {
      await expect(removeWorktree(fixture.repo, {
        directory: fixture.worktree,
        deleteLocalBranch: true,
      })).rejects.toThrow('replacement denied');
    } finally {
      linkSpy.mockRestore();
    }

    expect(fs.readlinkSync(fixture.gitEntry)).toBe(linkTarget);
    expect(fs.existsSync(fixture.metadata)).toBe(true);
    expect(fs.readdirSync(fixture.worktree).sort()).toEqual(['.git', 'README.md']);
    expect(runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/feature/remove'])).toContain('refs/heads/feature/remove');
  });

  it.each(['primary', 'foreign', 'escaped'])('rejects a .git symlink to %s metadata without deleting the worktree or branch', async (kind) => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    let target;
    if (kind === 'primary') {
      target = path.join(fixture.repo, '.git');
    } else if (kind === 'foreign') {
      target = createRemovalWorktree().metadata;
    } else {
      const outside = path.join(createTempDir(), 'metadata');
      fs.cpSync(fixture.metadata, outside, { recursive: true });
      target = path.join(path.dirname(fixture.metadata), 'escaped');
      fs.symlinkSync(outside, target, 'dir');
    }
    const linkTarget = installGitDirectoryLink({ ...fixture, metadata: target }, true);
    const canary = path.join(target, 'canary');
    fs.writeFileSync(canary, 'untouched\n');

    await expect(removeWorktree(fixture.repo, {
      directory: fixture.worktree,
      deleteLocalBranch: true,
    })).rejects.toThrow('outside this repository\'s worktree metadata');

    expect(fs.readlinkSync(fixture.gitEntry)).toBe(linkTarget);
    expect(fs.readFileSync(canary, 'utf8')).toBe('untouched\n');
    expect(fs.readFileSync(path.join(fixture.worktree, 'README.md'), 'utf8')).toBe('# Test\n');
    expect(runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/feature/remove'])).toContain('refs/heads/feature/remove');
  });

  it('rejects a .git symlink whose metadata has a different commondir', async () => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    const linkTarget = installGitDirectoryLink(fixture);
    const foreignCommonDirectory = path.join(createRemovalWorktree().repo, '.git');
    fs.writeFileSync(path.join(fixture.metadata, 'commondir'), `${foreignCommonDirectory}\n`);

    await expect(removeWorktree(fixture.repo, {
      directory: fixture.worktree,
      deleteLocalBranch: true,
    })).rejects.toThrow('different common directory');

    expect(fs.readlinkSync(fixture.gitEntry)).toBe(linkTarget);
    expect(fs.existsSync(fixture.metadata)).toBe(true);
    expect(runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/feature/remove'])).toContain('refs/heads/feature/remove');
  });

  it('rejects a metadata backlink to another registered worktree', async () => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    const otherWorktree = path.join(createTempDir(), 'other');
    runGit(fixture.repo, ['worktree', 'add', '-b', 'feature/other', otherWorktree]);
    const otherGitEntry = path.join(otherWorktree, '.git');
    const otherMetadata = fs.readFileSync(otherGitEntry, 'utf8').slice('gitdir: '.length).trim();
    const linkTarget = installGitDirectoryLink({ ...fixture, metadata: otherMetadata }, true);

    await expect(removeWorktree(fixture.repo, {
      directory: fixture.worktree,
      deleteLocalBranch: true,
    })).rejects.toThrow('backlink does not name this worktree');

    expect(fs.readlinkSync(fixture.gitEntry)).toBe(linkTarget);
    expect(runGit(otherWorktree, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()).toBe('feature/other');
    expect(runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/feature/remove'])).toContain('refs/heads/feature/remove');
  });

  it('rejects a metadata backlink to a different entry that resolves to the same directory', async () => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    const metadata = path.join(path.dirname(fixture.metadata), 'wrong-backlink');
    const otherGitEntry = path.join(fixture.worktree, '.git.other');
    fs.cpSync(fixture.metadata, metadata, { recursive: true });
    fs.writeFileSync(path.join(metadata, 'gitdir'), `${otherGitEntry}\n`);
    fs.symlinkSync(metadata, otherGitEntry, 'dir');
    const linkTarget = installGitDirectoryLink({ ...fixture, metadata }, true);

    await expect(removeWorktree(fixture.repo, {
      directory: fixture.worktree,
      deleteLocalBranch: true,
    })).rejects.toThrow('backlink does not name this worktree');

    expect(fs.readlinkSync(fixture.gitEntry)).toBe(linkTarget);
    expect(fs.readlinkSync(otherGitEntry)).toBe(metadata);
    expect(runGit(fixture.repo, ['show-ref', '--verify', 'refs/heads/feature/remove'])).toContain('refs/heads/feature/remove');
  });

  it.each([false, true])('protects the primary workspace with a .git directory symlink, absolute=%s', async (absolute) => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    const gitEntry = path.join(fixture.repo, '.git');
    const metadata = path.join(fixture.repo, 'git-metadata');
    fs.renameSync(gitEntry, metadata);
    const linkTarget = absolute ? metadata : 'git-metadata';
    fs.symlinkSync(linkTarget, gitEntry, 'dir');
    const disposeInstance = vi.fn();

    await expect(removeWorktree(fixture.repo, {
      directory: fixture.repo,
      deleteLocalBranch: true,
      disposeInstance,
    })).rejects.toThrow('Cannot remove the primary workspace');

    expect(disposeInstance).not.toHaveBeenCalled();
    expect(fs.readlinkSync(gitEntry)).toBe(linkTarget);
    expect(runGit(fixture.repo, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()).toBe('main');
    expect(fs.readFileSync(path.join(fixture.repo, 'README.md'), 'utf8')).toBe('# Test\n');
  });

  it('leaves an unregistered unmanaged directory and its .git symlink untouched', async () => {
    if (!canRunGit() || process.platform === 'win32') return;
    const fixture = createRemovalWorktree();
    const orphan = createTempDir();
    const gitEntry = path.join(orphan, '.git');
    fs.symlinkSync(fixture.metadata, gitEntry, 'dir');
    const disposeInstance = vi.fn();

    await expect(removeWorktree(fixture.repo, { directory: orphan, disposeInstance })).resolves.toBe(true);

    expect(disposeInstance).not.toHaveBeenCalled();
    expect(fs.readlinkSync(gitEntry)).toBe(fixture.metadata);
    expect(fs.existsSync(fixture.metadata)).toBe(true);
    expect(fs.existsSync(fixture.worktree)).toBe(true);
  });

  it('forgets unmanaged orphan worktree entries without deleting files', async () => {
    if (!canRunGit()) return;

    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    const dataHome = createTempDir();
    process.env.XDG_DATA_HOME = dataHome;

    try {
      const repo = createTempDir();
      const sentinel = createTempDir();
      const canary = path.join(sentinel, 'canary.txt');

      runGit(repo, ['init', '-b', 'main']);
      runGit(repo, ['config', 'user.email', 'test@example.com']);
      runGit(repo, ['config', 'user.name', 'Test User']);
      fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
      runGit(repo, ['add', 'README.md']);
      runGit(repo, ['commit', '-m', 'Initial commit']);
      fs.writeFileSync(canary, 'sentinel');

      const disposeInstance = vi.fn();
      await expect(removeWorktree(repo, {
        directory: sentinel,
        deleteLocalBranch: false,
        disposeInstance,
      })).resolves.toBe(true);
      expect(fs.existsSync(canary)).toBe(true);
      expect(disposeInstance).not.toHaveBeenCalled();
    } finally {
      if (previousXdgDataHome === undefined) {
        delete process.env.XDG_DATA_HOME;
      } else {
        process.env.XDG_DATA_HOME = previousXdgDataHome;
      }
    }
  });

  it('disposes the registered worktree instance before git removes the directory', async () => {
    if (!canRunGit()) return;

    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    process.env.XDG_DATA_HOME = createTempDir();

    try {
      const repo = createTempDir();
      runGit(repo, ['init', '-b', 'main']);
      runGit(repo, ['config', 'user.email', 'test@example.com']);
      runGit(repo, ['config', 'user.name', 'Test User']);
      runGit(repo, ['commit', '--allow-empty', '-m', 'init']);

      const created = await createWorktree(repo, {
        mode: 'new',
        branchName: 'feature/dispose-order',
        worktreeName: 'dispose-order',
      });
      const targetRealPath = fs.realpathSync(created.path);

      let observed = null;
      const disposeInstance = vi.fn(async (worktreeDirectory) => {
        observed = {
          realPath: fs.realpathSync(worktreeDirectory),
          directoryExists: fs.existsSync(worktreeDirectory),
        };
      });

      await expect(removeWorktree(repo, {
        directory: created.path,
        disposeInstance,
      })).resolves.toBe(true);

      expect(disposeInstance).toHaveBeenCalledTimes(1);
      expect(observed).toEqual({ realPath: targetRealPath, directoryExists: true });
      expect(fs.existsSync(created.path)).toBe(false);
    } finally {
      if (previousXdgDataHome === undefined) {
        delete process.env.XDG_DATA_HOME;
      } else {
        process.env.XDG_DATA_HOME = previousXdgDataHome;
      }
    }
  });

  it('holds requests for the worktree folders from the release until the removal settles', async () => {
    if (!canRunGit()) return;

    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    process.env.XDG_DATA_HOME = createTempDir();

    try {
      const repo = createTempDir();
      runGit(repo, ['init', '-b', 'main']);
      runGit(repo, ['config', 'user.email', 'test@example.com']);
      runGit(repo, ['config', 'user.name', 'Test User']);
      runGit(repo, ['commit', '--allow-empty', '-m', 'init']);

      const created = await createWorktree(repo, {
        mode: 'new',
        branchName: 'feature/removal-hold',
        worktreeName: 'removal-hold',
      });
      await expect(waitForWorktreeRemoval(created.path)).resolves.toBeUndefined();

      const settledAfter = (promise) => promise.then(() => 'settled');
      const pendingAfter = (ms) => new Promise((resolve) => setTimeout(() => resolve('pending'), ms));
      let insideHold = null;
      const observed = {};
      const disposeInstance = vi.fn(async () => {
        insideHold = waitForWorktreeRemoval(path.join(created.path, 'sub'));
        observed.inside = await Promise.race([settledAfter(insideHold), pendingAfter(50)]);
        observed.project = await Promise.race([settledAfter(waitForWorktreeRemoval(repo)), pendingAfter(50)]);
      });

      await expect(removeWorktree(repo, { directory: created.path, disposeInstance })).resolves.toBe(true);

      expect(observed).toEqual({ inside: 'pending', project: 'settled' });
      await expect(insideHold).resolves.toBeUndefined();
      await expect(waitForWorktreeRemoval(created.path)).resolves.toBeUndefined();
    } finally {
      if (previousXdgDataHome === undefined) {
        delete process.env.XDG_DATA_HOME;
      } else {
        process.env.XDG_DATA_HOME = previousXdgDataHome;
      }
    }
  });

  // Windows reports a folder held by another process as "Permission denied";
  // a read-only directory gives git the same failure on macOS and Linux.
  it('releases the worktree instance again before retrying a busy removal', async () => {
    if (!canRunGit() || process.platform === 'win32' || process.getuid?.() === 0) return;

    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    process.env.XDG_DATA_HOME = createTempDir();
    const platform = Object.getOwnPropertyDescriptor(process, 'platform');

    try {
      const repo = createTempDir();
      runGit(repo, ['init', '-b', 'main']);
      runGit(repo, ['config', 'user.email', 'test@example.com']);
      runGit(repo, ['config', 'user.name', 'Test User']);
      runGit(repo, ['commit', '--allow-empty', '-m', 'init']);

      const created = await createWorktree(repo, {
        mode: 'new',
        branchName: 'feature/busy-release',
        worktreeName: 'busy-release',
      });
      // Its background checkout must finish before the platform is faked below.
      await expect.poll(async () => (await getWorktreeBootstrapStatus(created.path)).status).not.toBe('pending');
      const held = path.join(created.path, 'held');
      fs.mkdirSync(held);
      fs.writeFileSync(path.join(held, 'file.txt'), 'held');
      fs.chmodSync(held, 0o555);

      // The second release is the one that frees the folder.
      const disposeInstance = vi.fn(async () => {
        if (disposeInstance.mock.calls.length === 2) fs.chmodSync(held, 0o755);
      });
      Object.defineProperty(process, 'platform', { ...platform, value: 'win32' });

      await expect(removeWorktree(repo, { directory: created.path, disposeInstance })).resolves.toBe(true);

      expect(disposeInstance).toHaveBeenCalledTimes(2);
      expect(fs.existsSync(created.path)).toBe(false);
    } finally {
      Object.defineProperty(process, 'platform', platform);
      if (previousXdgDataHome === undefined) {
        delete process.env.XDG_DATA_HOME;
      } else {
        process.env.XDG_DATA_HOME = previousXdgDataHome;
      }
    }
  });

  // Git drops the registration once it starts deleting, whatever stops it
  // then; on Windows a path too long for git did (issue #5734) and the archive
  // left a half-deleted folder. A read-only directory stops git the same way
  // here, and the release that makes it writable stands for the long-path-aware
  // removal that finishes the job; left read-only, it stands for a leftover
  // nothing can delete, which the message then names.
  it.each([
    { finished: true },
    { finished: false },
  ])('finishes deleting a worktree git unregistered before it failed (cleanup finished: $finished)', async ({ finished }) => {
    if (!canRunGit() || process.platform === 'win32' || process.getuid?.() === 0) return;

    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    process.env.XDG_DATA_HOME = createTempDir();
    let held;

    try {
      const repo = createTempDir();
      runGit(repo, ['init', '-b', 'main']);
      runGit(repo, ['config', 'user.email', 'test@example.com']);
      runGit(repo, ['config', 'user.name', 'Test User']);
      runGit(repo, ['commit', '--allow-empty', '-m', 'init']);

      const created = await createWorktree(repo, {
        mode: 'new',
        branchName: 'feature/stopped-removal',
        worktreeName: 'stopped-removal',
      });
      await expect.poll(async () => (await getWorktreeBootstrapStatus(created.path)).status).not.toBe('pending');
      held = path.join(created.path, 'node_modules');
      fs.mkdirSync(held);
      fs.writeFileSync(path.join(held, 'index.js'), 'module.exports = 1;\n');
      fs.chmodSync(held, 0o555);

      const disposeInstance = vi.fn(async () => {
        if (finished && disposeInstance.mock.calls.length === 2) fs.chmodSync(held, 0o755);
      });
      const archiving = archiveWorktree(repo, { directory: created.path, id: 'stopped', disposeInstance });

      if (finished) {
        await expect(archiving).resolves.toMatchObject({ id: 'stopped', branch: 'feature/stopped-removal' });
        expect(fs.existsSync(created.path)).toBe(false);
      } else {
        await expect(archiving).rejects.toMatchObject({
          code: 'WORKTREE_ARCHIVE_PARTIAL',
          message: expect.stringContaining(`its folder ${created.path} could not be deleted completely`),
        });
      }
      expect((await listWorktreeArchives(repo)).map((entry) => entry.id)).toEqual(['stopped']);
    } finally {
      if (held && fs.existsSync(held)) fs.chmodSync(held, 0o755);
      if (previousXdgDataHome === undefined) {
        delete process.env.XDG_DATA_HOME;
      } else {
        process.env.XDG_DATA_HOME = previousXdgDataHome;
      }
    }
  });

  it('warns about a failed instance disposal and still removes the worktree', async () => {
    if (!canRunGit()) return;

    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    process.env.XDG_DATA_HOME = createTempDir();

    try {
      const repo = createTempDir();
      runGit(repo, ['init', '-b', 'main']);
      runGit(repo, ['config', 'user.email', 'test@example.com']);
      runGit(repo, ['config', 'user.name', 'Test User']);
      runGit(repo, ['commit', '--allow-empty', '-m', 'init']);

      const created = await createWorktree(repo, {
        mode: 'new',
        branchName: 'feature/dispose-failure',
        worktreeName: 'dispose-failure',
      });

      const disposeInstance = vi.fn(async () => {
        throw new Error('OpenCode API URL is not available');
      });
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      try {
        await expect(removeWorktree(repo, {
          directory: created.path,
          disposeInstance,
        })).resolves.toBe(true);

        expect(disposeInstance).toHaveBeenCalledTimes(1);
        expect(fs.existsSync(created.path)).toBe(false);
        expect(warnSpy).toHaveBeenCalledWith(
          expect.stringContaining(created.path),
          'OpenCode API URL is not available'
        );
      } finally {
        warnSpy.mockRestore();
      }
    } finally {
      if (previousXdgDataHome === undefined) {
        delete process.env.XDG_DATA_HOME;
      } else {
        process.env.XDG_DATA_HOME = previousXdgDataHome;
      }
    }
  });

  it('never disposes the primary workspace', async () => {
    if (!canRunGit()) return;

    const previousXdgDataHome = process.env.XDG_DATA_HOME;
    process.env.XDG_DATA_HOME = createTempDir();

    try {
      const repo = createTempDir();
      runGit(repo, ['init', '-b', 'main']);
      runGit(repo, ['config', 'user.email', 'test@example.com']);
      runGit(repo, ['config', 'user.name', 'Test User']);
      runGit(repo, ['commit', '--allow-empty', '-m', 'init']);

      const disposeInstance = vi.fn();
      await expect(removeWorktree(repo, {
        directory: repo,
        disposeInstance,
      })).rejects.toThrow('Cannot remove the primary workspace');
      expect(disposeInstance).not.toHaveBeenCalled();
    } finally {
      if (previousXdgDataHome === undefined) {
        delete process.env.XDG_DATA_HOME;
      } else {
        process.env.XDG_DATA_HOME = previousXdgDataHome;
      }
    }
  });

  it('prunes the metadata a half-finished removal left behind', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    const worktree = path.join(createTempDir(), 'half-removed');
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Initial commit']);
    runGit(repo, ['worktree', 'add', '-b', 'half', worktree]);
    // What a Windows lock leaves: git deleted these files, then stopped.
    const metadata = path.join(repo, '.git', 'worktrees', 'half-removed');
    for (const name of ['gitdir', 'HEAD', 'index']) fs.rmSync(path.join(metadata, name), { force: true });

    await expect(removeWorktree(repo, { directory: worktree })).resolves.toBe(true);
    expect(fs.existsSync(metadata)).toBe(false);
  });

  it('runs the teardown command inside the worktree first, and keeps the worktree when it fails', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    const scripts = createTempDir();
    const worktree = path.join(createTempDir(), 'with-teardown');
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Initial commit']);
    runGit(repo, ['worktree', 'add', '-b', 'teardown', worktree]);
    const marker = path.join(scripts, 'teardown-cwd.txt');
    const failing = path.join(scripts, 'fail.cjs');
    const recording = path.join(scripts, 'record.cjs');
    fs.writeFileSync(failing, "process.stderr.write('stack still running\\n'); process.exit(3);\n");
    fs.writeFileSync(recording, `require('fs').writeFileSync(${JSON.stringify(marker)}, process.cwd());\n`);
    const run = (script) => `${JSON.stringify(process.execPath)} ${JSON.stringify(script)}`;
    const disposeInstance = vi.fn();

    await expect(removeWorktree(repo, { directory: worktree, teardownCommand: run(failing), disposeInstance }))
      .rejects.toThrow(/teardown command failed, so the worktree was kept: [\s\S]*stack still running/);
    expect(fs.existsSync(path.join(worktree, '.git'))).toBe(true);
    expect(runGit(repo, ['worktree', 'list', '--porcelain'])).toContain('branch refs/heads/teardown');
    expect(disposeInstance).not.toHaveBeenCalled();

    await expect(removeWorktree(repo, { directory: worktree, teardownCommand: run(recording), disposeInstance })).resolves.toBe(true);
    expect(fs.readFileSync(marker, 'utf8')).toBe(path.join(fs.realpathSync(path.dirname(worktree)), 'with-teardown'));
    expect(fs.existsSync(worktree)).toBe(false);
  });

  it('gives the teardown command no input to wait for', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    const worktree = path.join(createTempDir(), 'reads-stdin');
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Initial commit']);
    runGit(repo, ['worktree', 'add', '-b', 'reads-stdin', worktree]);
    // Waits for the end of its input, as a command asking a question would.
    const reading = path.join(createTempDir(), 'read.cjs');
    fs.writeFileSync(reading, "process.stdin.resume(); process.stdin.on('end', () => process.exit(0));\n");

    await expect(removeWorktree(repo, { directory: worktree, teardownCommand: `${JSON.stringify(process.execPath)} ${JSON.stringify(reading)}` }))
      .resolves.toBe(true);
    expect(fs.existsSync(worktree)).toBe(false);
  }, 10_000);

  it('skips the teardown of a contributor-fork checkout, and keeps the worktree with the teardown code when that cannot be told', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    const worktree = path.join(createTempDir(), 'fork');
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Initial commit']);
    runGit(repo, ['worktree', 'add', '-b', 'fork', worktree]);
    const unknown = path.join(createTempDir(), 'unknown');
    runGit(repo, ['worktree', 'add', '-b', 'unknown', unknown]);
    const unreadable = async () => { throw new Error('provenance store unreadable'); };

    await expect(removeWorktree(repo, { directory: unknown, teardownCommand: 'exit 1', isContributorCheckout: unreadable }))
      .rejects.toMatchObject({ code: 'WORKTREE_TEARDOWN_FAILED', message: expect.stringContaining('provenance store unreadable') });
    expect(fs.existsSync(path.join(unknown, '.git'))).toBe(true);
    // "Delete without teardown" sends no command, so nothing has to be told.
    await expect(removeWorktree(repo, { directory: unknown, isContributorCheckout: unreadable })).resolves.toBe(true);
    expect(fs.existsSync(unknown)).toBe(false);

    await expect(removeWorktree(repo, { directory: worktree, teardownCommand: 'exit 1', isContributorCheckout: async () => true })).resolves.toBe(true);
    expect(fs.existsSync(worktree)).toBe(false);
  });

  it('runs a teardown alone without removing anything, and reports a failure with its code', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    const scripts = createTempDir();
    const worktree = path.join(createTempDir(), 'teardown-only');
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Initial commit']);
    runGit(repo, ['worktree', 'add', '-b', 'teardown-only', worktree]);
    const marker = path.join(scripts, 'ran.txt');
    const recording = path.join(scripts, 'record.cjs');
    fs.writeFileSync(recording, `require('fs').writeFileSync(${JSON.stringify(marker)}, process.cwd());\n`);

    await expect(teardownWorktree(repo, { directory: worktree, teardownCommand: `${JSON.stringify(process.execPath)} ${JSON.stringify(recording)}` })).resolves.toBe(true);
    expect(fs.readFileSync(marker, 'utf8')).toBe(path.join(fs.realpathSync(path.dirname(worktree)), 'teardown-only'));
    expect(runGit(repo, ['worktree', 'list', '--porcelain'])).toContain('branch refs/heads/teardown-only');

    await expect(teardownWorktree(repo, { directory: worktree, teardownCommand: 'exit 3' })).rejects.toMatchObject({ code: 'WORKTREE_TEARDOWN_FAILED' });
    await expect(teardownWorktree(repo, { directory: repo, teardownCommand: 'exit 3' })).rejects.toThrow('primary workspace');
    expect(fs.existsSync(path.join(worktree, '.git'))).toBe(true);
  });

  it('keeps only the end of a long teardown failure in the error', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    const worktree = path.join(createTempDir(), 'chatty');
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Initial commit']);
    runGit(repo, ['worktree', 'add', '-b', 'chatty', worktree]);
    const chatty = path.join(createTempDir(), 'chatty.cjs');
    fs.writeFileSync(chatty, "process.stderr.write('log line\\n'.repeat(5000) + 'daemon not running\\n'); process.exit(1);\n");

    const error = await removeWorktree(repo, { directory: worktree, teardownCommand: `${JSON.stringify(process.execPath)} ${JSON.stringify(chatty)}` })
      .then(() => null, (reason) => reason);
    expect(error.message).toMatch(/^Worktree teardown command failed, so the worktree was kept: \.\.\./);
    expect(error.message).toMatch(/daemon not running$/);
    expect(error.message.length).toBeLessThan(2200);
    expect(fs.existsSync(path.join(worktree, '.git'))).toBe(true);
  });

  it('skips the teardown command when the worktree folder is already gone', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    const worktree = path.join(createTempDir(), 'folder-gone');
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Initial commit']);
    runGit(repo, ['worktree', 'add', '-b', 'folder-gone', worktree]);
    fs.rmSync(worktree, { recursive: true, force: true });

    await expect(removeWorktree(repo, { directory: worktree, teardownCommand: 'exit 1' })).resolves.toBe(true);
    expect(runGit(repo, ['worktree', 'list', '--porcelain'])).not.toContain('folder-gone');
  });

  const canRunGitAnnex = () => {
    try {
      execFileSync('git-annex', ['version'], { stdio: 'ignore', timeout: 10_000 });
      return true;
    } catch (error) {
      if (error.code === 'ENOENT') return false;
      throw error;
    }
  };

  describe.skipIf(process.platform === 'win32' || !canRunGit() || !canRunGitAnnex())('git-annex integration', () => {
    const payload = 'git-annex worktree removal test payload\n';
    const annexGit = (cwd, args) => execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 30_000,
    });

    const allowFixtureCleanup = (directory) => {
      // Annex object directories are read-only. Only visit owned directories,
      // never targets of symlinks within the fixture.
      fs.chmodSync(directory, 0o700);
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        if (entry.isDirectory()) allowFixtureCleanup(path.join(directory, entry.name));
      }
    };

    const withAnnexWorktree = async (check) => {
      const root = fs.realpathSync(createTempDir());
      const repo = path.join(root, 'repository');
      const worktree = path.join(root, 'linked');
      const home = path.join(root, 'home');
      fs.mkdirSync(repo);
      fs.mkdirSync(home);

      try {
        for (const name of Object.keys(process.env)) {
          if (name.startsWith('GIT_')) vi.stubEnv(name, undefined);
        }
        vi.stubEnv('HOME', home);
        vi.stubEnv('XDG_CONFIG_HOME', path.join(home, 'config'));
        vi.stubEnv('XDG_DATA_HOME', path.join(home, 'data'));
        vi.stubEnv('XDG_CACHE_HOME', path.join(home, 'cache'));
        vi.stubEnv('GIT_CONFIG_GLOBAL', os.devNull);
        vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
        vi.stubEnv('GIT_TERMINAL_PROMPT', '0');
        // A nonempty path keeps these local operations from discovering GnuPG.
        vi.stubEnv('SSH_AUTH_SOCK', path.join(home, 'unused-agent.sock'));

        annexGit(repo, ['init', '-b', 'main']);
        annexGit(repo, ['config', 'user.email', 'test@example.com']);
        annexGit(repo, ['config', 'user.name', 'Test User']);
        annexGit(repo, ['annex', 'init', 'removal test primary']);
        fs.writeFileSync(path.join(repo, 'README.md'), '# Annex removal test\n');
        fs.writeFileSync(path.join(repo, 'payload.dat'), payload);
        annexGit(repo, ['add', 'README.md']);
        annexGit(repo, ['annex', 'add', 'payload.dat']);
        annexGit(repo, ['commit', '-m', 'annex fixture']);
        const branch = 'feature/annex-remove';
        annexGit(repo, ['worktree', 'add', '-b', branch, worktree]);
        annexGit(worktree, ['annex', 'init', 'removal test linked']);

        const gitEntry = path.join(worktree, '.git');
        expect(fs.lstatSync(gitEntry).isSymbolicLink()).toBe(true);
        expect(fs.statSync(gitEntry).isDirectory()).toBe(true);
        const linkTarget = fs.readlinkSync(gitEntry, { encoding: 'buffer' });
        const metadata = fs.realpathSync(gitEntry);
        const branchHead = annexGit(repo, ['rev-parse', branch]).trim();
        expect(fs.readFileSync(path.join(worktree, 'payload.dat'), 'utf8')).toBe(payload);
        expect(annexGit(repo, ['worktree', 'list', '--porcelain'])).toContain(worktree);

        await check({ repo, worktree, gitEntry, metadata, linkTarget, branch, branchHead });
      } finally {
        try {
          allowFixtureCleanup(root);
        } finally {
          vi.unstubAllEnvs();
        }
      }
    };

    it.each([false, true])('removes a worktree initialized by git-annex with deleteLocalBranch=%s', async (deleteLocalBranch) => {
      await withAnnexWorktree(async (fixture) => {
        const disposals = [];
        await expect(removeWorktree(fixture.repo, {
          directory: fixture.worktree,
          deleteLocalBranch,
          disposeInstance: async (directory) => {
            disposals.push({
              directory,
              linkTarget: fs.readlinkSync(fixture.gitEntry, { encoding: 'buffer' }),
            });
          },
        })).resolves.toBe(true);

        expect(disposals).toEqual([{ directory: fixture.worktree, linkTarget: fixture.linkTarget }]);
        expect(fs.existsSync(fixture.worktree)).toBe(false);
        expect(fs.existsSync(fixture.metadata)).toBe(false);
        expect(annexGit(fixture.repo, ['worktree', 'list', '--porcelain'])).not.toContain(fixture.worktree);
        if (deleteLocalBranch) {
          expect(() => annexGit(fixture.repo, ['show-ref', '--verify', `refs/heads/${fixture.branch}`])).toThrow();
        } else {
          expect(annexGit(fixture.repo, ['rev-parse', fixture.branch]).trim()).toBe(fixture.branchHead);
        }
        expect(fs.readFileSync(path.join(fixture.repo, 'payload.dat'), 'utf8')).toBe(payload);
        annexGit(fixture.repo, ['annex', 'fsck', 'payload.dat']);
      });
    }, 60_000);

    it('restores the git-annex symlink and preserves the branch and annex content after locked removal fails', async () => {
      await withAnnexWorktree(async (fixture) => {
        const entries = fs.readdirSync(fixture.worktree).sort();
        annexGit(fixture.repo, ['worktree', 'lock', fixture.worktree]);
        const metadataEntries = fs.readdirSync(fixture.metadata).sort();
        const gitdir = fs.readFileSync(path.join(fixture.metadata, 'gitdir'));
        const commondir = fs.readFileSync(path.join(fixture.metadata, 'commondir'));

        await expect(removeWorktree(fixture.repo, {
          directory: fixture.worktree,
          deleteLocalBranch: true,
        })).rejects.toThrow(/locked/);

        expect(fs.readdirSync(fixture.metadata).sort()).toEqual(metadataEntries);
        expect(fs.readFileSync(path.join(fixture.metadata, 'gitdir'))).toEqual(gitdir);
        expect(fs.readFileSync(path.join(fixture.metadata, 'commondir'))).toEqual(commondir);
        expect(fs.lstatSync(fixture.gitEntry).isSymbolicLink()).toBe(true);
        expect(fs.readlinkSync(fixture.gitEntry, { encoding: 'buffer' })).toEqual(fixture.linkTarget);
        expect(fs.statSync(fixture.metadata).isDirectory()).toBe(true);
        expect(annexGit(fixture.repo, ['rev-parse', fixture.branch]).trim()).toBe(fixture.branchHead);
        expect(annexGit(fixture.worktree, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()).toBe(fixture.branch);
        expect(fs.readdirSync(fixture.worktree).sort()).toEqual(entries);
        expect(fs.readFileSync(path.join(fixture.worktree, 'payload.dat'), 'utf8')).toBe(payload);
        annexGit(fixture.worktree, ['annex', 'fsck', 'payload.dat']);
      });
    }, 60_000);
  });
});

// ---------------------------------------------------------------------------
// snapshotWorktree
// ---------------------------------------------------------------------------

describe('snapshotWorktree', () => {
  const createSnapshotRepo = () => {
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
    fs.writeFileSync(path.join(repo, '.gitignore'), 'secret.env\n');
    runGit(repo, ['add', 'README.md', '.gitignore']);
    runGit(repo, ['commit', '-m', 'Initial commit']);
    return repo;
  };

  it('captures staged, unstaged and untracked changes without touching the worktree', async () => {
    if (!canRunGit()) return;
    const repo = createSnapshotRepo();
    const head = runGit(repo, ['rev-parse', 'HEAD']).trim();
    fs.writeFileSync(path.join(repo, 'README.md'), '# Changed\n');
    fs.writeFileSync(path.join(repo, 'staged.txt'), 'staged\n');
    runGit(repo, ['add', 'staged.txt']);
    fs.writeFileSync(path.join(repo, 'new.txt'), 'untracked\n');
    fs.writeFileSync(path.join(repo, 'secret.env'), 'TOKEN=1\n');
    const statusBefore = runGit(repo, ['status', '--porcelain']);

    const ref = 'refs/openchamber/runs/group-1/ses_abc';
    const result = await snapshotWorktree(repo, { ref });

    expect(result).toMatchObject({ ref, head });
    expect(runGit(repo, ['rev-parse', ref]).trim()).toBe(result.commit);
    expect(runGit(repo, ['rev-parse', `${result.commit}^@`]).trim()).toBe(head);
    const files = runGit(repo, ['ls-tree', '-r', '--name-only', result.commit]).trim().split('\n').sort();
    expect(files).toEqual(['.gitignore', 'README.md', 'new.txt', 'staged.txt']);
    expect(runGit(repo, ['show', `${result.commit}:README.md`])).toBe('# Changed\n');

    expect(runGit(repo, ['rev-parse', 'HEAD']).trim()).toBe(head);
    expect(runGit(repo, ['status', '--porcelain'])).toBe(statusBefore);
    expect(runGit(repo, ['branch', '--list']).trim()).toBe('* main');
  });

  it('rejects refs outside the private namespace', async () => {
    if (!canRunGit()) return;
    const repo = createSnapshotRepo();
    await expect(snapshotWorktree(repo, { ref: 'refs/heads/main' })).rejects.toThrow('Invalid snapshot ref');
    await expect(snapshotWorktree(repo, { ref: 'refs/openchamber/runs/../heads' })).rejects.toThrow('Invalid snapshot ref');
  });

});

// ---------------------------------------------------------------------------
// worktree archives
// ---------------------------------------------------------------------------

describe('worktree archives', () => {
  const createArchivableWorktree = () => {
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
    fs.writeFileSync(path.join(repo, 'gone.txt'), 'gone\n');
    fs.writeFileSync(path.join(repo, '.gitignore'), 'secret.env\n');
    runGit(repo, ['add', '.']);
    runGit(repo, ['commit', '-m', 'Initial commit']);
    const linked = path.join(createTempDir(), 'linked');
    runGit(repo, ['worktree', 'add', '-b', 'feature/task', linked]);
    runGit(repo, ['config', 'branch.feature/task.description', 'Login timeout fix']);
    fs.writeFileSync(path.join(linked, 'README.md'), '# Changed\n');
    fs.rmSync(path.join(linked, 'gone.txt'));
    fs.writeFileSync(path.join(linked, 'new.txt'), 'untracked\n');
    fs.writeFileSync(path.join(linked, 'secret.env'), 'TOKEN=1\n');
    return { repo, linked };
  };

  it('archives a worktree with its changes and restores them into a new checkout of the branch', async () => {
    if (!canRunGit()) return;
    const { repo, linked } = createArchivableWorktree();

    const archived = await archiveWorktree(repo, { directory: linked, id: 'a1', sessionIds: ['ses_1', 'ses_2'] });
    expect(archived).toMatchObject({ id: 'a1', branch: 'feature/task', title: 'Login timeout fix', sessionIds: ['ses_1', 'ses_2'] });
    expect(fs.existsSync(linked)).toBe(false);
    expect(runGit(repo, ['branch', '--list', 'feature/task']).trim()).toBe('feature/task');

    const [listed] = await listWorktreeArchives(repo);
    expect(listed).toMatchObject({ id: 'a1', branch: 'feature/task', branchExists: true, title: 'Login timeout fix', sessionIds: ['ses_1', 'ses_2'] });
    expect(fs.realpathSync(path.dirname(listed.path))).toBe(fs.realpathSync(path.dirname(linked)));

    runGit(repo, ['worktree', 'add', linked, 'feature/task']);
    await expect(restoreWorktreeArchive(linked, { id: 'a1' })).resolves.toEqual({ id: 'a1', conflicts: false });
    expect(fs.readFileSync(path.join(linked, 'README.md'), 'utf8')).toBe('# Changed\n');
    expect(fs.readFileSync(path.join(linked, 'new.txt'), 'utf8')).toBe('untracked\n');
    expect(fs.existsSync(path.join(linked, 'gone.txt'))).toBe(false);
    // Ignored files are not kept; the project's setup commands bring them back.
    expect(fs.existsSync(path.join(linked, 'secret.env'))).toBe(false);
    expect(runGit(linked, ['status', '--porcelain']).split('\n').filter(Boolean).sort()).toEqual([' D gone.txt', ' M README.md', '?? new.txt']);
    expect(await listWorktreeArchives(repo)).toEqual([]);
    // No cherry-pick is left in progress.
    expect(() => runGit(linked, ['rev-parse', '--verify', '--quiet', 'CHERRY_PICK_HEAD'])).toThrow();
  });

  it('restores what was staged apart from the files on disk, including a file staged despite .gitignore', async () => {
    if (!canRunGit()) return;
    const { repo, linked } = createArchivableWorktree();
    fs.writeFileSync(path.join(linked, 'README.md'), '# Changed  \n');
    runGit(linked, ['add', 'README.md']);
    fs.writeFileSync(path.join(linked, 'README.md'), '# Changed again\n');
    fs.writeFileSync(path.join(linked, 'plan.md'), 'staged plan\n');
    runGit(linked, ['add', 'plan.md']);
    fs.rmSync(path.join(linked, 'plan.md'));
    runGit(linked, ['add', '-f', 'secret.env']);

    await archiveWorktree(repo, { directory: linked, id: 'staged' });
    runGit(repo, ['worktree', 'add', linked, 'feature/task']);
    // The user's whitespace rule neither refuses nor rewrites a staged line.
    runGit(repo, ['config', 'apply.whitespace', 'error']);
    await expect(restoreWorktreeArchive(linked, { id: 'staged' })).resolves.toEqual({ id: 'staged', conflicts: false });

    expect(runGit(linked, ['status', '--porcelain']).split('\n').filter(Boolean).sort()).toEqual(['A  secret.env', 'AD plan.md', 'MM README.md', ' D gone.txt', '?? new.txt'].sort());
    expect(runGit(linked, ['show', ':README.md'])).toBe('# Changed  \n');
    expect(fs.readFileSync(path.join(linked, 'README.md'), 'utf8')).toBe('# Changed again\n');
    expect(runGit(linked, ['show', ':plan.md'])).toBe('staged plan\n');
    expect(fs.readFileSync(path.join(linked, 'secret.env'), 'utf8')).toBe('TOKEN=1\n');
  });

  it('keeps the version on disk of a file the index skips or no longer tracks', async () => {
    if (!canRunGit()) return;
    const { repo, linked } = createArchivableWorktree();
    runGit(linked, ['update-index', '--skip-worktree', 'README.md']);
    fs.writeFileSync(path.join(linked, 'gone.txt'), 'kept locally\n');
    fs.appendFileSync(path.join(linked, '.gitignore'), 'gone.txt\n');
    runGit(linked, ['rm', '--cached', '--quiet', 'gone.txt']);

    await archiveWorktree(repo, { directory: linked, id: 'skip' });
    runGit(repo, ['worktree', 'add', linked, 'feature/task']);
    await expect(restoreWorktreeArchive(linked, { id: 'skip' })).resolves.toEqual({ id: 'skip', conflicts: false });
    expect(fs.readFileSync(path.join(linked, 'README.md'), 'utf8')).toBe('# Changed\n');
    expect(fs.readFileSync(path.join(linked, 'gone.txt'), 'utf8')).toBe('kept locally\n');
    expect(runGit(linked, ['status', '--porcelain']).split('\n').filter(Boolean).sort()).toEqual([' M .gitignore', ' M README.md', '?? new.txt', 'D  gone.txt']);
  });

  it('keeps a staged submodule pointer when the submodule is not checked out', async () => {
    if (!canRunGit()) return;
    const { repo, linked } = createArchivableWorktree();
    const [first, second] = ['1', '2'].map((digit) => digit.repeat(40));
    runGit(linked, ['update-index', '--add', '--cacheinfo', `160000,${first},vendor/lib`]);
    runGit(linked, ['commit', '-m', 'Add vendor/lib']);
    fs.mkdirSync(path.join(linked, 'vendor', 'lib'), { recursive: true });
    runGit(linked, ['update-index', '--cacheinfo', `160000,${second},vendor/lib`]);

    await archiveWorktree(repo, { directory: linked, id: 'link' });
    runGit(repo, ['worktree', 'add', linked, 'feature/task']);
    await expect(restoreWorktreeArchive(linked, { id: 'link' })).resolves.toEqual({ id: 'link', conflicts: false });
    expect(runGit(linked, ['rev-parse', ':vendor/lib']).trim()).toBe(second);
  });

  it('archives and restores a worktree whose index file is missing, as git reads it', async () => {
    if (!canRunGit()) return;
    const { repo, linked } = createArchivableWorktree();
    fs.rmSync(path.join(runGit(linked, ['rev-parse', '--absolute-git-dir']).trim(), 'index'));
    const statusBefore = runGit(linked, ['status', '--porcelain']).split('\n').filter(Boolean).sort();

    await archiveWorktree(repo, { directory: linked, id: 'no-index' });
    runGit(repo, ['worktree', 'add', linked, 'feature/task']);
    await expect(restoreWorktreeArchive(linked, { id: 'no-index' })).resolves.toEqual({ id: 'no-index', conflicts: false });
    expect(fs.readFileSync(path.join(linked, 'README.md'), 'utf8')).toBe('# Changed\n');
    expect(runGit(linked, ['status', '--porcelain']).split('\n').filter(Boolean).sort()).toEqual(statusBefore);
  });

  it('archives a worktree whose folder is gone and restores its branch', async () => {
    if (!canRunGit()) return;
    const { repo, linked: created } = createArchivableWorktree();
    const head = runGit(repo, ['rev-parse', 'feature/task']).trim();
    // The path git lists, which is what the client sends: a gone folder cannot be resolved.
    const linked = fs.realpathSync(created);
    fs.rmSync(linked, { recursive: true });

    const archived = await archiveWorktree(repo, { directory: linked, id: 'gone', sessionIds: ['ses_1'] });
    expect(archived).toMatchObject({ id: 'gone', head, branch: 'feature/task', title: 'Login timeout fix', sessionIds: ['ses_1'] });
    expect(runGit(repo, ['worktree', 'list', '--porcelain'])).not.toContain('feature/task');

    runGit(repo, ['worktree', 'add', linked, 'feature/task']);
    await expect(restoreWorktreeArchive(linked, { id: 'gone' })).resolves.toEqual({ id: 'gone', conflicts: false });
    expect(runGit(linked, ['status', '--porcelain']).trim()).toBe('');
    expect(await listWorktreeArchives(repo)).toEqual([]);
  });

  it('refuses a worktree that lost only its .git file, keeping its files out of a partial archive', async () => {
    if (!canRunGit()) return;
    const { repo, linked } = createArchivableWorktree();
    fs.rmSync(path.join(linked, '.git'));

    await expect(archiveWorktree(repo, { directory: linked, id: 'broken' })).rejects.toThrow();
    expect(await listWorktreeArchives(repo)).toEqual([]);
    expect(fs.readFileSync(path.join(linked, 'new.txt'), 'utf8')).toBe('untracked\n');
  });

  it('applies the changes over commits the branch got after archiving', async () => {
    if (!canRunGit()) return;
    const { repo, linked } = createArchivableWorktree();
    const notes = (first, last) => `${[first, 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', last].join('\n')}\n`;
    fs.writeFileSync(path.join(linked, 'notes.txt'), notes('one', 'nine'));
    runGit(linked, ['add', 'notes.txt']);
    runGit(linked, ['commit', '-m', 'notes']);
    fs.writeFileSync(path.join(linked, 'notes.txt'), notes('staged one', 'nine'));
    runGit(linked, ['add', 'README.md', 'notes.txt']);
    await archiveWorktree(repo, { directory: linked, id: 'a2' });

    runGit(repo, ['worktree', 'add', linked, 'feature/task']);
    fs.writeFileSync(path.join(linked, 'later.txt'), 'later\n');
    fs.writeFileSync(path.join(linked, 'notes.txt'), notes('one', 'branch nine'));
    runGit(linked, ['add', 'later.txt', 'notes.txt']);
    runGit(linked, ['commit', '-m', 'later']);

    await expect(restoreWorktreeArchive(linked, { id: 'a2' })).resolves.toEqual({ id: 'a2', conflicts: false });
    expect(fs.readFileSync(path.join(linked, 'later.txt'), 'utf8')).toBe('later\n');
    expect(fs.readFileSync(path.join(linked, 'README.md'), 'utf8')).toBe('# Changed\n');
    expect(runGit(linked, ['show', ':notes.txt'])).toBe(notes('staged one', 'branch nine'));
    expect(runGit(linked, ['status', '--porcelain']).split('\n').filter(Boolean).sort()).toEqual([' D gone.txt', '?? new.txt', 'M  README.md', 'M  notes.txt']);
  });

  it('restores the changes unstaged when the staged ones no longer apply over the branch', async () => {
    if (!canRunGit()) return;
    const { repo, linked } = createArchivableWorktree();
    const notes = (first, fourth) => `${[first, 'two', 'three', fourth, 'five', 'six', 'seven', 'eight', 'nine'].join('\n')}\n`;
    fs.writeFileSync(path.join(linked, 'notes.txt'), notes('one', 'four'));
    runGit(linked, ['add', 'notes.txt']);
    runGit(linked, ['commit', '-m', 'notes']);
    fs.writeFileSync(path.join(linked, 'notes.txt'), notes('staged one', 'four'));
    runGit(linked, ['add', 'notes.txt']);
    await archiveWorktree(repo, { directory: linked, id: 'a5' });

    runGit(repo, ['worktree', 'add', linked, 'feature/task']);
    fs.writeFileSync(path.join(linked, 'notes.txt'), notes('one', 'branch four'));
    runGit(linked, ['commit', '-am', 'branch']);

    await expect(restoreWorktreeArchive(linked, { id: 'a5' })).resolves.toEqual({ id: 'a5', conflicts: false });
    expect(fs.readFileSync(path.join(linked, 'notes.txt'), 'utf8')).toBe(notes('staged one', 'branch four'));
    expect(runGit(linked, ['status', '--porcelain']).split('\n').filter(Boolean).sort()).toEqual([' D gone.txt', ' M README.md', ' M notes.txt', '?? new.txt']);
  });

  it('keeps the archive when the staged changes no longer apply and the files would not bring them back', async () => {
    if (!canRunGit()) return;
    const notes = (first, fourth) => `${[first, 'two', 'three', fourth, 'five', 'six', 'seven', 'eight', 'nine'].join('\n')}\n`;
    const cases = [
      // Put back on disk to the commit's version, with nothing else changed: the snapshot's tree is its head's tree.
      { id: 'put-back', onDisk: 'one', status: ['MM notes.txt'], treeIsHead: true },
      { id: 'edited-again', onDisk: 'disk one', status: ['MM notes.txt'], treeIsHead: false },
      // A staged new file deleted from disk is the only staged version the files do not hold.
      { id: 'added-then-deleted', onDisk: 'staged one', added: 'plan.txt', status: ['AD plan.txt', 'M  notes.txt'], treeIsHead: false },
    ];
    for (const { id, onDisk, added, status, treeIsHead } of cases) {
      const { repo, linked } = createArchivableWorktree();
      fs.writeFileSync(path.join(linked, 'notes.txt'), notes('one', 'four'));
      runGit(linked, ['add', '-A']);
      runGit(linked, ['commit', '-m', 'notes']);
      fs.writeFileSync(path.join(linked, 'notes.txt'), notes('staged one', 'four'));
      runGit(linked, ['add', 'notes.txt']);
      fs.writeFileSync(path.join(linked, 'notes.txt'), notes(onDisk, 'four'));
      if (added) {
        fs.writeFileSync(path.join(linked, added), 'staged plan\n');
        runGit(linked, ['add', added]);
        fs.rmSync(path.join(linked, added));
      }
      expect(runGit(linked, ['status', '--porcelain']).split('\n').filter(Boolean).sort()).toEqual(status);
      await archiveWorktree(repo, { directory: linked, id });
      const ref = `refs/openchamber/archive/${id}`;
      expect(runGit(repo, ['rev-parse', `${ref}^{tree}`]) === runGit(repo, ['rev-parse', `${ref}^1^{tree}`])).toBe(treeIsHead);

      runGit(repo, ['worktree', 'add', linked, 'feature/task']);
      fs.writeFileSync(path.join(linked, 'notes.txt'), notes('one', 'branch four'));
      runGit(linked, ['commit', '-am', 'branch']);
      await expect(restoreWorktreeArchive(linked, { id })).rejects.toMatchObject({ code: 'WORKTREE_ARCHIVE_NOT_APPLIED' });
      expect((await listWorktreeArchives(repo)).map((entry) => entry.id)).toEqual([id]);

      runGit(linked, ['reset', '--quiet', '--hard', 'HEAD~1']);
      await expect(restoreWorktreeArchive(linked, { id })).resolves.toEqual({ id, conflicts: false });
      expect(runGit(linked, ['show', ':notes.txt'])).toBe(notes('staged one', 'four'));
      expect(fs.readFileSync(path.join(linked, 'notes.txt'), 'utf8')).toBe(notes(onDisk, 'four'));
    }
  });

  it('leaves conflicts in the checkout, which then holds the changes, and drops the archive', async () => {
    if (!canRunGit()) return;
    const { repo, linked } = createArchivableWorktree();
    await archiveWorktree(repo, { directory: linked, id: 'a3', sessionIds: ['ses_1'] });

    runGit(repo, ['worktree', 'add', linked, 'feature/task']);
    fs.writeFileSync(path.join(linked, 'README.md'), '# Other\n');
    runGit(linked, ['commit', '-am', 'other']);

    await expect(restoreWorktreeArchive(linked, { id: 'a3' })).resolves.toEqual({ id: 'a3', conflicts: true });
    expect(fs.readFileSync(path.join(linked, 'README.md'), 'utf8')).toContain('# Changed');
    expect(runGit(linked, ['ls-files', '--unmerged']).trim()).not.toBe('');
    // Kept, it would still claim sessions that are back at work.
    expect(await listWorktreeArchives(repo)).toEqual([]);
  });

  it('keeps the archive when a conflict would drop a version only the index held, and restores it on a compatible branch', async () => {
    if (!canRunGit()) return;
    const notes = (first) => `${[first, 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'].join('\n')}\n`;
    const cases = [
      // The staged version differs from the file on disk: the index is its only copy.
      { id: 'index-only', onDisk: 'disk one', rejects: true },
      // The file on disk holds the staged version, so the conflict is git's usual one.
      { id: 'held-on-disk', onDisk: 'staged one', rejects: false },
    ];
    for (const { id, onDisk, rejects } of cases) {
      const { repo, linked } = createArchivableWorktree();
      fs.writeFileSync(path.join(linked, 'notes.txt'), notes('one'));
      runGit(linked, ['add', 'notes.txt']);
      runGit(linked, ['commit', '-m', 'notes']);
      fs.writeFileSync(path.join(linked, 'notes.txt'), notes('staged one'));
      runGit(linked, ['add', 'notes.txt']);
      fs.writeFileSync(path.join(linked, 'notes.txt'), notes(onDisk));
      await archiveWorktree(repo, { directory: linked, id });
      const ref = `refs/openchamber/archive/${id}`;

      runGit(repo, ['worktree', 'add', linked, 'feature/task']);
      fs.writeFileSync(path.join(linked, 'README.md'), '# Other\n');
      runGit(linked, ['commit', '-am', 'other']);

      if (!rejects) {
        await expect(restoreWorktreeArchive(linked, { id })).resolves.toEqual({ id, conflicts: true });
        expect(fs.readFileSync(path.join(linked, 'notes.txt'), 'utf8')).toBe(notes('staged one'));
        continue;
      }
      await expect(restoreWorktreeArchive(linked, { id })).rejects.toMatchObject({ code: 'WORKTREE_ARCHIVE_NOT_APPLIED' });
      expect((await listWorktreeArchives(repo)).map((entry) => entry.id)).toEqual([id]);
      expect(runGit(repo, ['show', `${ref}^2:notes.txt`])).toBe(notes('staged one'));
      // Nothing of the failed attempt is left in the checkout.
      expect(runGit(linked, ['status', '--porcelain'])).toBe('');

      runGit(linked, ['reset', '--quiet', '--hard', 'HEAD~1']);
      await expect(restoreWorktreeArchive(linked, { id })).resolves.toEqual({ id, conflicts: false });
      expect(runGit(linked, ['show', ':notes.txt'])).toBe(notes('staged one'));
      expect(fs.readFileSync(path.join(linked, 'notes.txt'), 'utf8')).toBe(notes('disk one'));
      expect(fs.readFileSync(path.join(linked, 'README.md'), 'utf8')).toBe('# Changed\n');
    }
  });

  it('refuses to archive a worktree in the middle of a conflict and leaves it as it was', async () => {
    if (!canRunGit()) return;
    const { repo, linked } = createArchivableWorktree();
    fs.writeFileSync(path.join(repo, 'README.md'), '# Main\n');
    runGit(repo, ['commit', '-am', 'main']);
    runGit(linked, ['commit', '-am', 'task']);
    expect(() => runGit(linked, ['merge', '--quiet', 'main'])).toThrow();
    const statusBefore = runGit(linked, ['status', '--porcelain']);
    expect(runGit(linked, ['ls-files', '--unmerged']).trim()).not.toBe('');

    await expect(archiveWorktree(repo, { directory: linked, id: 'merging' })).rejects.toThrow();
    expect(await listWorktreeArchives(repo)).toEqual([]);
    expect(runGit(linked, ['status', '--porcelain'])).toBe(statusBefore);
    expect(runGit(linked, ['ls-files', '--unmerged']).trim()).not.toBe('');
  });

  it('stages again what git leaves out or the files cannot hold: an ignored submodule pointer and an executable bit', async () => {
    if (!canRunGit()) return;
    const notes = (first, fourth) => `${[first, 'two', 'three', fourth, 'five', 'six', 'seven', 'eight', 'nine'].join('\n')}\n`;
    for (const branchMoved of [false, true]) {
      const { repo, linked } = createArchivableWorktree();
      runGit(repo, ['config', 'core.fileMode', 'false']);
      const [first, second] = ['1', '2'].map((digit) => digit.repeat(40));
      fs.writeFileSync(path.join(linked, '.gitmodules'), '[submodule "lib"]\n\tpath = vendor/lib\n\turl = ./lib\n\tignore = all\n');
      fs.writeFileSync(path.join(linked, 'run.sh'), 'echo run\n');
      fs.writeFileSync(path.join(linked, 'notes.txt'), notes('one', 'four'));
      runGit(linked, ['update-index', '--add', '--cacheinfo', `160000,${first},vendor/lib`]);
      runGit(linked, ['add', '.gitmodules', 'run.sh', 'notes.txt']);
      runGit(linked, ['commit', '-m', 'Add vendor/lib']);
      fs.mkdirSync(path.join(linked, 'vendor', 'lib'), { recursive: true });
      runGit(linked, ['update-index', '--cacheinfo', `160000,${second},vendor/lib`]);
      runGit(linked, ['update-index', '--chmod=+x', 'run.sh']);
      fs.writeFileSync(path.join(linked, 'notes.txt'), notes('staged one', 'four'));
      runGit(linked, ['add', 'notes.txt']);

      const id = branchMoved ? 'moved' : 'same';
      await archiveWorktree(repo, { directory: linked, id });
      runGit(repo, ['worktree', 'add', linked, 'feature/task']);
      if (branchMoved) {
        // The staged notes no longer apply, so the restore falls back to the files and unstages them.
        fs.writeFileSync(path.join(linked, 'notes.txt'), notes('one', 'branch four'));
        runGit(linked, ['commit', '-am', 'branch']);
      }
      await expect(restoreWorktreeArchive(linked, { id })).resolves.toEqual({ id, conflicts: false });
      expect(fs.readFileSync(path.join(linked, 'notes.txt'), 'utf8')).toBe(notes('staged one', branchMoved ? 'branch four' : 'four'));
      expect(runGit(linked, ['rev-parse', ':vendor/lib']).trim()).toBe(second);
      expect(runGit(linked, ['ls-files', '-s', 'run.sh']).split(' ')[0]).toBe('100755');
      expect(await listWorktreeArchives(repo)).toEqual([]);
    }
  });

  it('keeps the archive and fails when git refuses to apply its changes', async () => {
    if (!canRunGit()) return;
    const { repo, linked } = createArchivableWorktree();
    await archiveWorktree(repo, { directory: linked, id: 'a4' });

    runGit(repo, ['worktree', 'add', linked, 'feature/task']);
    // Something the setup commands wrote where the archive has its own file.
    fs.writeFileSync(path.join(linked, 'new.txt'), 'written by setup\n');

    await expect(restoreWorktreeArchive(linked, { id: 'a4' })).rejects.toMatchObject({ code: 'WORKTREE_ARCHIVE_NOT_APPLIED' });
    expect(fs.readFileSync(path.join(linked, 'new.txt'), 'utf8')).toBe('written by setup\n');
    expect((await listWorktreeArchives(repo)).map((entry) => entry.id)).toEqual(['a4']);
  });

  it('keeps the archive and says nothing was applied when the checkout did not finish setting up', async () => {
    if (!canRunGit()) return;
    const { repo, linked } = createArchivableWorktree();
    await archiveWorktree(repo, { directory: linked, id: 'a5' });

    runGit(repo, ['worktree', 'add', linked, 'feature/task']);
    // A bootstrap record left pending by a crash reads as a failed setup.
    const bootstrapStore = {
      read: vi.fn(async () => ({ status: 'pending', phase: 'directory-created', error: null, updatedAt: 1 })),
      write: vi.fn(async (_directory, state) => state),
    };
    await expect(getWorktreeBootstrapStatus(linked, { bootstrapStore })).resolves.toMatchObject({ status: 'failed' });

    // The client removes its new checkout only for this code.
    await expect(restoreWorktreeArchive(linked, { id: 'a5' })).rejects.toMatchObject({ code: 'WORKTREE_ARCHIVE_NOT_APPLIED' });
    expect((await listWorktreeArchives(repo)).map((entry) => entry.id)).toEqual(['a5']);
  });

  it('says nothing was applied when it fails before touching the checkout', async () => {
    if (!canRunGit()) return;
    const { repo, linked } = createArchivableWorktree();
    await archiveWorktree(repo, { directory: linked, id: 'a6' });

    await expect(restoreWorktreeArchive(linked, { id: 'a6' })).rejects.toMatchObject({ code: 'WORKTREE_ARCHIVE_NOT_APPLIED' });
    await expect(restoreWorktreeArchive(repo, { id: 'missing' })).rejects.toMatchObject({ code: 'WORKTREE_ARCHIVE_NOT_FOUND' });
    expect((await listWorktreeArchives(repo)).map((entry) => entry.id)).toEqual(['a6']);
  });

  it('refuses the primary checkout, a folder git does not register, and a taken id', async () => {
    if (!canRunGit()) return;
    const { repo, linked } = createArchivableWorktree();
    await expect(archiveWorktree(repo, { directory: repo, id: 'p1' })).rejects.toThrow('primary');
    const stray = createTempDir();
    await expect(archiveWorktree(repo, { directory: stray, id: 'p2' })).rejects.toThrow();
    expect(fs.existsSync(stray)).toBe(true);
    await expect(archiveWorktree(repo, { directory: linked, id: '../x' })).rejects.toThrow('Invalid worktree archive id');

    await archiveWorktree(repo, { directory: linked, id: 'p3' });
    runGit(repo, ['worktree', 'add', linked, 'feature/task']);
    await expect(archiveWorktree(repo, { directory: linked, id: 'p3' })).rejects.toThrow();
    expect(fs.existsSync(linked)).toBe(true);
  });

  it('deletes an archive with its branch, but never a branch a checkout uses', async () => {
    if (!canRunGit()) return;
    const { repo, linked } = createArchivableWorktree();
    await archiveWorktree(repo, { directory: linked, id: 'd1' });
    await expect(deleteWorktreeArchive(repo, { id: 'd1', deleteBranch: true })).resolves.toEqual({ id: 'd1', branchDeleted: true });
    expect(runGit(repo, ['branch', '--list', 'feature/task']).trim()).toBe('');
    expect(await listWorktreeArchives(repo)).toEqual([]);

    const second = createArchivableWorktree();
    await archiveWorktree(second.repo, { directory: second.linked, id: 'd2' });
    runGit(second.repo, ['worktree', 'add', second.linked, 'feature/task']);
    await expect(deleteWorktreeArchive(second.repo, { id: 'd2', deleteBranch: true })).resolves.toEqual({ id: 'd2', branchDeleted: false });
    await expect(deleteWorktreeArchive(second.repo, { id: 'd2' })).rejects.toThrow('not found');
  });

  describe('with a submodule', () => {
    const gitFile = (cwd, args) => runGit(cwd, ['-c', 'protocol.file.allow=always', ...args]);
    const archiveStore = (repo, id) => path.join(repo, '.git', 'openchamber', 'archive', id);
    const identify = (cwd) => {
      runGit(cwd, ['config', 'user.email', 'test@example.com']);
      runGit(cwd, ['config', 'user.name', 'Test User']);
    };
    const createLibrary = (name) => {
      const library = path.join(createTempDir(), name);
      runGit(path.dirname(library), ['init', '-b', 'main', name]);
      identify(library);
      fs.writeFileSync(path.join(library, 'parser.js'), 'parse\n');
      runGit(library, ['add', '.']);
      runGit(library, ['commit', '-m', 'library']);
      return library;
    };
    const addSparseArchiveWorktree = (repo, linked) => {
      runGit(repo, ['worktree', 'add', '--no-checkout', linked, 'feature/task']);
      runGit(linked, ['sparse-checkout', 'set', '--sparse-index', 'vendor']);
      runGit(linked, ['reset', '--hard', 'HEAD']);
    };
    const createLargeArchiveBranch = (repo) => {
      const mktree = (records) => execFileSync('git', ['mktree'], {
        cwd: repo, input: records.join('\n') + '\n', encoding: 'utf8',
      }).trim();
      const blob = runGit(repo, ['rev-parse', 'HEAD:.gitmodules']).trim();
      // Reuse one subtree so the listing is large without checking out 125,000 files.
      const leaf = mktree(Array.from({ length: 1000 }, (_, i) => (
        `100644 blob ${blob}\tfile-${String(i).padStart(4, '0')}-${'x'.repeat(110)}`
      )));
      const directoryCount = 125;
      const bulk = mktree(Array.from({ length: directoryCount }, (_, i) => (
        `040000 tree ${leaf}\tdir-${String(i).padStart(3, '0')}`
      )));
      const tree = mktree([runGit(repo, ['ls-tree', 'HEAD']).trimEnd(), `040000 tree ${bulk}\tbulk`]);
      const head = runGit(repo, ['commit-tree', tree, '-p', 'HEAD', '-m', 'Add repeated subtrees']).trim();
      runGit(repo, ['branch', 'feature/task', head]);
      const sample = runGit(repo, ['ls-tree', '-r', '-z', head, '--', 'bulk/dir-000']);
      expect(Buffer.byteLength(sample) * directoryCount).toBeGreaterThan(20 * 1024 * 1024);
      return bulk;
    };
    // A worktree whose vendor/lib holds an unpushed commit on its own branch,
    // an edit and a new file: the work the issue lost.
    const createWorktreeWithSubmoduleWork = ({ largeTree = false } = {}) => {
      const library = createLibrary('lib');
      const repo = createTempDir();
      runGit(repo, ['init', '-b', 'main']);
      identify(repo);
      gitFile(repo, ['submodule', 'add', library, 'vendor/lib']);
      runGit(repo, ['commit', '-m', 'Add lib']);
      const linked = path.join(createTempDir(), 'linked');
      const bulk = largeTree ? createLargeArchiveBranch(repo) : null;
      if (bulk) addSparseArchiveWorktree(repo, linked);
      else runGit(repo, ['worktree', 'add', '-b', 'feature/task', linked]);
      gitFile(linked, ['submodule', 'update', '--init']);
      const sub = path.join(linked, 'vendor/lib');
      identify(sub);
      runGit(sub, ['checkout', '-b', 'csv-trim']);
      fs.writeFileSync(path.join(sub, 'parser.js'), 'parse and trim\n');
      runGit(sub, ['commit', '-am', 'Trim CSV cells']);
      const unpushed = runGit(sub, ['rev-parse', 'HEAD']).trim();
      fs.writeFileSync(path.join(sub, 'parser.js'), 'parse, trim and quote\n');
      fs.writeFileSync(path.join(sub, 'quotes.test.js'), 'test quotes\n');
      return { library, repo, linked, sub, unpushed, bulk };
    };

    it('archives and restores dirty work and a gitlink past a large sparse tree listing', async () => {
      if (!canRunGit()) return;
      const { repo, linked, sub, unpushed, bulk } = createWorktreeWithSubmoduleWork({ largeTree: true });
      const id = 'large-tree';
      fs.writeFileSync(path.join(linked, 'notes.txt'), 'dirty parent work\n');
      expect(fs.existsSync(path.join(linked, 'bulk'))).toBe(false);

      const archive = await archiveWorktree(repo, { directory: linked, id }).catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`Archive failed: ${message.slice(-200).replaceAll('\0', ' ')}`);
      });
      expect(fs.existsSync(linked)).toBe(false);
      expect(runGit(repo, ['rev-parse', `${archive.commit}:bulk`]).trim()).toBe(bulk);
      expect(runGit(repo, ['rev-parse', `${archive.commit}:vendor/lib`]).trim()).toBe(unpushed);

      addSparseArchiveWorktree(repo, linked);
      await expect(restoreWorktreeArchive(linked, { id })).resolves.toEqual({ id, conflicts: false });
      expect(fs.readFileSync(path.join(linked, 'notes.txt'), 'utf8')).toBe('dirty parent work\n');
      expect(runGit(sub, ['rev-parse', 'HEAD']).trim()).toBe(unpushed);
      expect(fs.readFileSync(path.join(sub, 'parser.js'), 'utf8')).toBe('parse, trim and quote\n');
      expect(fs.readFileSync(path.join(sub, 'quotes.test.js'), 'utf8')).toBe('test quotes\n');
    }, 30_000);

    it('keeps the worktree when git fails after listing some gitlinks', async () => {
      if (process.platform === 'win32' || !canRunGit()) return;
      const { repo, linked, sub } = createWorktreeWithSubmoduleWork();
      const id = 'incomplete-tree';
      const wrapper = path.join(createTempDir(), 'git-tree-fails');
      const diagnostic = 'fatal: tree listing stopped';
      fs.writeFileSync(wrapper, [
        '#!/bin/sh',
        'case " $* " in',
        '  *" ls-tree "*)',
        '    git "$@" || exit $?',
        `    printf '%s\\n' '${diagnostic}' >&2`,
        "    printf '%65536s' '' | tr ' ' x >&2",
        '    exit 128 ;;',
        'esac',
        'exec git "$@"',
        '',
      ].join('\n'), { mode: 0o755 });

      let message;
      vi.stubEnv('OPENCHAMBER_GIT_BINARY', wrapper);
      try {
        message = await archiveWorktree(repo, { directory: linked, id }).then(
          () => null,
          (error) => error instanceof Error ? error.message : String(error),
        );
      } finally {
        vi.unstubAllEnvs();
      }
      expect(fs.readFileSync(path.join(sub, 'quotes.test.js'), 'utf8')).toBe('test quotes\n');
      expect(await listWorktreeArchives(repo)).toEqual([]);
      expect(fs.existsSync(archiveStore(repo, id))).toBe(false);
      expect(message !== null && message.includes(diagnostic)).toBe(true);
      expect(message?.includes('160000 commit')).toBe(false);
      expect(Buffer.byteLength(message ?? '')).toBeLessThanOrEqual(4096);
    });

    it.each([
      {
        name: 'cannot tell whether a clean submodule has unpushed commits',
        id: 'unread-commits',
        match: 'rev-list -n1 --all',
        script: "echo 'fatal: commits could not be read' >&2; exit 128",
        error: { code: 'WORKTREE_ARCHIVE_SUBMODULE', message: expect.stringContaining('fatal: commits could not be read') },
      },
      {
        name: 'lists a submodule path that is not valid UTF-8',
        id: 'invalid-path',
        match: 'ls-tree -r -z',
        script: "printf '160000 commit %040d\\tvendor/\\377\\000' 0; exit 0",
        error: { message: 'git ls-tree listed a submodule path that is not valid UTF-8' },
      },
    ])('keeps a clean submodule and its unpushed branch when git $name', async ({ id, match, script, error }) => {
      if (process.platform === 'win32' || !canRunGit()) return;
      const { repo, linked, sub, unpushed } = createWorktreeWithSubmoduleWork();
      runGit(sub, ['reset', '--hard']);
      runGit(sub, ['clean', '-fd']);
      const recorded = runGit(linked, ['rev-parse', 'HEAD:vendor/lib']).trim();
      runGit(sub, ['checkout', '--detach', recorded]);
      expect(runGit(linked, ['status', '--porcelain'])).toBe('');
      const wrapper = path.join(createTempDir(), 'git-read-fails');
      fs.writeFileSync(wrapper, [
        '#!/bin/sh',
        'case " $* " in',
        `  *" ${match} "*) ${script} ;;`,
        'esac',
        'exec git "$@"',
        '',
      ].join('\n'), { mode: 0o755 });

      vi.stubEnv('OPENCHAMBER_GIT_BINARY', wrapper);
      try {
        await expect(archiveWorktree(repo, { directory: linked, id })).rejects.toMatchObject(error);
      } finally {
        vi.unstubAllEnvs();
      }
      expect(runGit(sub, ['rev-parse', 'HEAD']).trim()).toBe(recorded);
      expect(runGit(sub, ['rev-parse', 'csv-trim']).trim()).toBe(unpushed);
      expect(await listWorktreeArchives(repo)).toEqual([]);
      expect(fs.existsSync(archiveStore(repo, id))).toBe(false);
    });

    it('keeps dirty submodule work when git cannot inspect its checkout', async () => {
      if (process.platform === 'win32' || !canRunGit()) return;
      const { repo, linked, sub, unpushed } = createWorktreeWithSubmoduleWork();
      const id = 'unreadable-submodule';
      const wrapper = path.join(createTempDir(), 'git-submodule-unreadable');
      const diagnostic = 'fatal: submodule checkout could not be inspected';
      fs.writeFileSync(wrapper, [
        '#!/bin/sh',
        'if [ "$1" = -C ]; then cd "$2" || exit 128; shift 2; fi',
        'case " $* " in',
        '  *" rev-parse --show-toplevel "*)',
        `    if [ "$(pwd -P)" = "$ARCHIVE_TEST_SUBMODULE" ]; then echo '${diagnostic}' >&2; exit 128; fi ;;`,
        'esac',
        'exec git "$@"',
        '',
      ].join('\n'), { mode: 0o755 });

      vi.stubEnv('OPENCHAMBER_GIT_BINARY', wrapper);
      vi.stubEnv('ARCHIVE_TEST_SUBMODULE', fs.realpathSync(sub));
      try {
        await expect(archiveWorktree(repo, { directory: linked, id })).rejects.toThrow(diagnostic);
      } finally {
        vi.unstubAllEnvs();
      }
      expect(runGit(sub, ['rev-parse', 'HEAD']).trim()).toBe(unpushed);
      expect(fs.readFileSync(path.join(sub, 'parser.js'), 'utf8')).toBe('parse, trim and quote\n');
      expect(fs.readFileSync(path.join(sub, 'quotes.test.js'), 'utf8')).toBe('test quotes\n');
      expect(await listWorktreeArchives(repo)).toEqual([]);
      expect(fs.existsSync(archiveStore(repo, id))).toBe(false);
    });

    it('restores the submodule\'s unpushed commit, branch, staged and unstaged edits and new file into a checkout that fetched it again', async () => {
      if (!canRunGit()) return;
      const { library, repo, linked, sub, unpushed } = createWorktreeWithSubmoduleWork();
      // A ref the archive does not keep, holding only pushed commits, does not stop it.
      runGit(sub, ['update-ref', 'refs/keep/base', 'origin/main']);
      fs.writeFileSync(path.join(sub, 'parser.js'), 'parse, trim and quote  \n');
      runGit(sub, ['add', 'parser.js']);
      fs.writeFileSync(path.join(sub, 'parser.js'), 'parse, trim, quote and escape\n');

      await archiveWorktree(repo, { directory: linked, id: 's1' });
      expect(fs.existsSync(linked)).toBe(false);

      runGit(repo, ['worktree', 'add', linked, 'feature/task']);
      // What worktree setup does: a clone inside the folder, detached at the gitlink.
      runGit(linked, ['clone', '--quiet', '--no-checkout', '--no-tags', library, 'vendor/lib']);
      runGit(sub, ['checkout', '--quiet', '--detach', runGit(linked, ['rev-parse', 'HEAD:vendor/lib']).trim()]);
      runGit(sub, ['config', 'apply.whitespace', 'error']);
      await expect(restoreWorktreeArchive(linked, { id: 's1' })).resolves.toEqual({ id: 's1', conflicts: false });

      expect(runGit(sub, ['symbolic-ref', '--short', 'HEAD']).trim()).toBe('csv-trim');
      expect(runGit(sub, ['rev-parse', 'HEAD']).trim()).toBe(unpushed);
      expect(runGit(sub, ['log', '-1', '--format=%s']).trim()).toBe('Trim CSV cells');
      expect(fs.readFileSync(path.join(sub, 'parser.js'), 'utf8')).toBe('parse, trim, quote and escape\n');
      expect(runGit(sub, ['show', ':parser.js'])).toBe('parse, trim and quote  \n');
      expect(fs.readFileSync(path.join(sub, 'quotes.test.js'), 'utf8')).toBe('test quotes\n');
      expect(runGit(sub, ['status', '--porcelain']).split('\n').filter(Boolean).sort()).toEqual(['?? quotes.test.js', 'MM parser.js']);
      expect(await listWorktreeArchives(repo)).toEqual([]);
      expect(fs.existsSync(archiveStore(repo, 's1'))).toBe(false);
    });

    it('keeps a staged pointer to an ignored nested submodule that is not checked out', async () => {
      if (!canRunGit()) return;
      const { library, repo, linked, sub } = createWorktreeWithSubmoduleWork();
      const [first, second] = ['1', '2'].map((digit) => digit.repeat(40));
      fs.writeFileSync(path.join(sub, '.gitmodules'), '[submodule "deps"]\n\tpath = deps/x\n\turl = ./x\n\tignore = all\n');
      runGit(sub, ['update-index', '--add', '--cacheinfo', `160000,${first},deps/x`]);
      runGit(sub, ['add', '.gitmodules']);
      runGit(sub, ['commit', '-m', 'Add deps/x']);
      fs.mkdirSync(path.join(sub, 'deps', 'x'), { recursive: true });
      runGit(sub, ['update-index', '--cacheinfo', `160000,${second},deps/x`]);
      runGit(sub, ['add', 'parser.js']);

      await archiveWorktree(repo, { directory: linked, id: 's-nested' });
      runGit(repo, ['worktree', 'add', linked, 'feature/task']);
      runGit(linked, ['clone', '--quiet', '--no-checkout', '--no-tags', library, 'vendor/lib']);
      runGit(sub, ['checkout', '--quiet', '--detach', runGit(linked, ['rev-parse', 'HEAD:vendor/lib']).trim()]);
      await expect(restoreWorktreeArchive(linked, { id: 's-nested' })).resolves.toEqual({ id: 's-nested', conflicts: false });

      expect(runGit(sub, ['rev-parse', ':deps/x']).trim()).toBe(second);
      expect(runGit(sub, ['show', ':parser.js'])).toBe('parse, trim and quote\n');
    });

    it('restores a nested submodule and a stash into a checkout whose submodules were never fetched', async () => {
      if (!canRunGit()) return;
      const inner = createLibrary('inner');
      const library = createLibrary('lib');
      gitFile(library, ['submodule', 'add', inner, 'deps/inner']);
      runGit(library, ['commit', '-m', 'Add inner']);
      const repo = createTempDir();
      runGit(repo, ['init', '-b', 'main']);
      identify(repo);
      gitFile(repo, ['submodule', 'add', library, 'vendor/lib']);
      runGit(repo, ['commit', '-m', 'Add lib']);
      const linked = path.join(createTempDir(), 'linked');
      runGit(repo, ['worktree', 'add', '-b', 'feature/task', linked]);
      gitFile(linked, ['submodule', 'update', '--init', '--recursive']);
      const sub = path.join(linked, 'vendor/lib');
      const nested = path.join(sub, 'deps/inner');
      identify(sub);
      identify(nested);
      fs.writeFileSync(path.join(nested, 'parser.js'), 'inner change\n');
      runGit(nested, ['commit', '-am', 'Inner change']);
      const nestedCommit = runGit(nested, ['rev-parse', 'HEAD']).trim();
      fs.writeFileSync(path.join(sub, 'parser.js'), 'stashed\n');
      runGit(sub, ['stash', 'push', '-m', 'half done']);

      await archiveWorktree(repo, { directory: linked, id: 's2' });
      runGit(repo, ['worktree', 'add', linked, 'feature/task']);
      expect(fs.existsSync(path.join(sub, '.git'))).toBe(false);
      await expect(restoreWorktreeArchive(linked, { id: 's2' })).resolves.toEqual({ id: 's2', conflicts: false });

      expect(runGit(nested, ['rev-parse', 'HEAD']).trim()).toBe(nestedCommit);
      expect(fs.readFileSync(path.join(nested, 'parser.js'), 'utf8')).toBe('inner change\n');
      expect(runGit(sub, ['stash', 'list', '--format=%gs']).trim()).toBe('On (no branch): half done');
      expect(runGit(sub, ['remote', 'get-url', 'origin']).trim()).toBe(library);
      expect(runGit(sub, ['status', '--porcelain']).trim()).toBe('M deps/inner');
    });

    it('keeps a commit only a tag holds, and puts HEAD back on the archived commit when its branch moved on', async () => {
      if (!canRunGit()) return;
      const { library, repo, linked, sub } = createWorktreeWithSubmoduleWork();
      runGit(sub, ['commit', '-qam', 'Edit on csv-trim']);
      runGit(sub, ['checkout', '-q', '--detach']);
      runGit(sub, ['commit', '-q', '--allow-empty', '-m', 'Tagged only']);
      runGit(sub, ['tag', '-a', '-m', 'try', 'experiment']);
      const tagged = runGit(sub, ['rev-parse', 'HEAD']).trim();
      // HEAD on main at the commit the remote had, with an edit.
      runGit(sub, ['checkout', '-q', 'main']);
      const archivedHead = runGit(sub, ['rev-parse', 'HEAD']).trim();
      fs.writeFileSync(path.join(sub, 'parser.js'), 'edit on main\n');
      await archiveWorktree(repo, { directory: linked, id: 's5' });

      // The remote's main moves on before the restore fetches it again.
      fs.writeFileSync(path.join(library, 'later.js'), 'later\n');
      runGit(library, ['add', '.']);
      runGit(library, ['commit', '-qm', 'Later']);
      runGit(repo, ['worktree', 'add', linked, 'feature/task']);
      runGit(linked, ['clone', '--quiet', '--no-checkout', '--no-tags', library, 'vendor/lib']);
      runGit(sub, ['checkout', '--quiet', '--detach', runGit(linked, ['rev-parse', 'HEAD:vendor/lib']).trim()]);
      await expect(restoreWorktreeArchive(linked, { id: 's5' })).resolves.toEqual({ id: 's5', conflicts: false });

      expect(runGit(sub, ['rev-parse', 'HEAD']).trim()).toBe(archivedHead);
      expect(runGit(sub, ['symbolic-ref', '--short', 'HEAD']).trim()).toBe(`main-archived-${archivedHead.slice(0, 8)}`);
      expect(fs.readFileSync(path.join(sub, 'parser.js'), 'utf8')).toBe('edit on main\n');
      expect(runGit(sub, ['rev-parse', 'experiment^{commit}']).trim()).toBe(tagged);
      expect(runGit(sub, ['cat-file', '-t', 'experiment']).trim()).toBe('tag');
    });

    it('refuses to archive, naming the submodule, when a ref it does not keep holds unpushed work, and deletes nothing', async () => {
      if (!canRunGit()) return;
      const { repo, linked, sub } = createWorktreeWithSubmoduleWork();
      runGit(sub, ['notes', 'add', '-m', 'review later']);

      await expect(archiveWorktree(repo, { directory: linked, id: 's3' })).rejects.toMatchObject({
        code: 'WORKTREE_ARCHIVE_SUBMODULE',
        message: expect.stringMatching(/vendor\/lib: refs\/notes\/commits /),
      });
      expect(fs.readFileSync(path.join(sub, 'quotes.test.js'), 'utf8')).toBe('test quotes\n');
      expect(runGit(sub, ['for-each-ref', 'refs/openchamber/']).trim()).toBe('');
      expect(await listWorktreeArchives(repo)).toEqual([]);
      expect(fs.existsSync(archiveStore(repo, 's3'))).toBe(false);
    });

    it('deletes the saved submodule work with the archive, and never restores without it', async () => {
      if (!canRunGit()) return;
      const { repo, linked } = createWorktreeWithSubmoduleWork();
      await archiveWorktree(repo, { directory: linked, id: 's4' });
      expect(fs.existsSync(archiveStore(repo, 's4'))).toBe(true);
      fs.renameSync(archiveStore(repo, 's4'), `${archiveStore(repo, 's4')}-moved`);
      runGit(repo, ['worktree', 'add', linked, 'feature/task']);
      await expect(restoreWorktreeArchive(linked, { id: 's4' })).rejects.toMatchObject({
        code: 'WORKTREE_ARCHIVE_NOT_APPLIED',
        message: expect.stringContaining('vendor/lib'),
      });
      expect((await listWorktreeArchives(repo)).map((entry) => entry.id)).toEqual(['s4']);

      fs.renameSync(`${archiveStore(repo, 's4')}-moved`, archiveStore(repo, 's4'));
      await deleteWorktreeArchive(repo, { id: 's4' });
      expect(fs.existsSync(archiveStore(repo, 's4'))).toBe(false);
    });
  });
});

// ---------------------------------------------------------------------------
// checkoutCommit
// ---------------------------------------------------------------------------

describe('checkoutCommit', () => {
  it('checks out a valid commit and puts the repo in detached HEAD state', async () => {
    const { tmpDir, git } = await createTempRepo();
    const filePath = path.join(tmpDir, 'file.txt');
    await fs.promises.writeFile(filePath, 'first', 'utf8');
    await git.add('file.txt');
    const firstCommit = await git.commit('First commit');

    await fs.promises.writeFile(filePath, 'second', 'utf8');
    await git.add('file.txt');
    await git.commit('Second commit');

    const result = await checkoutCommit(tmpDir, firstCommit.commit);
    expect(result).toEqual({ success: true });

    const status = await git.status();
    expect(status.detached).toBe(true);
  });

  it('throws an error for an invalid/nonexistent hash', async () => {
    const { tmpDir } = await createTempRepo();
    await expect(checkoutCommit(tmpDir, 'invalidhash123')).rejects.toThrow();
  });
});

// ---------------------------------------------------------------------------
// checkoutBranch
// ---------------------------------------------------------------------------

describe('checkoutBranch', () => {
  const commitDocsFolderWithEdit = (repository) => {
    const guide = path.join(repository, 'docs', 'guide.md');
    fs.mkdirSync(path.dirname(guide));
    fs.writeFileSync(guide, 'committed\n');
    runGit(repository, ['add', 'docs']);
    runGit(repository, ['commit', '-m', 'docs']);
    fs.writeFileSync(guide, 'unstaged edit\n');
    return guide;
  };

  it('checks out a local branch by name', async () => {
    const { repository } = createRepositoryWithRemote();
    runGit(repository, ['branch', 'feature']);

    const result = await checkoutBranch(repository, 'feature');

    expect(result).toEqual({ success: true, branch: 'feature' });
    expect(runGit(repository, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()).toBe('feature');
  });

  it('creates a tracking local branch instead of detaching HEAD on a remote branch', async () => {
    const { repository } = createRepositoryWithRemote({ defaultBranch: 'react' });

    const result = await checkoutBranch(repository, 'origin/react');

    expect(result).toEqual({ success: true, branch: 'react' });
    expect(runGit(repository, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()).toBe('react');
    expect(runGit(repository, ['rev-parse', '--abbrev-ref', 'react@{upstream}']).trim()).toBe('origin/react');
  });

  it('checks out the existing local branch when a remote branch is picked', async () => {
    const { repository } = createRepositoryWithRemote({ defaultBranch: 'react' });
    runGit(repository, ['branch', 'react', 'origin/react']);

    const result = await checkoutBranch(repository, 'origin/react');

    expect(result).toEqual({ success: true, branch: 'react' });
    expect(runGit(repository, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()).toBe('react');
  });

  it('accepts the remotes/ prefixed form of a remote branch', async () => {
    const { repository } = createRepositoryWithRemote({ defaultBranch: 'react' });

    const result = await checkoutBranch(repository, 'remotes/origin/react');

    expect(result).toEqual({ success: true, branch: 'react' });
    expect(runGit(repository, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()).toBe('react');
  });

  it('prefers a local branch whose name looks like a remote ref', async () => {
    const { repository } = createRepositoryWithRemote({ defaultBranch: 'react' });
    runGit(repository, ['branch', 'origin/react']);

    const result = await checkoutBranch(repository, 'origin/react');

    expect(result).toEqual({ success: true, branch: 'origin/react' });
    expect(runGit(repository, ['symbolic-ref', 'HEAD']).trim()).toBe('refs/heads/origin/react');
  });

  it('rejects an unknown branch and leaves a tracked folder of that name alone', async () => {
    const { repository } = createRepositoryWithRemote();
    const guide = commitDocsFolderWithEdit(repository);

    await expect(checkoutBranch(repository, 'docs')).rejects.toThrow(/invalid reference/);

    expect(fs.readFileSync(guide, 'utf8')).toBe('unstaged edit\n');
    expect(runGit(repository, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()).toBe('next');
  });

  it('rejects a name git would read as an option or the separator and leaves a tracked file of that name alone', async () => {
    const { repository } = createRepositoryWithRemote();
    const dashes = path.join(repository, '--');
    fs.writeFileSync(dashes, 'committed\n');
    runGit(repository, ['add', '--', '--']);
    runGit(repository, ['commit', '-m', 'dashes']);
    fs.writeFileSync(dashes, 'unstaged edit\n');

    await expect(checkoutBranch(repository, '--')).rejects.toThrow(/Invalid branch name/);

    expect(fs.readFileSync(dashes, 'utf8')).toBe('unstaged edit\n');
  });

  it('tracks the remote branch for a name only the remote has, also next to a tracked folder of that name', async () => {
    const { repository } = createRepositoryWithRemote();
    const guide = commitDocsFolderWithEdit(repository);
    runGit(repository, ['push', 'origin', 'HEAD:docs']);
    runGit(repository, ['fetch', 'origin']);

    const result = await checkoutBranch(repository, 'docs');

    expect(result).toEqual({ success: true, branch: 'docs' });
    expect(runGit(repository, ['rev-parse', '--abbrev-ref', 'docs@{upstream}']).trim()).toBe('origin/docs');
    expect(fs.readFileSync(guide, 'utf8')).toBe('unstaged edit\n');
  });

  it('fetches a remote-only branch that was never fetched locally (#2735)', async () => {
    const { repository, remote } = createRepositoryWithRemote({ defaultBranch: 'react' });
    // A collaborator pushes straight to the remote; this repository never
    // fetches, so `remotes/origin/collab` is listed (#2098) with no local ref.
    const collaborator = createTempDir();
    runGit(collaborator, ['clone', remote, '.']);
    runGit(collaborator, ['config', 'user.email', 'test@example.com']);
    runGit(collaborator, ['config', 'user.name', 'Test']);
    runGit(collaborator, ['checkout', '-b', 'collab']);
    runGit(collaborator, ['push', 'origin', 'collab']);

    const result = await checkoutBranch(repository, 'remotes/origin/collab');

    expect(result).toEqual({ success: true, branch: 'collab' });
    expect(runGit(repository, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()).toBe('collab');
    expect(runGit(repository, ['rev-parse', '--abbrev-ref', 'collab@{upstream}']).trim()).toBe('origin/collab');
  });

  it('reports a clear failure when the remote branch no longer exists', async () => {
    const { repository } = createRepositoryWithRemote({ defaultBranch: 'react' });

    await expect(checkoutBranch(repository, 'remotes/origin/never-pushed')).rejects.toThrow(
      /Failed to fetch never-pushed from origin/
    );
  });
});

// ---------------------------------------------------------------------------
// pull
// ---------------------------------------------------------------------------

describe('cherryPick', () => {
  it('cherry-picks a commit that applies cleanly', async () => {
    const { tmpDir, git } = await createTempRepo();
    const filePath = path.join(tmpDir, 'file.txt');
    await fs.promises.writeFile(filePath, 'line1\nline2\n', 'utf8');
    await git.add('file.txt');
    await git.commit('Initial commit');

    await git.checkoutBranch('feature', 'HEAD');
    await fs.promises.writeFile(filePath, 'line1\nline2\nline3\n', 'utf8');
    await git.add('file.txt');
    const featureCommit = await git.commit('Add line3');

    await git.checkout('main');
    const result = await cherryPick(tmpDir, featureCommit.commit);
    expect(result).toEqual({ success: true, conflict: false });

    const content = await fs.promises.readFile(filePath, 'utf8');
    expect(content).toBe('line1\nline2\nline3\n');
  });

  it('returns conflict info when cherry-picking a conflicting commit', async () => {
    const { tmpDir, git } = await createTempRepo();
    const filePath = path.join(tmpDir, 'file.txt');
    await fs.promises.writeFile(filePath, 'line1\nline2\n', 'utf8');
    await git.add('file.txt');
    await git.commit('Initial commit');

    await git.checkoutBranch('feature', 'HEAD');
    await fs.promises.writeFile(filePath, 'line1\nfeature-line2\n', 'utf8');
    await git.add('file.txt');
    const featureCommit = await git.commit('Change line2 in feature');

    await git.checkout('main');
    await fs.promises.writeFile(filePath, 'line1\nmain-line2\n', 'utf8');
    await git.add('file.txt');
    await git.commit('Change line2 in main');

    const result = await cherryPick(tmpDir, featureCommit.commit);
    expect(result.success).toBe(false);
    expect(result.conflict).toBe(true);
    expect(Array.isArray(result.conflictFiles)).toBe(true);
    expect(result.conflictFiles.length).toBeGreaterThan(0);
  });

  it('throws instead of reporting a conflict when the commit is already on the branch', async () => {
    const { tmpDir, git } = await createTempRepo();
    const filePath = path.join(tmpDir, 'file.txt');
    await fs.promises.writeFile(filePath, 'line1\n', 'utf8');
    await git.add('file.txt');
    await git.commit('Initial commit');

    await fs.promises.writeFile(filePath, 'line1\nline2\n', 'utf8');
    await git.add('file.txt');
    const appliedCommit = await git.commit('Add line2');

    await expect(cherryPick(tmpDir, appliedCommit.commit)).rejects.toThrow('git cherry-pick --skip');
  });

  it('throws instead of reporting an open merge conflict as its own', async () => {
    const { tmpDir, git } = await createTempRepo();
    const commitFile = async (name, text) => {
      await fs.promises.writeFile(path.join(tmpDir, name), text, 'utf8');
      await git.add(name);
      return (await git.commit(`Write ${name}`)).commit;
    };
    await commitFile('file.txt', 'base\n');
    await git.checkoutBranch('other', 'HEAD');
    const unrelatedCommit = await commitFile('other.txt', 'other\n');
    await git.checkoutBranch('feature', 'main');
    await commitFile('file.txt', 'feature\n');
    await git.checkout('main');
    await commitFile('file.txt', 'main\n');
    expect(await git.raw(['merge', 'feature'])).toContain('CONFLICT');

    await expect(cherryPick(tmpDir, unrelatedCommit)).rejects.toThrow('you have unmerged files');
  });

  it('throws for an invalid/nonexistent hash', async () => {
    const { tmpDir } = await createTempRepo();
    await expect(cherryPick(tmpDir, 'deadbeef00000000')).rejects.toThrow();
  });
});

// ---------------------------------------------------------------------------
// continueRebase / continueMerge
// ---------------------------------------------------------------------------

describe.runIf(canRunGit())('continuing a conflicted rebase or merge', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  /** `feature` and `main` both change file.txt; `main` is checked out. */
  async function createConflictingBranches() {
    const { tmpDir, git } = await createTempRepo();
    const filePath = path.join(tmpDir, 'file.txt');
    await fs.promises.writeFile(filePath, 'base\n', 'utf8');
    await git.add('file.txt');
    await git.commit('Initial commit');

    await git.checkoutBranch('feature', 'HEAD');
    await fs.promises.writeFile(filePath, 'feature\n', 'utf8');
    await git.add('file.txt');
    await git.commit('Change file in feature');

    await git.checkout('main');
    await fs.promises.writeFile(filePath, 'main\n', 'utf8');
    await git.add('file.txt');
    await git.commit('Change file in main');

    // An editor that fails and inherited variables simple-git refuses in an
    // explicit env. Continuing must neither open an editor nor trip that check.
    vi.stubEnv('GIT_EDITOR', 'false');
    vi.stubEnv('PAGER', 'less');
    vi.stubEnv('GIT_ASKPASS', 'false');

    return { tmpDir, git, filePath };
  }

  it('finishes a rebase after the conflict is resolved', async () => {
    const { tmpDir, git, filePath } = await createConflictingBranches();
    await git.checkout('feature');
    expect(await rebase(tmpDir, { onto: 'main' })).toMatchObject({ success: false, conflict: true });

    await fs.promises.writeFile(filePath, 'resolved\n', 'utf8');
    await git.add('file.txt');

    expect(await continueRebase(tmpDir)).toEqual({ success: true, conflict: false });
    const status = await getStatus(tmpDir);
    expect(status.rebaseInProgress).toBeFalsy();
    expect(status.current).toBe('feature');
    expect((await git.log()).latest?.message).toBe('Change file in feature');
  });

  it('reports files that are still conflicted when continuing a rebase', async () => {
    const { tmpDir, git } = await createConflictingBranches();
    await git.checkout('feature');
    await rebase(tmpDir, { onto: 'main' });

    expect(await continueRebase(tmpDir)).toEqual({ success: false, conflict: true, conflictFiles: ['file.txt'] });
  });

  it('reports a conflict in the next commit after skipping an emptied one', async () => {
    const { tmpDir, git, filePath } = await createConflictingBranches();
    // The apply backend stops with "No changes" instead of dropping the commit.
    await git.addConfig('rebase.backend', 'apply');
    await git.checkout('feature');
    await fs.promises.writeFile(filePath, 'feature again\n', 'utf8');
    await git.add('file.txt');
    await git.commit('Change file in feature again');
    await rebase(tmpDir, { onto: 'main' });

    // Resolving to main's content leaves nothing to commit, so the first
    // commit is skipped and applying the second one conflicts.
    await fs.promises.writeFile(filePath, 'main\n', 'utf8');
    await git.add('file.txt');

    expect(await continueRebase(tmpDir)).toEqual({ success: false, conflict: true, conflictFiles: ['file.txt'] });
    expect((await getStatus(tmpDir)).rebaseInProgress).toBeTruthy();
  });

  it('reports a merge in progress with its head and message', async () => {
    const { tmpDir, git } = await createConflictingBranches();
    const featureHead = (await git.revparse(['feature'])).trim();
    expect(await merge(tmpDir, { branch: 'feature' })).toMatchObject({ success: false, conflict: true });

    expect((await getStatus(tmpDir)).mergeInProgress).toEqual({
      head: featureHead.slice(0, 7),
      message: "Merge branch 'feature'",
    });
  });

  it('finishes a merge after the conflict is resolved', async () => {
    const { tmpDir, git, filePath } = await createConflictingBranches();
    expect(await merge(tmpDir, { branch: 'feature' })).toMatchObject({ success: false, conflict: true });

    await fs.promises.writeFile(filePath, 'resolved\n', 'utf8');
    await git.add('file.txt');

    expect(await continueMerge(tmpDir)).toEqual({ success: true, conflict: false });
    const status = await getStatus(tmpDir);
    expect(status.mergeInProgress).toBeFalsy();
    expect((await git.log()).latest?.message).toBe("Merge branch 'feature'");
  });
});

// ---------------------------------------------------------------------------
// revertCommit
// ---------------------------------------------------------------------------

describe('revertCommit', () => {
  it('reverts a commit and stages the revert changes', async () => {
    const { tmpDir, git } = await createTempRepo();
    const filePath = path.join(tmpDir, 'file.txt');
    await fs.promises.writeFile(filePath, 'line1\nline2\n', 'utf8');
    await git.add('file.txt');
    await git.commit('Initial commit');

    await fs.promises.writeFile(filePath, 'line1\nline2\nline3\n', 'utf8');
    await git.add('file.txt');
    const changeCommit = await git.commit('Add line3');

    const result = await revertCommit(tmpDir, changeCommit.commit);
    expect(result).toEqual({ success: true, conflict: false });

    const status = await git.status();
    expect(status.staged.length).toBeGreaterThan(0);
    const content = await fs.promises.readFile(filePath, 'utf8');
    expect(content).toBe('line1\nline2\n');
  });

  it('returns conflict info when reverting causes a conflict', async () => {
    const { tmpDir, git } = await createTempRepo();
    const filePath = path.join(tmpDir, 'file.txt');
    await fs.promises.writeFile(filePath, 'line1\nline2\nline3\n', 'utf8');
    await git.add('file.txt');
    await git.commit('Initial commit');

    await fs.promises.writeFile(filePath, 'line1\nchanged-a\nline3\n', 'utf8');
    await git.add('file.txt');
    const commitA = await git.commit('Change line2 to changed-a');

    await fs.promises.writeFile(filePath, 'line1\nchanged-b\nline3\n', 'utf8');
    await git.add('file.txt');
    await git.commit('Change line2 to changed-b');

    const result = await revertCommit(tmpDir, commitA.commit);
    expect(result.success).toBe(false);
    expect(result.conflict).toBe(true);
    expect(Array.isArray(result.conflictFiles)).toBe(true);
    expect(result.conflictFiles.length).toBeGreaterThan(0);
  });

  it('throws and keeps the file when an uncommitted change blocks the revert', async () => {
    const { tmpDir, git } = await createTempRepo();
    const filePath = path.join(tmpDir, 'file.txt');
    await fs.promises.writeFile(filePath, 'line1\n', 'utf8');
    await git.add('file.txt');
    await git.commit('Initial commit');

    await fs.promises.writeFile(filePath, 'line1\nline2\n', 'utf8');
    await git.add('file.txt');
    const changeCommit = await git.commit('Add line2');
    await fs.promises.writeFile(filePath, 'line1\nline2\nunsaved\n', 'utf8');

    await expect(revertCommit(tmpDir, changeCommit.commit)).rejects.toThrow('would be overwritten');
    expect(await fs.promises.readFile(filePath, 'utf8')).toBe('line1\nline2\nunsaved\n');
  });

  it('throws for a merge commit', async () => {
    const { tmpDir, git } = await createTempRepo();
    await fs.promises.writeFile(path.join(tmpDir, 'file.txt'), 'line1\n', 'utf8');
    await git.add('file.txt');
    await git.commit('Initial commit');

    await git.checkoutBranch('feature', 'HEAD');
    await fs.promises.writeFile(path.join(tmpDir, 'feature.txt'), 'feature\n', 'utf8');
    await git.add('feature.txt');
    await git.commit('Add feature');
    await git.checkout('main');
    await git.raw(['merge', '--no-ff', '--no-edit', 'feature']);
    const mergeCommit = (await git.revparse(['HEAD'])).trim();

    await expect(revertCommit(tmpDir, mergeCommit)).rejects.toThrow('is a merge');
  });

  it('throws instead of reporting an earlier conflict as its own', async () => {
    const { tmpDir, git } = await createTempRepo();
    const filePath = path.join(tmpDir, 'file.txt');
    const hashes = [];
    for (const line of ['one', 'two', 'three']) {
      await fs.promises.writeFile(filePath, `${line}\n`, 'utf8');
      await git.add('file.txt');
      hashes.push((await git.commit(line)).commit);
    }
    await revertCommit(tmpDir, hashes[1]);

    await expect(revertCommit(tmpDir, hashes[2])).rejects.toThrow('index file is unmerged');
  });

  it('throws for an invalid/nonexistent hash', async () => {
    const { tmpDir } = await createTempRepo();
    await expect(revertCommit(tmpDir, 'deadbeef00000000')).rejects.toThrow();
  });
});

// ---------------------------------------------------------------------------
// resetToCommit
// ---------------------------------------------------------------------------

describe('resetToCommit', () => {
  it('soft reset moves HEAD without touching the working tree', async () => {
    const { tmpDir, git } = await createTempRepo();
    const filePath = path.join(tmpDir, 'file.txt');
    await fs.promises.writeFile(filePath, 'first\n', 'utf8');
    await git.add('file.txt');
    const firstCommit = await git.commit('First commit');

    await fs.promises.writeFile(filePath, 'second\n', 'utf8');
    await git.add('file.txt');
    await git.commit('Second commit');

    const result = await resetToCommit(tmpDir, firstCommit.commit, 'soft');
    expect(result).toEqual({ success: true });

    const log = await git.log();
    expect(log.latest.hash).toBe(firstCommit.commit);
    const content = await fs.promises.readFile(filePath, 'utf8');
    expect(content).toBe('second\n');

    const status = await git.status();
    expect(status.staged.length).toBeGreaterThan(0);
  });

  it('mixed reset moves HEAD and unstages changes', async () => {
    const { tmpDir, git } = await createTempRepo();
    const filePath = path.join(tmpDir, 'file.txt');
    await fs.promises.writeFile(filePath, 'first\n', 'utf8');
    await git.add('file.txt');
    const firstCommit = await git.commit('First commit');

    await fs.promises.writeFile(filePath, 'second\n', 'utf8');
    await git.add('file.txt');
    await git.commit('Second commit');

    const result = await resetToCommit(tmpDir, firstCommit.commit, 'mixed');
    expect(result).toEqual({ success: true });

    const log = await git.log();
    expect(log.latest.hash).toBe(firstCommit.commit);
    const content = await fs.promises.readFile(filePath, 'utf8');
    expect(content).toBe('second\n');

    const status = await git.status();
    expect(status.staged.length).toBe(0);
    expect(status.modified.length).toBeGreaterThan(0);
  });

  it('hard reset with clean working tree succeeds', async () => {
    const { tmpDir, git } = await createTempRepo();
    const filePath = path.join(tmpDir, 'file.txt');
    await fs.promises.writeFile(filePath, 'first\n', 'utf8');
    await git.add('file.txt');
    const firstCommit = await git.commit('First commit');

    await fs.promises.writeFile(filePath, 'second\n', 'utf8');
    await git.add('file.txt');
    await git.commit('Second commit');

    const result = await resetToCommit(tmpDir, firstCommit.commit, 'hard');
    expect(result).toEqual({ success: true });

    const log = await git.log();
    expect(log.latest.hash).toBe(firstCommit.commit);
    const content = await fs.promises.readFile(filePath, 'utf8');
    expect(content).toBe('first\n');

    const status = await git.status();
    expect(status.isClean()).toBe(true);
  });

  it('hard reset with dirty working tree without force throws', async () => {
    const { tmpDir, git } = await createTempRepo();
    const filePath = path.join(tmpDir, 'file.txt');
    await fs.promises.writeFile(filePath, 'first\n', 'utf8');
    await git.add('file.txt');
    const firstCommit = await git.commit('First commit');

    await fs.promises.writeFile(filePath, 'second\n', 'utf8');
    await git.add('file.txt');
    await git.commit('Second commit');

    await fs.promises.writeFile(filePath, 'dirty\n', 'utf8');

    await expect(resetToCommit(tmpDir, firstCommit.commit, 'hard')).rejects.toThrow(
      'Cannot hard reset: uncommitted changes in working tree'
    );
  });

  it('hard reset with dirty working tree with force succeeds', async () => {
    const { tmpDir, git } = await createTempRepo();
    const filePath = path.join(tmpDir, 'file.txt');
    await fs.promises.writeFile(filePath, 'first\n', 'utf8');
    await git.add('file.txt');
    const firstCommit = await git.commit('First commit');

    await fs.promises.writeFile(filePath, 'second\n', 'utf8');
    await git.add('file.txt');
    await git.commit('Second commit');

    await fs.promises.writeFile(filePath, 'dirty\n', 'utf8');

    const result = await resetToCommit(tmpDir, firstCommit.commit, 'hard', true);
    expect(result).toEqual({ success: true });

    const log = await git.log();
    expect(log.latest.hash).toBe(firstCommit.commit);
    const content = await fs.promises.readFile(filePath, 'utf8');
    expect(content).toBe('first\n');
  });
});

// ---------------------------------------------------------------------------
// hash validation
// ---------------------------------------------------------------------------

describe('hash validation', () => {
  it('checkoutCommit rejects non-hex hash', async () => {
    await expect(checkoutCommit('/tmp', '--hard')).rejects.toThrow('Invalid commit hash');
  });

  it('checkoutCommit rejects ref name', async () => {
    await expect(checkoutCommit('/tmp', 'HEAD')).rejects.toThrow('Invalid commit hash');
  });

  it('checkoutCommit accepts valid 40-char hex format', async () => {
    await expect(
      checkoutCommit('/tmp', '1234567890abcdef1234567890abcdef12345678')
    ).rejects.not.toThrow('Invalid commit hash');
  });

  it('cherryPick rejects non-hex hash', async () => {
    await expect(cherryPick('/tmp', '--hard')).rejects.toThrow('Invalid commit hash');
  });

  it('cherryPick rejects ref name', async () => {
    await expect(cherryPick('/tmp', 'HEAD')).rejects.toThrow('Invalid commit hash');
  });

  it('cherryPick accepts valid 40-char hex format', async () => {
    await expect(
      cherryPick('/tmp', '1234567890abcdef1234567890abcdef12345678')
    ).rejects.not.toThrow('Invalid commit hash');
  });

  it('revertCommit rejects non-hex hash', async () => {
    await expect(revertCommit('/tmp', '--hard')).rejects.toThrow('Invalid commit hash');
  });

  it('revertCommit rejects ref name', async () => {
    await expect(revertCommit('/tmp', 'HEAD')).rejects.toThrow('Invalid commit hash');
  });

  it('revertCommit accepts valid 40-char hex format', async () => {
    await expect(
      revertCommit('/tmp', '1234567890abcdef1234567890abcdef12345678')
    ).rejects.not.toThrow('Invalid commit hash');
  });

  it('resetToCommit rejects non-hex hash', async () => {
    await expect(resetToCommit('/tmp', '--hard', 'soft')).rejects.toThrow('Invalid commit hash');
  });

  it('resetToCommit rejects ref name', async () => {
    await expect(resetToCommit('/tmp', 'HEAD', 'soft')).rejects.toThrow('Invalid commit hash');
  });

  it('resetToCommit accepts valid 40-char hex format', async () => {
    await expect(
      resetToCommit('/tmp', '1234567890abcdef1234567890abcdef12345678', 'soft')
    ).rejects.not.toThrow('Invalid commit hash');
  });
});

describe.runIf(canRunGit())('getBranches', () => {
  it('returns a remote default branch whose name is not a conventional fallback', async () => {
    const { repository } = createRepositoryWithRemote({ remoteName: 'origin', defaultBranch: 'react' });

    await expect(getBranches(repository)).resolves.toMatchObject({
      defaultBranches: { origin: 'react' },
    });
  });

  it('does not infer a default branch when no local remote/HEAD exists', async () => {
    const { repository } = createRepositoryWithRemote({ remoteName: 'origin', defaultBranch: 'react' });
    runGit(repository, ['remote', 'set-head', 'origin', '--delete']);

    await expect(getBranches(repository)).resolves.toMatchObject({
      defaultBranches: {},
    });
  });

  it('keeps the branches of a remote that cannot be reached', async () => {
    const { repository, remote } = createRepositoryWithRemote({ remoteName: 'origin', defaultBranch: 'react' });
    fs.rmSync(remote, { recursive: true, force: true });

    const branches = await getBranches(repository, { remote: 'live' });

    expect(branches.all).toContain('remotes/origin/react');
  });

  it('includes remote branches with no local tracking ref and prunes refs deleted on the remote (#2098)', async () => {
    const remote = createTempDir();
    runGit(remote, ['init', '--bare', '--initial-branch=main']);

    const repository = createTempDir();
    runGit(repository, ['init', '-b', 'main']);
    runGit(repository, ['config', 'user.email', 'test@example.com']);
    runGit(repository, ['config', 'user.name', 'Test']);
    fs.writeFileSync(path.join(repository, 'README.md'), '# Test\n');
    runGit(repository, ['add', 'README.md']);
    runGit(repository, ['commit', '-m', 'init']);
    runGit(repository, ['remote', 'add', 'origin', remote]);
    runGit(repository, ['push', '-u', 'origin', 'main']);
    runGit(repository, ['checkout', '-b', 'feature-known']);
    runGit(repository, ['push', '-u', 'origin', 'feature-known']);
    // This tracking ref will go stale: the collaborator deletes the branch on
    // the remote below, and the list must prune it.
    runGit(repository, ['checkout', '-b', 'feature-stale']);
    runGit(repository, ['push', '-u', 'origin', 'feature-stale']);
    runGit(repository, ['checkout', 'main']);
    runGit(repository, ['branch', '-D', 'feature-stale']);

    // A collaborator pushes a branch straight to the remote and deletes
    // another; this repository never fetches, so it has no local
    // remote-tracking ref for feature-remote-only.
    const collaborator = createTempDir();
    runGit(collaborator, ['clone', remote, '.']);
    runGit(collaborator, ['config', 'user.email', 'test@example.com']);
    runGit(collaborator, ['config', 'user.name', 'Test']);
    runGit(collaborator, ['checkout', '-b', 'feature-remote-only']);
    runGit(collaborator, ['push', 'origin', 'feature-remote-only']);
    runGit(collaborator, ['push', 'origin', ':feature-stale']);

    const branches = await getBranches(repository, { remote: 'live' });

    expect(branches.all).toContain('remotes/origin/feature-remote-only');
    expect(branches.all).toContain('remotes/origin/feature-known');
    expect(branches.all).toContain('feature-known');
    expect(branches.all).not.toContain('remotes/origin/feature-stale');
  });

  it('answers from local refs without asking any remote when asked for local', async () => {
    const { repository, remote } = createRepositoryWithRemote({ remoteName: 'origin', defaultBranch: 'react' });
    const collaborator = createTempDir();
    runGit(collaborator, ['clone', remote, '.']);
    runGit(collaborator, ['checkout', '-b', 'remote-only']);
    runGit(collaborator, ['push', 'origin', 'remote-only']);

    const branches = await getBranches(repository, { remote: 'local' });

    // Only what `git branch -a` knows: a branch nobody fetched is not listed.
    expect(branches.all).toContain('remotes/origin/react');
    expect(branches.all).not.toContain('remotes/origin/remote-only');
  });

  it('does not list a detached HEAD as a branch', async () => {
    const { repository } = createRepositoryWithRemote({ remoteName: 'origin', defaultBranch: 'react' });
    runGit(repository, ['tag', 'v2.1.3']);
    runGit(repository, ['checkout', '--detach', 'v2.1.3']);

    const branches = await getBranches(repository, { remote: 'local' });

    expect(branches.all).not.toContain('v2.1.3');
    expect(branches.branches).not.toHaveProperty('v2.1.3');
  });

  it('keeps a branch that shares its name with the detached HEAD', async () => {
    const { repository } = createRepositoryWithRemote({ remoteName: 'origin', defaultBranch: 'react' });
    runGit(repository, ['branch', 'v2.1.3']);
    runGit(repository, ['tag', 'v2.1.3']);
    runGit(repository, ['checkout', '--detach', 'refs/tags/v2.1.3']);

    const branches = await getBranches(repository, { remote: 'local' });

    expect(branches.all.filter((name) => name === 'v2.1.3')).toHaveLength(1);
    expect(branches.branches['v2.1.3']).toMatchObject({ current: false });
  });

  it('reuses a remote\'s answer until its local tracking refs change', async () => {
    const { repository, remote } = createRepositoryWithRemote({ remoteName: 'origin', defaultBranch: 'react' });
    const live = { remote: 'live' };
    expect((await getBranches(repository, live)).all).not.toContain('remotes/origin/later');
    const collaborator = createTempDir();
    runGit(collaborator, ['clone', remote, '.']);
    runGit(collaborator, ['checkout', '-b', 'later']);
    runGit(collaborator, ['push', 'origin', 'later']);

    // Within the freshness window the remote is not asked again.
    expect((await getBranches(repository, live)).all).not.toContain('remotes/origin/later');
    // A fetch here changes the tracking refs, so the remote is read again.
    runGit(repository, ['fetch', 'origin']);
    expect((await getBranches(repository, live)).all).toContain('remotes/origin/later');
  });
});

describe('parseRemoteListing', () => {
  it('reads CRLF output as Git for Windows may print it', () => {
    const listing = [
      'origin\tgit@github.com:owner/repo.git (fetch)',
      'origin\tgit@github.com:owner/push.git (push)',
      'mirror\thttps://example.com/a b.git (fetch)',
      'mirror\thttps://example.com/a b.git (push)',
      'bare\t',
      '',
    ].join('\r\n');
    expect(parseRemoteListing(['bare', 'mirror', 'origin'], listing)).toEqual([
      { name: 'mirror', fetchUrl: 'https://example.com/a b.git', pushUrl: 'https://example.com/a b.git' },
      { name: 'origin', fetchUrl: 'git@github.com:owner/repo.git', pushUrl: 'git@github.com:owner/push.git' },
    ]);
  });

  it('ignores decoration after the listing kind, recognized or not (#4479)', () => {
    // Git only annotates the fetch line in practice; the parser ignores
    // whatever follows the marker so it does not depend on the annotation's
    // exact shape.
    const listing = [
      'origin\tgit@github.com:owner/repo.git (fetch) [blob:none]',
      'origin\tgit@github.com:owner/repo.git (push)',
      'mirror\thttps://example.com/repo.git (fetch) [blob:limit=1m] [tree:1]',
      'mirror\thttps://example.com/repo.git (push) [blob:none]',
      'future\thttps://example.com/f.git (fetch) [blob:none] (extra)',
      'future\thttps://example.com/f.git (push)',
      'bare\t',
      '',
    ].join('\n');
    expect(parseRemoteListing(['bare', 'future', 'mirror', 'origin'], listing)).toEqual([
      { name: 'future', fetchUrl: 'https://example.com/f.git', pushUrl: 'https://example.com/f.git' },
      { name: 'mirror', fetchUrl: 'https://example.com/repo.git', pushUrl: 'https://example.com/repo.git' },
      { name: 'origin', fetchUrl: 'git@github.com:owner/repo.git', pushUrl: 'git@github.com:owner/repo.git' },
    ]);
  });
});

describe.runIf(canRunGit())('getRepositoryRemoteUrls', () => {
  it('reports each remote as `git remote get-url [--push]` does, from one listing', async () => {
    const repository = createTempDir();
    runGit(repository, ['init', '-b', 'main']);
    runGit(repository, ['remote', 'add', 'origin', 'git@github.com:owner/repo.git']);
    runGit(repository, ['remote', 'set-url', '--push', 'origin', 'git@github.com:owner/push.git']);
    runGit(repository, ['remote', 'add', 'rewritten', 'gh:other/repo.git']);
    runGit(repository, ['config', 'url.https://github.com/.insteadOf', 'gh:']);
    runGit(repository, ['config', 'remote.bare.fetch', '+refs/heads/*:refs/remotes/bare/*']);

    const remotes = await getRepositoryRemoteUrls(repository);
    const expected = remotes.map(({ name }) => {
      const read = (args) => { try { return runGit(repository, args).trim(); } catch { return ''; } };
      const fetchUrl = read(['remote', 'get-url', name]);
      return { name, fetchUrl, pushUrl: read(['remote', 'get-url', '--push', name]) || fetchUrl };
    });

    expect(remotes).toEqual(expected);
    expect(remotes.map(({ name }) => name)).toEqual(['origin', 'rewritten']);
    expect(remotes.find((remote) => remote.name === 'rewritten')?.fetchUrl).toBe('https://github.com/other/repo.git');
    expect(remotes.find((remote) => remote.name === 'origin')?.pushUrl).toBe('git@github.com:owner/push.git');
  });

  it('reads a partial-clone remote as `git remote get-url` reports it, without the 2.54 listing annotation (#4479)', async () => {
    const repository = createTempDir();
    runGit(repository, ['init', '-b', 'main']);
    runGit(repository, ['remote', 'add', 'origin', 'git@github.com:owner/repo.git']);
    // Git 2.54+ annotates the fetch line of `git remote -v` with the filter:
    // `... (fetch) [blob:none]`. Setting just the config key is enough.
    runGit(repository, ['config', 'remote.origin.partialclonefilter', 'blob:none']);

    const [origin] = await getRepositoryRemoteUrls(repository);
    expect(origin).toEqual({
      name: 'origin',
      fetchUrl: 'git@github.com:owner/repo.git',
      pushUrl: 'git@github.com:owner/repo.git',
    });
  });

  it('leaves out a remote with no fetch URL, such as a git-annex special remote (#5995)', async () => {
    const repository = createTempDir();
    runGit(repository, ['init', '-b', 'main']);
    runGit(repository, ['remote', 'add', 'origin', 'https://github.com/owner/repo.git']);
    runGit(repository, ['config', 'remote.storage.annex-externaltype', 'example']);
    runGit(repository, ['config', 'remote.storage.annex-uuid', '00000000-0000-0000-0000-000000000000']);
    runGit(repository, ['config', 'remote.pushonly.pushurl', 'https://example.com/push.git']);

    expect(await getRepositoryRemoteUrls(repository)).toEqual([{
      name: 'origin',
      fetchUrl: 'https://github.com/owner/repo.git',
      pushUrl: 'https://github.com/owner/repo.git',
    }]);
  });

  // The wrapper fails selected commands and delegates every other read to Git.
  describe.skipIf(process.platform === 'win32')('when git remote -v fails', () => {
    it.each([
      { scenario: 'keeps configured fetch remotes', hasFetchUrl: true, configFailure: false },
      { scenario: 'treats config exit 1 as no matching URL keys', hasFetchUrl: false, configFailure: false },
      { scenario: 'preserves the fail-loud fallback on other config failures', hasFetchUrl: true, configFailure: true },
    ])('$scenario', async ({ hasFetchUrl, configFailure }) => {
      const repository = createTempDir();
      runGit(repository, ['init', '-b', 'main']);
      if (hasFetchUrl) {
        runGit(repository, ['remote', 'add', 'up.stream', 'https://github.com/owner/repo.git']);
        runGit(repository, ['config', 'remote.up.stream.pushurl', 'git@github.com:owner/push.git']);
      }
      runGit(repository, ['config', 'remote.storage.annex-uuid', '00000000-0000-0000-0000-000000000000']);
      runGit(repository, ['config', 'remote.pushonly.pushurl', 'https://example.com/push.git']);

      const wrapperDirectory = createTempDir();
      const invocations = path.join(wrapperDirectory, 'invocations');
      const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
      fs.writeFileSync(path.join(wrapperDirectory, 'git'), `#!/bin/sh
if [ "$1" = -C ]; then cd "$2" || exit 128; shift 2; fi
echo "$*" >> "${invocations}"
if [ "$1" = remote ] && [ "$2" = -v ]; then exit 2; fi
${configFailure ? 'if [ "$1" = config ]; then exit 2; fi' : ''}
exec "${realGit}" "$@"
`);
      fs.chmodSync(path.join(wrapperDirectory, 'git'), 0o755);
      vi.stubEnv('PATH', `${wrapperDirectory}${path.delimiter}${process.env.PATH || ''}`);

      let remotes;
      try {
        remotes = await getRepositoryRemoteUrls(repository);
      } finally {
        vi.unstubAllEnvs();
      }

      const fetchRemote = {
        name: 'up.stream',
        fetchUrl: 'https://github.com/owner/repo.git',
        pushUrl: 'git@github.com:owner/push.git',
      };
      expect(remotes).toEqual(configFailure ? [
        { name: 'pushonly', fetchUrl: 'pushonly', pushUrl: 'https://example.com/push.git' },
        { name: 'storage', fetchUrl: 'storage', pushUrl: 'storage' },
        fetchRemote,
      ] : hasFetchUrl ? [fetchRemote] : []);
      const commands = fs.readFileSync(invocations, 'utf8').trim().split('\n');
      expect(commands).toContain('remote -v');
      expect(commands).toContain('config --name-only --get-regexp ^remote\\..*\\.url$');
      if (!configFailure) {
        expect(commands.some((command) => command.startsWith('remote get-url') && /(?:storage|pushonly)$/.test(command))).toBe(false);
      }
    });
  });
});

describe.runIf(canRunGit())('getUnpushedBranchCounts', () => {
  it('counts only commits ahead of a locally known upstream', async () => {
    const { repository } = createRepositoryWithRemote();
    runGit(repository, ['branch', '--set-upstream-to=origin/react', 'next']);
    runGit(repository, ['branch', 'base']);
    fs.writeFileSync(path.join(repository, 'ahead.txt'), 'ahead\n');
    runGit(repository, ['add', 'ahead.txt']);
    runGit(repository, ['commit', '-m', 'ahead']);
    runGit(repository, ['checkout', '-b', 'no-upstream']);

    runGit(repository, ['branch', 'topic/nested']);
    runGit(repository, ['branch', '--set-upstream-to=base', 'topic/nested']);
    runGit(repository, ['tag', 'base']);
    runGit(repository, ['tag', 'origin/react']);
    const names = ['next', 'no-upstream', 'remotes/origin/react', 'topic/nested'];
    await expect(getUnpushedBranchCounts(repository, names)).resolves.toEqual({
      counts: { next: 1, 'topic/nested': 1 },
    });
    runGit(repository, ['update-ref', '-d', 'refs/remotes/origin/react']);
    await expect(getUnpushedBranchCounts(repository, names)).resolves.toEqual({
      counts: { 'topic/nested': 1 },
    });
  });

  it.skipIf(process.platform === 'win32')('shares upstream discovery and isolates Git failures', async () => {
    const { repository } = createRepositoryWithRemote();
    runGit(repository, ['commit', '--allow-empty', '-m', 'ahead']);
    const names = ['a', 'b', 'c', 'd', 'e', 'extra'];
    for (const name of names) {
      runGit(repository, ['branch', name]);
      runGit(repository, ['branch', '--set-upstream-to=origin/react', name]);
    }
    const bin = createTempDir();
    const log = path.join(bin, 'commands');
    const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
    fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh
if [ "$1" = -C ]; then cd "$2" || exit 128; shift 2; fi
echo "$1" >> "${log}"
if [ "$1" = for-each-ref ]; then
  if [ -f "${bin}/fail" ]; then echo 'fatal: unavailable' >&2; exit 128; fi
  "${realGit}" "$@" | awk '{printf "%s\\r\\n", $0}'
  exit $?
fi
if [ "$1" = rev-list ] && [ -f "${bin}/fail" ]; then
  case "$*" in *..b) echo 'fatal: bad revision' >&2; exit 128;; esac
fi
exec "${realGit}" "$@"
`, { mode: 0o755 });
    vi.stubEnv('PATH', `${bin}${path.delimiter}${process.env.PATH || ''}`);
    try {
      const request = ['a', ...names];
      expect(await getUnpushedBranchCounts(repository, request)).toEqual({ counts: { a: 1, b: 1, c: 1, d: 1, e: 1 } });
      const commands = fs.readFileSync(log, 'utf8').trim().split('\n');
      expect(commands.length).toBeLessThanOrEqual(7); // Repository context, upstream discovery and five counts.
      fs.writeFileSync(path.join(bin, 'fail'), '');
      expect(await getUnpushedBranchCounts(repository, request)).toEqual({ counts: { a: 1, c: 1, d: 1, e: 1 } });
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe.runIf(canRunGit())('commit comparisons', () => {
  it('shows only the selected commit and gives walkthrough the identical patch', async () => {
    const { repository } = createRepositoryWithRemote();
    fs.writeFileSync(path.join(repository, 'README.md'), 'selected version\n');
    runGit(repository, ['add', '.']);
    runGit(repository, ['commit', '-m', 'selected']);
    const hash = runGit(repository, ['rev-parse', 'HEAD']).trim();
    fs.writeFileSync(path.join(repository, 'README.md'), 'later version\n');
    runGit(repository, ['add', '.']);
    runGit(repository, ['commit', '-m', 'later']);
    fs.writeFileSync(path.join(repository, 'README.md'), 'uncommitted version\n');
    const patch = await getCommitDiff(repository, { hash, path: 'README.md' });
    expect(patch).toContain('+selected version');
    expect(patch).not.toContain('later version');
    expect(patch).not.toContain('uncommitted version');
    expect((await getCommitFiles(repository, hash)).files).toEqual([
      { path: 'README.md', insertions: 1, deletions: 1, isBinary: false, changeType: 'M' },
    ]);
    const source = parseSource({ kind: 'commit', hash });
    expect(sourceKey(source)).toBe(`commit:${hash}`);
    expect((await loadSourceSections(repository, source)).sections).toEqual([{ scope: 'commit', patch }]);
    const routes = new Map();
    registerGitRoutes({
      get: (url, handler) => routes.set(url, handler), post() {}, put() {}, delete() {},
    });
    let response;
    await routes.get('/api/git/commit-diff')(
      { query: { directory: repository, hash, path: 'README.md' } },
      { json: (body) => { response = body; }, status: (code) => { throw new Error(`Unexpected status ${code}`); } },
    );
    expect(response).toEqual({ diff: patch });
  });

  it('handles root and empty commits and rejects invalid hashes', async () => {
    const { repository } = createRepositoryWithRemote();
    const root = runGit(repository, ['rev-parse', 'HEAD']).trim();
    expect(await getCommitDiff(repository, { hash: root })).toContain('+# Test');
    expect((await getCommitFiles(repository, root)).files[0].changeType).toBe('A');
    runGit(repository, ['commit', '--allow-empty', '-m', 'empty']);
    const empty = runGit(repository, ['rev-parse', 'HEAD']).trim();
    expect(await getCommitDiff(repository, { hash: empty })).toBe('');
    expect(await getCommitFiles(repository, empty)).toEqual({ files: [] });
    expect(() => parseSource({ kind: 'commit', hash: 'HEAD' })).toThrow();
    expect(() => parseSource({ kind: 'commit', hash: [root] })).toThrow();
    await expect(getCommitDiff(repository, { hash: 'HEAD' })).rejects.toThrow();
    await expect(getCommitFiles(repository, '0'.repeat(40))).rejects.toThrow();
  });

  it('keeps rename paths and original contents together, including whitespace in names', async () => {
    const { repository } = createRepositoryWithRemote();
    const destination = ' new\nname.md';
    runGit(repository, ['mv', 'README.md', destination]);
    runGit(repository, ['commit', '-m', 'rename']);
    const hash = runGit(repository, ['rev-parse', 'HEAD']).trim();
    const { files } = await getCommitFiles(repository, hash);
    expect(files).toEqual([{ path: destination, previousPath: 'README.md', changeType: 'R', insertions: 0, deletions: 0, isBinary: false }]);
    const patch = await getCommitDiff(repository, { hash, path: destination, previousPath: files[0].previousPath });
    expect(patch).toContain('rename from README.md');
    expect(patch).toContain('similarity index 100%');
  });

  it('compares a merge commit against its first parent', async () => {
    const { repository } = createRepositoryWithRemote();
    runGit(repository, ['checkout', '-b', 'side']);
    fs.writeFileSync(path.join(repository, 'side.txt'), 'side\n');
    runGit(repository, ['add', '.']);
    runGit(repository, ['commit', '-m', 'side']);
    runGit(repository, ['checkout', 'next']);
    fs.writeFileSync(path.join(repository, 'main.txt'), 'main\n');
    runGit(repository, ['add', '.']);
    runGit(repository, ['commit', '-m', 'main']);
    runGit(repository, ['merge', '--no-ff', 'side', '-m', 'merge']);
    const hash = runGit(repository, ['rev-parse', 'HEAD']).trim();
    expect((await getCommitFiles(repository, hash)).files.map((file) => file.path)).toEqual(['side.txt']);
    const patch = await getCommitDiff(repository, { hash });
    expect(patch).toContain('+side');
    expect(patch).not.toContain('main.txt');
  });

  it('limits current-branch history to 50 commits without including another branch', async () => {
    const { repository } = createRepositoryWithRemote();
    runGit(repository, ['checkout', '-b', 'other']);
    runGit(repository, ['commit', '--allow-empty', '-m', 'other branch only']);
    runGit(repository, ['checkout', 'next']);
    for (let index = 0; index < 51; index += 1) runGit(repository, ['commit', '--allow-empty', '-m', `current ${index}`]);
    const history = await getLog(repository, { maxCount: 50, to: 'refs/heads/next' });
    expect(history.all).toHaveLength(50);
    expect(history.all[0].message).toBe('current 50');
    expect(history.all.some((commit) => commit.message === 'other branch only')).toBe(false);
  });
});

describe.runIf(canRunGit())('Git revision arguments', () => {
  it.each([undefined, 'glob'])('preserves revision syntax with inherited MSYS=%j', async (msys) => {
    const { repository } = createRepositoryWithRemote();
    runGit(repository, ['branch', '--set-upstream-to=origin/react', 'next']);
    fs.writeFileSync(path.join(repository, 'feature.txt'), 'feature\n');
    runGit(repository, ['add', 'feature.txt']);
    runGit(repository, ['commit', '-m', 'feature']);

    const previousMsys = process.env.MSYS;
    if (msys === undefined) delete process.env.MSYS;
    else process.env.MSYS = msys;
    try {
      expect(await getRangeDiff(repository, { base: 'origin/react', head: 'next@{0}' })).toContain('+feature');
      expect(await getUnpushedBranchCounts(repository, ['next'])).toEqual({ counts: { next: 1 } });
      expect(process.env.MSYS).toBe(msys);
    } finally {
      if (previousMsys === undefined) delete process.env.MSYS;
      else process.env.MSYS = previousMsys;
    }
  });
});

// The file list without the per-file revision, which carries timestamps.
const listed = (files) => files.map(({ path: filePath, status }) => ({ path: filePath, status }));

describe.runIf(canRunGit())('getRangeDiff', () => {
  it('loads a committed deletion that no longer exists in HEAD or the working tree', async () => {
    const { repository } = createRepositoryWithRemote();
    runGit(repository, ['rm', 'README.md']);
    runGit(repository, ['commit', '-m', 'delete file']);
    const diff = await getRangeDiff(repository, { base: 'origin/react', head: 'next', path: 'README.md', includeWorkingTree: true });
    expect(diff).toContain('deleted file mode');
    expect(diff).toContain('-# Test');
  });

  it('reads a rename whose source name holds pathspec characters as that one file', async () => {
    const { repository } = createRepositoryWithRemote();
    fs.writeFileSync(path.join(repository, 'a[1].txt'), 'bracket source\nline two\nline three\n');
    fs.writeFileSync(path.join(repository, 'a1.txt'), 'unrelated\n');
    runGit(repository, ['add', '.']);
    runGit(repository, ['commit', '-m', 'sources']);
    runGit(repository, ['branch', 'rename-base']);
    runGit(repository, ['mv', 'a[1].txt', 'moved.txt']);
    // `a[1].txt` read as a pattern matches this file too.
    fs.writeFileSync(path.join(repository, 'a1.txt'), 'unrelated edit\n');
    runGit(repository, ['add', '.']);
    runGit(repository, ['commit', '-m', 'rename']);
    const base = { base: 'refs/heads/rename-base', head: 'next', previousPath: 'a[1].txt' };

    for (const includeWorkingTree of [false, true]) {
      const diff = await getRangeDiff(repository, { ...base, path: 'moved.txt', includeWorkingTree });
      expect(diff).toContain('rename from a[1].txt');
      expect(diff).toContain('rename to moved.txt');
      expect(diff).not.toContain('a1.txt');
    }

    // Moved again without staging: the destination is untracked, so the
    // comparison runs on a temporary index, next to an untracked look-alike.
    fs.renameSync(path.join(repository, 'moved.txt'), path.join(repository, 'b[2].txt'));
    fs.writeFileSync(path.join(repository, 'b2.txt'), 'look-alike\n');
    const diff = await getRangeDiff(repository, { ...base, path: 'b[2].txt', includeWorkingTree: true });
    expect(diff).toContain('rename from a[1].txt');
    expect(diff).toContain('rename to b[2].txt');
    expect(diff).not.toContain('a1.txt');
    expect(diff).not.toContain('b2.txt');
  });

  it('carries the working-tree option through the actual HTTP route handlers', async () => {
    const { repository } = createRepositoryWithRemote();
    fs.writeFileSync(path.join(repository, 'local.txt'), 'current local work\n');
    const routes = new Map();
    registerGitRoutes({
      get: (url, handler) => routes.set(url, handler),
      post() {},
      put() {},
      delete() {},
    });
    const query = { directory: repository, base: 'origin/react', head: 'next', includeWorkingTree: 'true' };
    for (const endpoint of ['range-diff', 'range-files']) {
      let status = 200;
      let body;
      const response = {
        status(value) { status = value; return this; },
        json(value) { body = value; },
      };
      await routes.get(`/api/git/${endpoint}`)({ query }, response);
      expect(status).toBe(200);
      if (endpoint === 'range-diff') expect(body.diff).toContain('+current local work');
      else expect(listed(body.files)).toEqual([{ path: 'local.txt', status: 'A' }]);
    }
  });

  it('does not treat a branch checked out from its own remote copy as its base', async () => {
    const { repository } = createRepositoryWithRemote();
    runGit(repository, ['checkout', '-b', 'react', '--track', 'origin/react']);
    expect(await getBranchBase(repository, 'react')).toEqual({ base: null });
    runGit(repository, ['checkout', '--no-track', '-b', 'loose', 'origin/react']);
    expect(await getBranchBase(repository, 'loose')).toEqual({ base: 'origin/react' });
  });

  it('keeps a recorded parent through a rebase, where the reflog loses it', async () => {
    const { repository } = createRepositoryWithRemote();
    runGit(repository, ['checkout', '-b', 'layer-one', 'origin/react']);
    runGit(repository, ['checkout', '-b', 'layer-two', 'layer-one']);
    runGit(repository, ['config', 'branch.layer-two.gh-merge-base', 'layer-one']);
    fs.writeFileSync(path.join(repository, 'two.txt'), 'two\n');
    runGit(repository, ['add', '.']);
    runGit(repository, ['commit', '-m', 'two']);
    // The lower layer moves on, and the upper one is restacked onto it.
    runGit(repository, ['checkout', 'layer-one']);
    fs.writeFileSync(path.join(repository, 'one.txt'), 'one\n');
    runGit(repository, ['add', '.']);
    runGit(repository, ['commit', '-m', 'one']);
    runGit(repository, ['checkout', 'layer-two']);
    runGit(repository, ['rebase', 'layer-one']);
    expect(await getBranchBase(repository, 'layer-two')).toEqual({ base: 'layer-one' });
    // A parent that is only a remote branch here still answers.
    runGit(repository, ['branch', '-D', 'layer-one']);
    runGit(repository, ['config', 'branch.layer-two.gh-merge-base', 'react']);
    expect(await getBranchBase(repository, 'layer-two')).toEqual({ base: 'react' });
    // A parent that no longer exists gives way to the reflog, which here has nothing.
    runGit(repository, ['config', 'branch.layer-two.gh-merge-base', 'gone']);
    expect(await getBranchBase(repository, 'layer-two')).toEqual({ base: null });
  });

  it('moves a stale recorded parent up to the stack layer the branch was restacked onto', async () => {
    const { repository } = createRepositoryWithRemote();
    const commit = (name) => {
      fs.writeFileSync(path.join(repository, `${name}.txt`), `${name}\n`);
      runGit(repository, ['add', '.']);
      runGit(repository, ['commit', '-m', name]);
    };
    runGit(repository, ['checkout', '-b', 'status-type', 'origin/react']);
    commit('status');
    // Stacked the usual way, from the checked-out layer: the reflog says "Created from HEAD".
    runGit(repository, ['checkout', '-b', 'identity-refresh']);
    commit('identity');
    // Made on the bottom layer, then moved onto the middle one by hand.
    runGit(repository, ['checkout', '-b', 'company-refs', 'status-type']);
    runGit(repository, ['config', 'branch.company-refs.gh-merge-base', 'status-type']);
    commit('company');
    runGit(repository, ['rebase', 'identity-refresh']);
    expect(await getBranchBase(repository, 'company-refs')).toEqual({ base: 'identity-refresh' });

    // With no commits of its own yet, it sits on the middle layer's tip.
    runGit(repository, ['reset', '--hard', 'identity-refresh']);
    expect(await getBranchBase(repository, 'company-refs')).toEqual({ base: 'identity-refresh' });

    // A layer made on top of it (recorded, or only in its reflog) is above it, never its base.
    commit('company');
    runGit(repository, ['branch', 'backup', 'company-refs']);
    runGit(repository, ['branch', 'next-layer', 'company-refs']);
    runGit(repository, ['config', 'branch.next-layer.gh-merge-base', 'company-refs']);
    // Made from HEAD, its origin is unknown: no evidence of a layer either.
    runGit(repository, ['switch', '-c', 'head-backup']);
    runGit(repository, ['switch', 'company-refs']);
    // A snapshot of a line (`HEAD~1`) is not a branch it was made on.
    commit('company-more');
    runGit(repository, ['branch', 'snapshot', 'HEAD~1']);
    expect(await getBranchBase(repository, 'company-refs')).toEqual({ base: 'identity-refresh' });

    // Without a record the reflog's creation source is the lower bound, through the rebase.
    runGit(repository, ['config', '--unset', 'branch.company-refs.gh-merge-base']);
    expect(await getBranchBase(repository, 'company-refs')).toEqual({ base: 'identity-refresh' });

    // Two layers at the same commit leave nothing to tell them apart: the record stands.
    runGit(repository, ['config', 'branch.company-refs.gh-merge-base', 'status-type']);
    runGit(repository, ['branch', 'twin', 'status-type']);
    runGit(repository, ['branch', '-f', 'twin', 'identity-refresh']);
    expect(await getBranchBase(repository, 'company-refs')).toEqual({ base: 'status-type' });
  });

  it('still finds a layer made from HEAD after the whole stack moved onto a newer base', async () => {
    const { repository } = createRepositoryWithRemote();
    const commit = (name) => {
      fs.writeFileSync(path.join(repository, `${name}.txt`), `${name}\n`);
      runGit(repository, ['add', '.']);
      runGit(repository, ['commit', '-m', name]);
    };
    runGit(repository, ['checkout', '-b', 'lower', 'next']);
    commit('lower');
    runGit(repository, ['checkout', '-b', 'middle']);
    commit('middle');
    runGit(repository, ['checkout', '-b', 'upper', 'lower']);
    runGit(repository, ['config', 'branch.upper.gh-merge-base', 'lower']);
    commit('upper');
    runGit(repository, ['rebase', 'middle']);
    expect(await getBranchBase(repository, 'upper')).toEqual({ base: 'middle' });

    runGit(repository, ['checkout', 'next']);
    commit('main-moves');
    for (const [branch, onto] of [['lower', 'next'], ['middle', 'lower'], ['upper', 'middle']]) {
      runGit(repository, ['checkout', branch]);
      runGit(repository, ['rebase', onto]);
    }
    expect(await getBranchBase(repository, 'upper')).toEqual({ base: 'middle' });
  });

  it('follows a terminal restack onto a branch the recorded parent never was', async () => {
    const { repository } = createRepositoryWithRemote();
    const commit = (name) => {
      fs.writeFileSync(path.join(repository, `${name}.txt`), `${name}\n`);
      runGit(repository, ['add', '.']);
      runGit(repository, ['commit', '-m', name]);
    };
    commit('base');
    runGit(repository, ['checkout', '-b', 'feat']);
    commit('feat');
    // Made on a feature branch, then moved onto the main line by hand.
    runGit(repository, ['checkout', '-b', 'task', 'feat']);
    runGit(repository, ['config', 'branch.task.gh-merge-base', 'feat']);
    commit('task');
    runGit(repository, ['checkout', 'next']);
    commit('next-moves');
    runGit(repository, ['checkout', 'task']);
    runGit(repository, ['rebase', '--onto', 'next', 'feat']);
    expect(await getBranchBase(repository, 'task')).toEqual({ base: 'next' });
    // The branch it landed on moving on afterwards does not change that.
    runGit(repository, ['checkout', 'next']);
    commit('next-moves-again');
    expect(await getBranchBase(repository, 'task')).toEqual({ base: 'next' });
    // A branch made later at the commit it landed on never was its target.
    runGit(repository, ['branch', 'backup', 'next~1']);
    expect(await getBranchBase(repository, 'task')).toEqual({ base: 'next' });
    // Neither is a parent that no longer exists.
    runGit(repository, ['branch', '-D', 'feat']);
    expect(await getBranchBase(repository, 'task')).toEqual({ base: 'next' });
    runGit(repository, ['branch', '-D', 'backup']);

    // Made on the main line, then moved onto a layer that branched off before the main line moved.
    runGit(repository, ['checkout', '-b', 'layer', 'next~2']);
    commit('layer');
    runGit(repository, ['checkout', '-b', 'upper', 'next']);
    runGit(repository, ['config', 'branch.upper.gh-merge-base', 'next']);
    commit('upper');
    runGit(repository, ['rebase', '--onto', 'layer', 'next']);
    expect(await getBranchBase(repository, 'upper')).toEqual({ base: 'layer' });

    // Rebased onto the newer tip of its own parent, the parent stands, with or without a record.
    runGit(repository, ['checkout', 'next']);
    commit('next-moves-third');
    runGit(repository, ['checkout', 'task']);
    runGit(repository, ['rebase', 'next']);
    expect(await getBranchBase(repository, 'task')).toEqual({ base: 'next' });
    runGit(repository, ['checkout', '-b', 'unrecorded', 'next']);
    commit('unrecorded');
    runGit(repository, ['checkout', 'next']);
    commit('next-moves-fourth');
    runGit(repository, ['checkout', 'unrecorded']);
    runGit(repository, ['rebase', 'next']);
    expect(await getBranchBase(repository, 'unrecorded')).toEqual({ base: 'next' });
  });

  it('keeps the parent of a branch that merged a sibling in from the side', async () => {
    const { repository } = createRepositoryWithRemote();
    const commit = (name) => {
      fs.writeFileSync(path.join(repository, `${name}.txt`), `${name}\n`);
      runGit(repository, ['add', '.']);
      runGit(repository, ['commit', '-m', name]);
    };
    runGit(repository, ['checkout', '-b', 'sibling', 'origin/react']);
    commit('sibling');
    runGit(repository, ['checkout', '-b', 'feature', 'origin/react']);
    runGit(repository, ['config', 'branch.feature.gh-merge-base', 'react']);
    commit('feature');
    runGit(repository, ['merge', '--no-edit', 'sibling']);
    expect(await getBranchBase(repository, 'feature')).toEqual({ base: 'react' });
  });

  it('records the parent of a rebase finished after a conflict, and none for an aborted one', async () => {
    const { repository } = createRepositoryWithRemote();
    const write = (content) => {
      fs.writeFileSync(path.join(repository, 'shared.txt'), `${content}\n`);
      runGit(repository, ['add', '.']);
      runGit(repository, ['commit', '-m', content]);
    };
    runGit(repository, ['checkout', '-b', 'new-parent', 'origin/react']);
    write('parent');
    runGit(repository, ['checkout', '-b', 'upper', 'origin/react']);
    runGit(repository, ['config', 'branch.upper.gh-merge-base', 'react']);
    write('upper');

    expect(await rebase(repository, { onto: 'new-parent' })).toMatchObject({ conflict: true });
    await abortRebase(repository);
    expect(readBranchConfig(repository, 'upper', 'gh-merge-base')).toBe('react');

    expect(await rebase(repository, { onto: 'new-parent' })).toMatchObject({ conflict: true });
    expect(readBranchConfig(repository, 'upper', 'gh-merge-base')).toBe('react');
    fs.writeFileSync(path.join(repository, 'shared.txt'), 'resolved\n');
    runGit(repository, ['add', 'shared.txt']);
    expect(await continueRebase(repository)).toMatchObject({ success: true });
    expect(readBranchConfig(repository, 'upper', 'gh-merge-base')).toBe('new-parent');
  });

  it('records the branch a rebase lands on as the parent, and nothing for a commit', async () => {
    const { repository } = createRepositoryWithRemote();
    runGit(repository, ['checkout', '-b', 'lower', 'origin/react']);
    fs.writeFileSync(path.join(repository, 'lower.txt'), 'lower\n');
    runGit(repository, ['add', '.']);
    runGit(repository, ['commit', '-m', 'lower']);
    runGit(repository, ['checkout', '-b', 'upper', 'origin/react']);
    runGit(repository, ['config', 'branch.upper.gh-merge-base', 'react']);

    expect(await rebase(repository, { onto: 'lower' })).toMatchObject({ success: true });
    expect(readBranchConfig(repository, 'upper', 'gh-merge-base')).toBe('lower');

    expect(await rebase(repository, { onto: 'origin/react' })).toMatchObject({ success: true });
    expect(readBranchConfig(repository, 'upper', 'gh-merge-base')).toBe('react');

    const commit = runGit(repository, ['rev-parse', 'lower']).trim();
    expect(await rebase(repository, { onto: commit })).toMatchObject({ success: true });
    expect(readBranchConfig(repository, 'upper', 'gh-merge-base')).toBe('react');
  });

  it('finds the layer a branch was restacked onto, and compares against the selected parent', async () => {
    const { repository } = createRepositoryWithRemote();
    runGit(repository, ['checkout', '-b', 'child', 'origin/react']);
    fs.writeFileSync(path.join(repository, 'child.txt'), 'child\n');
    runGit(repository, ['add', '.']);
    runGit(repository, ['commit', '-m', 'child']);
    expect(await getBranchBase(repository, 'child')).toEqual({ base: 'origin/react' });
    runGit(repository, ['checkout', '-b', 'parent', 'origin/react']);
    fs.writeFileSync(path.join(repository, 'parent.txt'), 'parent\n');
    runGit(repository, ['add', '.']);
    runGit(repository, ['commit', '-m', 'parent']);
    runGit(repository, ['checkout', 'child']);
    runGit(repository, ['rebase', 'parent']);
    expect(await getBranchBase(repository, 'child')).toEqual({ base: 'parent' });
    // Rebased with no branch left between it and its creation source: no answer.
    runGit(repository, ['branch', '-D', 'parent']);
    expect(await getBranchBase(repository, 'child')).toEqual({ base: null });
    runGit(repository, ['branch', 'parent', 'HEAD~1']);
    fs.writeFileSync(path.join(repository, 'child.txt'), 'current child\n');
    const options = { base: 'refs/heads/parent', head: 'child', includeWorkingTree: true };
    expect(listed(await getRangeFiles(repository, options))).toEqual([{ path: 'child.txt', status: 'A' }]);
    const diff = await getRangeDiff(repository, options);
    expect(diff).toContain('+current child');
    expect(diff).not.toContain('parent.txt');
  });

  it('combines committed, staged, unstaged and untracked work without changing the real index', async () => {
    const { repository } = createRepositoryWithRemote();
    fs.writeFileSync(path.join(repository, 'README.md'), '# Committed\n');
    runGit(repository, ['add', 'README.md']);
    runGit(repository, ['commit', '-m', 'branch change']);
    fs.writeFileSync(path.join(repository, 'README.md'), '# Staged\n');
    fs.writeFileSync(path.join(repository, 'staged.txt'), 'staged only\n');
    runGit(repository, ['add', '.']);
    fs.writeFileSync(path.join(repository, 'README.md'), '# Current\n');
    fs.writeFileSync(path.join(repository, 'untracked.txt'), 'new local file\n');
    fs.writeFileSync(path.join(repository, ' leading space.txt'), 'space path\n');
    const indexBefore = fs.readFileSync(path.join(repository, '.git/index'));
    const options = { base: 'origin/react', head: 'next', includeWorkingTree: true };

    const diff = await getRangeDiff(repository, options);
    expect(diff).toContain('-# Test');
    expect(diff).toContain('+# Current');
    expect(diff).not.toContain('+# Staged');
    expect(diff).not.toContain('+# Committed');
    expect(diff).toContain('+new local file');
    expect(diff).toContain('+staged only');
    expect(listed(await getRangeFiles(repository, options))).toEqual(expect.arrayContaining([
      { path: 'README.md', status: 'M' },
      { path: 'staged.txt', status: 'A' },
      { path: 'untracked.txt', status: 'A' },
      { path: ' leading space.txt', status: 'A' },
    ]));
    const { sections } = await loadSourceSections(repository, { kind: 'branch', baseRef: options.base, headRef: options.head });
    expect(sections).toEqual([{ scope: 'branch', patch: diff }]);
    expect(fs.readFileSync(path.join(repository, '.git/index'))).toEqual(indexBefore);

    const committed = await getRangeDiff(repository, { base: options.base, head: options.head });
    expect(committed).toContain('+# Committed');
    expect(committed).not.toContain('+new local file');
    fs.writeFileSync(path.join(repository, 'README.md'), '# Latest\n');
    expect(await getRangeDiff(repository, { ...options, path: 'README.md' })).toContain('+# Latest');
  });

  it('reports the final file after a staged deletion is recreated, and omits undone branch changes', async () => {
    const { repository } = createRepositoryWithRemote();
    runGit(repository, ['rm', 'README.md']);
    fs.writeFileSync(path.join(repository, 'README.md'), '# Recreated\n');
    const options = { base: 'origin/react', head: 'next', includeWorkingTree: true };
    expect(listed(await getRangeFiles(repository, options))).toEqual([{ path: 'README.md', status: 'M' }]);
    const diff = await getRangeDiff(repository, options);
    expect(diff).toContain('-# Test');
    expect(diff).toContain('+# Recreated');
    expect(diff.match(/diff --git/g)).toHaveLength(1);
    fs.writeFileSync(path.join(repository, 'README.md'), '# Test\n');
    expect(listed(await getRangeFiles(repository, options))).toEqual([]);
    expect(await getRangeDiff(repository, options)).toBe('');
  });

  it('gives each working-tree file a revision that moves only when its patch can change', async () => {
    const { repository } = createRepositoryWithRemote();
    runGit(repository, ['branch', 'react']);
    fs.writeFileSync(path.join(repository, 'a.txt'), 'one\n');
    fs.writeFileSync(path.join(repository, 'b.txt'), 'two\n');
    const options = { base: 'react', head: 'next', includeWorkingTree: true };
    const revisions = async () => Object.fromEntries((await getRangeFiles(repository, options)).map((file) => [file.path, file.revision]));

    const first = await revisions();
    expect(await revisions()).toEqual(first);

    // Same size, same line counts: only the write itself tells the patch apart.
    fs.writeFileSync(path.join(repository, 'a.txt'), 'uno\n');
    const edited = await revisions();
    expect(edited['a.txt']).not.toBe(first['a.txt']);
    expect(edited['b.txt']).toBe(first['b.txt']);

    // A commit that keeps the content keeps the patch against the merge base.
    runGit(repository, ['add', 'a.txt']);
    runGit(repository, ['commit', '-m', 'a']);
    expect(await revisions()).toEqual(edited);

    // The base moving to that commit changes the merge base, so every patch.
    runGit(repository, ['branch', '-f', 'react', 'HEAD']);
    const moved = await revisions();
    expect(moved['a.txt']).toBeUndefined();
    expect(moved['b.txt']).not.toBe(edited['b.txt']);
  });

  it('keeps local and remote bases distinct and rejects a different checked-out branch', async () => {
    const { repository } = createRepositoryWithRemote();
    runGit(repository, ['branch', 'react']);
    fs.writeFileSync(path.join(repository, 'parent.txt'), 'parent work\n');
    runGit(repository, ['add', '.']);
    runGit(repository, ['commit', '-m', 'parent work']);
    runGit(repository, ['branch', '-f', 'react', 'HEAD']);
    fs.writeFileSync(path.join(repository, 'child.txt'), 'child work\n');
    const options = { head: 'next', includeWorkingTree: true };
    const local = await getRangeDiff(repository, { ...options, base: 'react' });
    const remote = await getRangeDiff(repository, { ...options, base: 'origin/react' });
    expect(local).not.toContain('parent.txt');
    expect(remote).toContain('parent.txt');
    expect(local).toContain('child.txt');
    expect(listed(await getRangeFiles(repository, { ...options, base: 'react' }))).toEqual([{ path: 'child.txt', status: 'A' }]);
    runGit(repository, ['checkout', 'react']);
    await expect(getRangeDiff(repository, { ...options, base: 'origin/react' })).rejects.toThrow(/checked-out branch/);
  });

  it('includes untracked symlinks as links without reading their targets', async () => {
    const { repository } = createRepositoryWithRemote();
    const outside = path.join(createTempDir(), 'outside.txt');
    fs.writeFileSync(outside, 'must not be in a diff\n');
    fs.symlinkSync(outside, path.join(repository, 'link.txt'));
    const diff = await getRangeDiff(repository, { base: 'origin/react', head: 'next', includeWorkingTree: true });
    expect(diff).toContain('new file mode 120000');
    expect(diff).toContain(outside);
    expect(diff).not.toContain('must not be in a diff');
  });

  it('uses an explicitly selected base on a remote other than origin', async () => {
    const { repository } = createRepositoryWithRemote({ remoteName: 'upstream', defaultBranch: 'react' });
    // The selected remote ref must work without a local branch of that name.
    fs.writeFileSync(path.join(repository, 'feature.txt'), 'work\n');
    runGit(repository, ['add', 'feature.txt']);
    runGit(repository, ['commit', '-m', 'feature']);

    const diff = await getRangeDiff(repository, { base: 'upstream/react', head: 'next' });

    expect(diff).toContain('feature.txt');
    await expect(getRangeDiff(repository, { base: 'react', head: 'next' })).rejects.toThrow(/is not available locally/);
  });

  it('names an unfetched remote-only ref instead of failing with git\'s ambiguous argument (#2735)', async () => {
    const { repository } = createRepositoryWithRemote({ defaultBranch: 'react' });

    await expect(
      getRangeDiff(repository, { base: 'remotes/origin/never-fetched', head: 'next' })
    ).rejects.toThrow(/is not available locally/);
  });

  it('fetches an unfetched remote base branch before comparing, as for a stacked pull request', async () => {
    const { repository } = createRepositoryWithRemote({ defaultBranch: 'react' });
    // The parent branch of the stack is on the remote, but this clone never fetched it.
    runGit(repository, ['checkout', '-b', 'parent']);
    fs.writeFileSync(path.join(repository, 'parent.txt'), 'parent\n');
    runGit(repository, ['add', 'parent.txt']);
    runGit(repository, ['commit', '-m', 'parent']);
    runGit(repository, ['push', 'origin', 'parent']);
    runGit(repository, ['update-ref', '-d', 'refs/remotes/origin/parent']);
    runGit(repository, ['checkout', '-b', 'child']);
    runGit(repository, ['branch', '-D', 'parent']);
    fs.writeFileSync(path.join(repository, 'child.txt'), 'child\n');
    runGit(repository, ['add', 'child.txt']);
    runGit(repository, ['commit', '-m', 'child']);

    const files = await getRangeFiles(repository, { base: 'origin/parent', head: 'child' });

    expect(files.map((file) => file.path)).toEqual(['child.txt']);
    expect(await getRangeDiff(repository, { base: 'origin/parent', head: 'child' })).not.toContain('parent.txt');
  });
});

describe('parseBranchCreationSource', () => {
  it('does not reuse the creation base after a rebase', () => {
    expect(parseBranchCreationSource('rebase (finish): refs/heads/feature onto abc123\nbranch: Created from main')).toBeNull();
  });
  it('returns the source ref from the oldest creation entry', () => {
    // Reflog lists newest entries first; creation is the last line.
    const reflog = [
      'commit: abc123',
      'branch: Created from origin/main',
    ].join('\n');
    expect(parseBranchCreationSource(reflog)).toBe('origin/main');
  });

  it('returns null when the branch was created from a detached HEAD pointer', () => {
    const reflog = 'branch: Created from HEAD@{0}';
    expect(parseBranchCreationSource(reflog)).toBeNull();
  });

  it('returns null when the branch was created from the current HEAD without a named source', () => {
    // `git switch -c <branch>` / `git checkout -b <branch>` from the current
    // branch record `branch: Created from HEAD` in the reflog (git 2.x). The
    // source branch name is not recorded, so no base can be derived from it.
    const reflog = 'branch: Created from HEAD';
    expect(parseBranchCreationSource(reflog)).toBeNull();
  });

  it('returns null when the branch was created from a raw commit', () => {
    const reflog = 'branch: Created from 9a3b2c1d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b';
    expect(parseBranchCreationSource(reflog)).toBeNull();
  });

  it('returns null when there is no creation entry', () => {
    const reflog = ['commit: abc123', 'reset: moving to HEAD'].join('\n');
    expect(parseBranchCreationSource(reflog)).toBeNull();
  });

  it('returns null for empty input', () => {
    expect(parseBranchCreationSource('')).toBeNull();
    expect(parseBranchCreationSource(undefined)).toBeNull();
  });
});

describe.runIf(canRunGit())('getRangeFiles', () => {
  it('returns added and modified paths with their status letters', async () => {
    const { repository } = createRepositoryWithRemote();
    fs.writeFileSync(path.join(repository, 'added.txt'), 'new\n');
    fs.writeFileSync(path.join(repository, 'README.md'), '# Test\nchanged\n');
    runGit(repository, ['add', 'added.txt', 'README.md']);
    runGit(repository, ['commit', '-m', 'changes']);

    const files = await getRangeFiles(repository, { base: 'origin/react', head: 'next' });

    expect(files).toEqual(expect.arrayContaining([
      { path: 'added.txt', status: 'A' },
      { path: 'README.md', status: 'M' },
    ]));
  });

  it('reports the destination path for renamed files, including spaces', async () => {
    const { repository } = createRepositoryWithRemote();
    // The original file must exist in the base: rename detection pairs a
    // deletion against an addition relative to base, not within the branch.
    fs.writeFileSync(path.join(repository, 'old name with spaces.md'), '# Test\n');
    runGit(repository, ['add', 'old name with spaces.md']);
    runGit(repository, ['commit', '-m', 'add file to rename']);
    runGit(repository, ['push', 'origin', 'HEAD:react']);
    // Spaces in filenames exercise the -z token split: a newline split would
    // mangle these paths long before status letters matter.
    fs.renameSync(path.join(repository, 'old name with spaces.md'), path.join(repository, 'new name with spaces.md'));
    runGit(repository, ['add', '-A']);
    runGit(repository, ['commit', '-m', 'rename']);

    const files = await getRangeFiles(repository, { base: 'origin/react', head: 'next' });

    const renameEntry = files.find((file) => file.status === 'R');
    expect(renameEntry).toBeDefined();
    expect(renameEntry.path).toBe('new name with spaces.md');
    expect(files.some((file) => file.path === 'old name with spaces.md')).toBe(false);
  });

  it('reports the destination path for copied files', async () => {
    const { repository } = createRepositoryWithRemote();
    // The source must exist in the base. Copy detection needs the repository's
    // own `diff.renames=copies` setting on top of the service's -C flag; the
    // parser must survive whatever C entries git emits.
    runGit(repository, ['config', 'diff.renames', 'copies']);
    fs.writeFileSync(path.join(repository, 'copied source.md'), '# Copy me\n');
    runGit(repository, ['add', 'copied source.md']);
    runGit(repository, ['commit', '-m', 'add source']);
    runGit(repository, ['push', 'origin', 'HEAD:react']);
    fs.copyFileSync(path.join(repository, 'copied source.md'), path.join(repository, 'copied destination.md'));
    runGit(repository, ['add', '-A']);
    runGit(repository, ['commit', '-m', 'copy']);

    const files = await getRangeFiles(repository, { base: 'origin/react', head: 'next' });

    const copyEntry = files.find((file) => file.status === 'C');
    expect(copyEntry).toBeDefined();
    expect(copyEntry.path).toBe('copied destination.md');
  });

  it('refreshes a stale remote base ref, throttles repeats, and honors force', async () => {
    const { repository, remote } = createRepositoryWithRemote();
    const peer = createTempDir();
    runGit(peer, ['clone', '--branch', 'react', remote, '.']);
    runGit(peer, ['config', 'user.email', 'peer@example.com']);
    runGit(peer, ['config', 'user.name', 'Peer']);
    fs.writeFileSync(path.join(peer, 'upstream-pr.txt'), 'merged on remote\n');
    runGit(peer, ['add', 'upstream-pr.txt']);
    runGit(peer, ['commit', '-m', 'upstream PR']);
    runGit(peer, ['push', 'origin', 'react']);

    // Simulate a branch that already includes the newer remote base while local origin/react stayed stale.
    const staleOriginReact = runGit(repository, ['rev-parse', 'origin/react']).trim();
    runGit(repository, ['fetch', remote, 'react:refs/heads/tmp-fresh-base']);
    runGit(repository, ['update-ref', 'refs/remotes/origin/react', staleOriginReact]);
    runGit(repository, ['checkout', '-B', 'next', 'tmp-fresh-base']);
    runGit(repository, ['branch', '-D', 'tmp-fresh-base']);
    fs.writeFileSync(path.join(repository, 'my-feature.txt'), 'mine\n');
    runGit(repository, ['add', 'my-feature.txt']);
    runGit(repository, ['commit', '-m', 'my feature']);

    // Add a tag on the remote to confirm single-ref refresh does not pull unrelated tags.
    runGit(peer, ['tag', 'unrelated-tag']);
    runGit(peer, ['push', 'origin', 'unrelated-tag']);

    const staleFiles = await getRangeFiles(repository, { base: 'origin/react', head: 'next' });
    expect(staleFiles.map((file) => file.path)).toEqual(expect.arrayContaining(['upstream-pr.txt', 'my-feature.txt']));

    expect(await refreshRemoteRef(repository, 'refs/heads/react')).toEqual({ updated: false, oid: '' });
    expect(await refreshRemoteRef(repository, 'origin/bad*ref')).toEqual({ updated: false, oid: '' });
    const firstRefresh = await refreshRemoteRef(repository, 'origin/react');
    expect(firstRefresh.updated).toBe(true);
    expect(firstRefresh.oid).toMatch(/^[0-9a-f]{40}$/);
    expect(runGit(repository, ['tag', '--list']).trim()).toBe('');

    const freshFiles = await getRangeFiles(repository, { base: 'origin/react', head: 'next' });
    expect(freshFiles.map((file) => file.path)).toEqual(['my-feature.txt']);

    // Another upstream commit lands right away: throttled without force, fetched with force.
    fs.writeFileSync(path.join(peer, 'second-pr.txt'), 'second\n');
    runGit(peer, ['add', 'second-pr.txt']);
    runGit(peer, ['commit', '-m', 'second PR']);
    runGit(peer, ['push', 'origin', 'react']);

    expect(await refreshRemoteRef(repository, 'origin/react')).toEqual({ updated: false, oid: firstRefresh.oid });
    const forcedRefresh = await refreshRemoteRef(repository, 'origin/react', { force: true });
    expect(forcedRefresh.updated).toBe(true);
    expect(forcedRefresh.oid).not.toBe(firstRefresh.oid);
  });
});

// ---------------------------------------------------------------------------
// getTrackingBranch
// ---------------------------------------------------------------------------

describe('getTrackingBranch', () => {
  const createCommittedRepo = () => {
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Initial commit']);
    return repo;
  };

  it('reports the same upstream name as status, including a gone upstream', async () => {
    if (!canRunGit()) return;

    const repo = createCommittedRepo();
    await expect(getTrackingBranch(repo)).resolves.toBeNull();

    runGit(repo, ['remote', 'add', 'origin', 'https://example.invalid/repo.git']);
    runGit(repo, ['config', 'branch.main.remote', 'origin']);
    runGit(repo, ['config', 'branch.main.merge', 'refs/heads/main']);
    await expect(getTrackingBranch(repo)).resolves.toBe('origin/main');
    expect((await getStatus(repo)).tracking).toBe('origin/main');

    runGit(repo, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    await expect(getTrackingBranch(repo)).resolves.toBe('origin/main');
  });

  it('is null for a detached HEAD and outside a repository', async () => {
    if (!canRunGit()) return;

    const repo = createCommittedRepo();
    runGit(repo, ['checkout', '--detach']);
    await expect(getTrackingBranch(repo)).resolves.toBeNull();
    await expect(getTrackingBranch(createTempDir())).resolves.toBeNull();
  });
});

describe('getCheckedOutBranch', () => {
  it('names the checked-out branch, and returns empty when there is none to name', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    await expect(getCheckedOutBranch(repo)).resolves.toBe('main');
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Initial commit']);
    await expect(getCheckedOutBranch(repo)).resolves.toBe('main');

    runGit(repo, ['checkout', '-b', 'fix/other-session']);
    await expect(getCheckedOutBranch(repo)).resolves.toBe('fix/other-session');

    runGit(repo, ['checkout', '--detach']);
    await expect(getCheckedOutBranch(repo)).resolves.toBe('');
    await expect(getCheckedOutBranch(createTempDir())).resolves.toBe('');
  });

  it('throws for a real git failure', async () => {
    if (!canRunGit()) return;
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    fs.writeFileSync(path.join(repo, '.git', 'config'), '[broken config\n');
    await expect(getCheckedOutBranch(repo)).rejects.toThrow(/bad config/i);
  });
});

describe('carry path validation and stashing', () => {
  it.each([
    { name: 'only untracked', tracked: false, untracked: true, staged: false, count: 1 },
    { name: 'tracked and untracked', tracked: true, untracked: true, staged: false, count: 2 },
    { name: 'only tracked', tracked: true, untracked: false, staged: false, count: 1 },
    { name: 'a staged new file', tracked: false, untracked: false, staged: true, count: 1 },
  ])('counts stash files with $name', async ({ tracked, untracked, staged, count }) => {
    if (!canRunGit()) return;
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'tracked.txt'), 'original\n');
    runGit(repo, ['add', '.']);
    runGit(repo, ['commit', '-m', 'Initial commit']);
    if (tracked) fs.writeFileSync(path.join(repo, 'tracked.txt'), 'modified\n');
    if (untracked) fs.writeFileSync(path.join(repo, 'untracked.txt'), 'new\n');
    if (staged) {
      fs.writeFileSync(path.join(repo, 'staged.txt'), 'staged\n');
      runGit(repo, ['add', 'staged.txt']);
    }

    await stashPush(repo, { message: 'count test' });
    const [stash] = await listStashes(repo);
    await expect(countStashFiles(repo, [stash.ref, stash.ref, stash.hash])).resolves.toEqual({
      [stash.ref]: count,
      [stash.hash]: count,
    });
    await stashApply(repo, { ref: stash.ref });
    if (tracked) expect(fs.readFileSync(path.join(repo, 'tracked.txt'), 'utf8')).toBe('modified\n');
    if (untracked) expect(fs.readFileSync(path.join(repo, 'untracked.txt'), 'utf8')).toBe('new\n');
    if (staged) expect(runGit(repo, ['diff', '--cached', '--name-only']).trim()).toBe('staged.txt');
  });

  it('checks literal paths from the session directory and stashes absolute paths from the root', async () => {
    if (!canRunGit()) return;
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    const nested = path.join(repo, 'nested');
    fs.mkdirSync(nested);
    for (const name of ['unstaged.ts', 'staged.ts', 'deleted.ts', 'clean.ts']) {
      fs.writeFileSync(path.join(nested, name), 'original\n');
    }
    runGit(repo, ['add', '.']);
    runGit(repo, ['commit', '-m', 'Add carry fixtures']);
    fs.writeFileSync(path.join(nested, 'unstaged.ts'), 'modified\n');
    fs.writeFileSync(path.join(nested, 'staged.ts'), 'staged\n');
    runGit(repo, ['add', 'nested/staged.ts']);
    fs.unlinkSync(path.join(nested, 'deleted.ts'));
    fs.mkdirSync(path.join(nested, 'new'));
    fs.writeFileSync(path.join(nested, 'new', 'untracked.ts'), 'new\n');
    fs.writeFileSync(path.join(nested, '[literal].ts'), 'literal\n');
    fs.writeFileSync(path.join(repo, 'unrelated.ts'), 'keep here\n');

    const changed = ['unstaged.ts', 'staged.ts', 'deleted.ts', 'new/untracked.ts', '[literal].ts'];
    const invalid = ['clean.ts', 'missing.ts', '*.ts', path.join(createTempDir(), 'outside.ts')];
    await expect(getPathsWithoutChanges(nested, [...changed, ...invalid])).resolves.toEqual(invalid);
    await expect(getPathsWithoutChanges(nested, [path.join(nested, 'unstaged.ts')])).resolves.toEqual([]);

    await stashPush(nested, { message: 'carry test', paths: changed.map((name) => path.resolve(nested, name)) });
    expect(fs.readFileSync(path.join(nested, 'unstaged.ts'), 'utf8')).toBe('original\n');
    expect(fs.existsSync(path.join(nested, 'new', 'untracked.ts'))).toBe(false);
    expect(fs.readFileSync(path.join(repo, 'unrelated.ts'), 'utf8')).toBe('keep here\n');
    const [stash] = await listStashes(repo);
    await stashApply(repo, { ref: stash.hash });
    expect(fs.readFileSync(path.join(nested, 'unstaged.ts'), 'utf8')).toBe('modified\n');
    expect(fs.readFileSync(path.join(nested, 'new', 'untracked.ts'), 'utf8')).toBe('new\n');
    expect(runGit(repo, ['diff', '--cached', '--name-only']).trim()).toBe('nested/staged.ts');
  });

  // Every worktree of a repository shares one stash list, so a stash pushed
  // elsewhere moves the one the caller listed. Apply may restore any entry,
  // while Drop and Pop by hash stay unavailable until one entry is listed.
  it('applies a listed stash by hash while several are listed and leaves the list alone', async () => {
    if (!canRunGit()) return;
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Initial commit']);
    const other = createTempDir();
    fs.rmSync(other, { recursive: true, force: true });
    runGit(repo, ['worktree', 'add', '-b', 'other-task', other, 'HEAD']);
    const stashFile = async (directory, name) => {
      fs.writeFileSync(path.join(directory, name), `${name}\n`);
      await stashPush(directory, { message: name });
      return (await listStashes(directory))[0];
    };
    const messages = async () => (await listStashes(repo)).map((entry) => entry.message);

    const mine = await stashFile(repo, 'mine.txt');
    await stashFile(other, 'other.txt');

    await stashApply(repo, { ref: mine.hash });
    expect(fs.readFileSync(path.join(repo, 'mine.txt'), 'utf8')).toBe('mine.txt\n');
    await expect(messages()).resolves.toEqual(['On other-task: other.txt', 'On main: mine.txt']);
  });

  it('refuses dropping or popping by hash when several stashes are listed and preserves every stash', async () => {
    if (!canRunGit()) return;
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Initial commit']);
    const other = createTempDir();
    fs.rmSync(other, { recursive: true, force: true });
    runGit(repo, ['worktree', 'add', '-b', 'other-task', other, 'HEAD']);
    const stashFile = async (directory, name) => {
      fs.writeFileSync(path.join(directory, name), `${name}\n`);
      await stashPush(directory, { message: name });
      return (await listStashes(directory))[0];
    };
    const messages = async () => (await listStashes(repo)).map((entry) => entry.message);

    const mine = await stashFile(repo, 'mine.txt');
    await stashFile(other, 'other.txt');

    await expect(stashDrop(repo, { ref: mine.hash })).rejects.toThrow('needs it to be the only stash listed');
    await expect(stashPop(repo, { ref: mine.hash })).rejects.toThrow('nothing was applied and the stash is still listed');
    expect(fs.existsSync(path.join(repo, 'mine.txt'))).toBe(false);
    await expect(messages()).resolves.toEqual(['On other-task: other.txt', 'On main: mine.txt']);
  });

  it('keeps a stash identity intact when its message holds the field separator', async () => {
    if (!canRunGit()) return;
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Initial commit']);
    fs.writeFileSync(path.join(repo, 'odd.txt'), 'odd\n');
    runGit(repo, ['stash', 'push', '-u', '-m', 'odd\x1fmessage\x1fhere']);
    const hash = runGit(repo, ['rev-parse', 'stash@{0}']).trim();

    const [entry] = await listStashes(repo);
    expect(entry).toMatchObject({ ref: 'stash@{0}', hash, message: 'On main: odd\x1fmessage\x1fhere' });
    await stashDrop(repo, { ref: entry.hash });
    await expect(listStashes(repo)).resolves.toEqual([]);
  });

  it('rejects a blank or malformed stash target instead of acting on the newest stash', async () => {
    if (!canRunGit()) return;
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Initial commit']);
    fs.writeFileSync(path.join(repo, 'kept.txt'), 'kept\n');
    await stashPush(repo, { message: 'kept' });

    for (const ref of ['', '   ', 'abc', 'HEAD', 42, null]) {
      await expect(stashDrop(repo, { ref })).rejects.toThrow('Invalid stash reference');
      await expect(stashPop(repo, { ref })).rejects.toThrow('Invalid stash reference');
      await expect(stashApply(repo, { ref })).rejects.toThrow('Invalid stash reference');
    }
    await expect(listStashes(repo)).resolves.toHaveLength(1);
    expect(fs.existsSync(path.join(repo, 'kept.txt'))).toBe(false);

    for (const options of [{}, { ref: 'stash@{0}' }]) {
      await expect(stashDrop(repo, options)).rejects.toThrow('Invalid stash reference');
      await expect(stashPop(repo, options)).rejects.toThrow('Invalid stash reference');
    }
    await expect(listStashes(repo)).resolves.toHaveLength(1);
    expect(fs.existsSync(path.join(repo, 'kept.txt'))).toBe(false);
  });

  it('refuses a stash commit listed twice instead of guessing the row', async () => {
    if (!canRunGit()) return;
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Initial commit']);
    fs.writeFileSync(path.join(repo, 'twice.txt'), 'twice\n');
    await stashPush(repo, { message: 'twice' });
    const [twice] = await listStashes(repo);
    fs.writeFileSync(path.join(repo, 'between.txt'), 'between\n');
    await stashPush(repo, { message: 'between' });
    runGit(repo, ['stash', 'store', '-m', 'again', twice.hash]);

    await expect(stashDrop(repo, { ref: twice.hash })).rejects.toThrow('listed more than once');
    await expect(stashPop(repo, { ref: twice.hash })).rejects.toThrow('listed more than once');
    expect(fs.existsSync(path.join(repo, 'twice.txt'))).toBe(false);
    await expect(listStashes(repo)).resolves.toHaveLength(3);
  });

  it('reports paths git cannot resolve', async () => {
    if (!canRunGit()) return;
    await expect(getPathsWithoutChanges(createTempDir(), ['a.ts', 'b.ts'])).resolves.toEqual(['a.ts', 'b.ts']);
  });
});

describe('getStatus concurrency', () => {
  it('answers overlapping reads of one repository and reflects changes made while a read ran', async () => {
    if (!canRunGit()) return;

    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'Initial commit']);

    const first = getStatus(repo);
    fs.writeFileSync(path.join(repo, 'late.txt'), 'added after the first read was admitted\n');
    const second = getStatus(repo, { mode: 'light' });
    const third = getStatus(repo);

    const [firstStatus, secondStatus, thirdStatus] = await Promise.all([first, second, third]);
    expect(firstStatus.current).toBe('main');
    expect(secondStatus.files.map((file) => file.path)).toContain('late.txt');
    expect(thirdStatus.files.map((file) => file.path)).toContain('late.txt');
    // The follow-up run served both later callers at the widest requested mode.
    expect(secondStatus.diffStats).toBeDefined();
    expect(thirdStatus.diffStats).toBeDefined();
  });
});

describe('getStatus untracked directories', () => {
  const callDiffRoute = async (endpoint, query) => {
    const routes = new Map();
    registerGitRoutes({ get: (url, handler) => routes.set(url, handler), post() {}, put() {}, delete() {} });
    let status = 200;
    let body;
    await routes.get(`/api/git/${endpoint}`)({ query }, {
      status(value) { status = value; return this; },
      json(value) { body = value; },
    });
    return { status, body };
  };

  const createCommittedRepo = () => {
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
    runGit(repo, ['add', 'README.md']);
    runGit(repo, ['commit', '-m', 'Initial commit']);
    return repo;
  };

  const writeFiles = (root, count) => {
    fs.mkdirSync(root, { recursive: true });
    for (let index = 0; index < count; index += 1) {
      fs.writeFileSync(path.join(root, `file-${String(index).padStart(5, '0')}.txt`), `${index}\n`);
    }
  };

  it('lists the files of an ordinary new directory one by one', async () => {
    if (!canRunGit()) return;

    const repo = createCommittedRepo();
    writeFiles(path.join(repo, 'feature', 'deep'), 3);
    fs.writeFileSync(path.join(repo, 'loose.txt'), 'loose\n');

    const paths = (await getStatus(repo)).files.map((file) => file.path);
    expect(paths).toEqual([
      'feature/deep/file-00000.txt',
      'feature/deep/file-00001.txt',
      'feature/deep/file-00002.txt',
      'loose.txt',
    ]);
  });

  it('keeps a directory with more than a thousand new files as one entry the diff routes explain', async () => {
    if (!canRunGit()) return;

    const repo = createCommittedRepo();
    writeFiles(path.join(repo, 'node_modules', 'pkg'), 1001);
    writeFiles(path.join(repo, 'small'), 2);

    const status = await getStatus(repo);
    expect(status.files.map((file) => file.path)).toEqual([
      'node_modules/',
      'small/file-00000.txt',
      'small/file-00001.txt',
    ]);
    expect(status.files[0]).toMatchObject({ index: '?', working_dir: '?' });

    for (const endpoint of ['diff', 'file-diff']) {
      const { status: httpStatus, body } = await callDiffRoute(endpoint, { directory: repo, path: 'node_modules/' });
      expect(httpStatus).toBe(422);
      expect(body).toEqual({ code: 'untracked_directory', error: 'Path is a directory of untracked files: node_modules/' });
    }

    await stageFiles(repo, ['node_modules/']);
    const staged = (await getStatus(repo)).files.filter((file) => file.path.startsWith('node_modules/'));
    expect(staged).toHaveLength(1001);
    expect(staged.every((file) => file.index === 'A')).toBe(true);
  });

  it('commits a staged directory of more than a thousand new files picked by its earlier one entry', async () => {
    if (!canRunGit()) return;

    const repo = createCommittedRepo();
    writeFiles(path.join(repo, 'bulk'), 1001);
    fs.writeFileSync(path.join(repo, 'loose.txt'), 'loose\n');
    await stageFiles(repo, ['bulk/', 'loose.txt']);

    await commit(repo, 'Add bulk files', { files: ['bulk/'], stageFiles: [] });
    expect((await getStatus(repo)).files.map((file) => [file.path, file.index])).toEqual([['loose.txt', 'A']]);
  });

  it('stages the file of a subfolder when the repository root has a new directory of the same name', async () => {
    if (!canRunGit()) return;

    const repo = fs.realpathSync(createCommittedRepo());
    writeFiles(path.join(repo, 'bulk'), 2);
    fs.mkdirSync(path.join(repo, 'project'));
    fs.writeFileSync(path.join(repo, 'project', 'bulk'), 'file\n');

    await stageFiles(path.join(repo, 'project'), ['bulk']);
    expect((await getStatus(repo)).files.filter((file) => file.index === 'A').map((file) => file.path)).toEqual(['project/bulk']);
  });

  it('refuses to stage a directory of new files that holds another repository', async () => {
    if (!canRunGit()) return;

    const repo = createCommittedRepo();
    writeFiles(path.join(repo, 'bulk'), 1001);
    runGit(path.join(repo, 'bulk'), ['init', '-b', 'main', 'child']);

    await expect(stageFiles(repo, ['bulk/'])).rejects.toMatchObject({ code: 'nested_repository' });
    expect((await getStatus(repo)).files.map((file) => file.path)).toEqual(['bulk/']);
  });

});

describe('git environment through simple-git', () => {
  const withProcessEnv = async (overrides, run) => {
    const previous = Object.fromEntries(Object.keys(overrides).map((key) => [key, process.env[key]]));
    for (const [key, value] of Object.entries(overrides)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    try {
      return await run();
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  };

  /** A repository whose pre-commit hook writes the named variables to a log. */
  const createRepositoryLoggingHookEnv = (names) => {
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    const hookLog = path.join(createTempDir(), 'pre-commit-env.log');
    const hookPath = path.join(repo, '.git', 'hooks', 'pre-commit');
    const fields = names.map((name) => `\${${name}-<unset>}`).join('|');
    fs.writeFileSync(hookPath, `#!/bin/sh\nprintf '%s' "${fields}" > ${JSON.stringify(hookLog)}\n`);
    fs.chmodSync(hookPath, 0o755);
    fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
    return { repo, readHookLog: () => fs.readFileSync(hookLog, 'utf8') };
  };

  it('runs git with the environment OpenChamber builds, not the raw process env', async () => {
    if (!canRunGit() || process.platform === 'win32') return;
    await withProcessEnv({
      GIT_TERMINAL_PROMPT: undefined,
      APPDIR: '/tmp/.mount_OpenChAbC123',
      LD_LIBRARY_PATH: '/tmp/.mount_OpenChAbC123/usr/lib:/opt/x:',
    }, async () => {
      const { repo, readHookLog } = createRepositoryLoggingHookEnv(['GIT_TERMINAL_PROMPT', 'LD_LIBRARY_PATH']);
      await commit(repo, 'init', { addAll: true });
      expect(readHookLog()).toBe('0|/opt/x');
    });
  });

  it('gives hooks the directory variables from Settings, except the ones simple-git refuses', async () => {
    if (!canRunGit() || process.platform === 'win32') return;
    const forDirectory = vi.fn(async () => ({
      PROJECT_TOOL: 'from-project',
      PATH: '/opt/project-tools/bin',
      EDITOR: 'project-editor',
      GIT_TERMINAL_PROMPT: '1',
      GIT_DIR: '/elsewhere/.git',
      GIT_PROJECT_FLAG: 'from-project',
    }));
    configureGitEnvironment({ forDirectory });
    try {
      await withProcessEnv({ EDITOR: undefined, GIT_TERMINAL_PROMPT: undefined }, async () => {
        const { repo, readHookLog } = createRepositoryLoggingHookEnv(['PROJECT_TOOL', 'EDITOR', 'GIT_TERMINAL_PROMPT', 'GIT_PROJECT_FLAG', 'PATH']);
        await commit(repo, 'init', { addAll: true });
        const [projectTool, editor, prompt, projectFlag, hookPath] = readHookLog().split('|');
        // The commit landed in this repository, not in GIT_DIR's.
        expect((await getLog(repo, { maxCount: 1 })).all).toHaveLength(1);
        expect([projectTool, editor, prompt, projectFlag]).toEqual(['from-project', '<unset>', '0', 'from-project']);
        expect(hookPath.split(':')).toContain('/opt/project-tools/bin');
        expect(forDirectory).toHaveBeenCalledWith(repo);
      });
    } finally {
      configureGitEnvironment(null);
    }
  });

  it('asks for the project environment as a user action on commit, and as a read on status', async () => {
    if (!canRunGit() || process.platform === 'win32') return;
    const seen = [];
    configureGitEnvironment({ forDirectory: async () => { seen.push(isUserAction()); return null; } });
    try {
      const { repo } = createRepositoryLoggingHookEnv([]);
      const routes = { get: new Map(), post: new Map() };
      registerGitRoutes({
        get: (url, handler) => routes.get.set(url, handler),
        post: (url, handler) => routes.post.set(url, handler),
        put() {}, delete() {},
      });
      const response = { status() { return this; }, json() {} };
      await routes.get.get('/api/git/status')({ query: { directory: repo } }, response);
      expect(seen.length).toBeGreaterThan(0);
      expect(seen.every((flag) => flag === false)).toBe(true);
      seen.length = 0;
      await routes.post.get('/api/git/commit')({ query: { directory: repo }, body: { message: 'init', addAll: true } }, response);
      expect(seen.length).toBeGreaterThan(0);
      expect(seen.every((flag) => flag === true)).toBe(true);
    } finally {
      configureGitEnvironment(null);
    }
  });

  it('keeps working, and passes them to git, when the process env sets editor, pager, ssh or askpass programs, a config path or other GIT_ variables', async () => {
    if (!canRunGit() || process.platform === 'win32') return;
    const programs = {
      EDITOR: 'vim',
      VISUAL: 'vim',
      GIT_EDITOR: 'vim',
      PAGER: 'less',
      GIT_PAGER: 'less',
      GIT_SSH_COMMAND: 'ssh -i /tmp/openchamber-test-key -o IdentitiesOnly=yes',
      GIT_ASKPASS: '/usr/bin/true',
      SSH_ASKPASS: '/usr/bin/true',
      GIT_SSH: '/usr/bin/ssh',
      GIT_PROXY_COMMAND: '/usr/bin/true',
      GIT_SEQUENCE_EDITOR: 'vim',
      GIT_EXTERNAL_DIFF: '/usr/bin/true',
      GIT_TEMPLATE_DIR: createTempDir(),
      GIT_EXEC_PATH: execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(),
      PREFIX: '/usr',
      GIT_CONFIG_GLOBAL: os.devNull,
      GIT_CONFIG_SYSTEM: os.devNull,
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'openchamber.test',
      GIT_CONFIG_VALUE_0: 'from-server',
      GIT_CONFIG_PARAMETERS: "'openchamber.parameter'='from-server'",
      GIT_INHERITED_FLAG: 'from-server',
    };
    // Git itself hands hooks GIT_EDITOR=: when a commit message needs no editor.
    const observed = Object.keys(programs).filter((name) => name !== 'GIT_EDITOR');
    const { repo, readHookLog } = createRepositoryLoggingHookEnv(observed);
    await withProcessEnv(programs, async () => {
      await commit(repo, 'init', { addAll: true });
      const values = readHookLog().split('|');
      const logged = Object.fromEntries(observed.map((name, index) => [name, values[index]]));
      // Git appends the -c options of the command it runs the hook from.
      expect(logged.GIT_CONFIG_PARAMETERS.startsWith(programs.GIT_CONFIG_PARAMETERS)).toBe(true);
      delete logged.GIT_CONFIG_PARAMETERS;
      expect(logged).toEqual(Object.fromEntries(Object.keys(logged).map((name) => [name, programs[name]])));
      const status = await getStatus(repo);
      expect(status.current).toBe('main');
    });
  });
});

describe('git environment inside an AppImage', () => {
  // Worktree population never runs hooks (an untrusted checkout must not run
  // code), so a branch switch is where a post-checkout hook runs.
  it('runs a post-checkout hook without the AppImage launcher library path', async () => {
    if (!canRunGit() || process.platform === 'win32') return;
    const previous = {
      APPDIR: process.env.APPDIR,
      LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH,
    };
    process.env.APPDIR = '/tmp/.mount_OpenChAbC123';
    process.env.LD_LIBRARY_PATH = '/tmp/.mount_OpenChAbC123/usr/lib:/opt/x:';

    try {
      const repo = createTempDir();
      runGit(repo, ['init', '-b', 'main']);
      runGit(repo, ['config', 'user.email', 'test@example.com']);
      runGit(repo, ['config', 'user.name', 'Test User']);
      fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
      runGit(repo, ['add', 'README.md']);
      runGit(repo, ['commit', '-m', 'Initial commit']);
      runGit(repo, ['branch', 'other']);
      const hookLog = path.join(createTempDir(), 'post-checkout-env.log');
      const hookPath = path.join(repo, '.git', 'hooks', 'post-checkout');
      fs.writeFileSync(hookPath, `#!/bin/sh\nprintf '%s' "\${LD_LIBRARY_PATH-<unset>}" > ${JSON.stringify(hookLog)}\n`);
      fs.chmodSync(hookPath, 0o755);

      await checkoutBranch(repo, 'other');

      expect(fs.readFileSync(hookLog, 'utf8')).toBe('/opt/x');
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Worktree task titles
// ---------------------------------------------------------------------------

describe('worktree task titles', () => {
  if (!canRunGit()) {
    it.skip('git binary not available', () => {});
    return;
  }

  const createLinkedWorktree = () => {
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    runGit(repo, ['commit', '--allow-empty', '-m', 'init']);
    const linked = path.join(createTempDir(), 'linked');
    runGit(repo, ['worktree', 'add', '-b', 'feature/task', linked]);
    return { repo, linked };
  };

  it('lists the first line of the branch description as the title', async () => {
    const { repo, linked } = createLinkedWorktree();
    runGit(repo, ['config', 'branch.feature/task.description', 'Login timeout fix\nsecond line']);

    const entries = await getWorktrees(repo);
    const entry = entries.find((worktree) => fs.realpathSync(worktree.path) === fs.realpathSync(linked));
    expect(entry?.title).toBe('Login timeout fix');
    expect(entries.find((worktree) => worktree !== entry)?.title).toBeUndefined();
  });

  it('lets the agent name the task until the user does, and never after', async () => {
    const { repo, linked } = createLinkedWorktree();

    expect(await setWorktreeTaskTitle(linked, { title: 'First name', by: 'agent' })).toMatchObject({ applied: true, title: 'First name' });
    expect(await setWorktreeTaskTitle(linked, { title: 'Better name', by: 'agent' })).toMatchObject({ applied: true, title: 'Better name' });

    expect(await setWorktreeTaskTitle(linked, { title: 'Mine', by: 'user' })).toMatchObject({ applied: true, title: 'Mine', by: 'user' });
    expect(await setWorktreeTaskTitle(linked, { title: 'Agent again', by: 'agent' })).toMatchObject({ applied: false, title: 'Mine' });

    // A description written with git itself is the user's too.
    runGit(repo, ['config', 'branch.feature/task.description', 'From git']);
    expect(await setWorktreeTaskTitle(linked, { title: 'Agent', by: 'agent' })).toMatchObject({ applied: false, title: 'From git' });

    // The user clearing it gives the naming back to the agent.
    expect(await setWorktreeTaskTitle(linked, { title: '', by: 'user' })).toMatchObject({ applied: true, title: '' });
    expect(await setWorktreeTaskTitle(linked, { title: 'Agent', by: 'agent' })).toMatchObject({ applied: true, title: 'Agent' });
  });

  it('seeds a new worktree with its pull request or issue title, which the agent may replace and the user keeps', async () => {
    const { repo, linked } = createLinkedWorktree();
    // Written through the project's own checkout, before anyone opens the worktree.
    await seedBranchTaskTitle(repo, 'feature/task', 'Fix session timeout when reconnecting after sleep');
    const entry = (await getWorktrees(repo)).find((worktree) => fs.realpathSync(worktree.path) === fs.realpathSync(linked));
    expect(entry?.title).toBe('Fix session timeout when reconnecting after sleep');

    expect(await setWorktreeTaskTitle(linked, { title: 'Sleep reconnect timeout', by: 'agent' })).toMatchObject({ applied: true });

    await setWorktreeTaskTitle(linked, { title: 'Mine', by: 'user' });
    await seedBranchTaskTitle(repo, 'feature/task', 'Another issue title');
    expect(await setWorktreeTaskTitle(linked, { title: 'Agent', by: 'agent' })).toMatchObject({ applied: false, title: 'Mine' });
  });

  it('offers a generated, unpushed branch for renaming, and stops once it is renamed or pushed', async () => {
    const { repo, linked } = createLinkedWorktree();
    expect(await readRenameableGeneratedBranch(linked)).toBeNull();

    await markGeneratedBranchName(repo, 'feature/task');
    expect(await readRenameableGeneratedBranch(linked)).toBe('feature/task');
    expect(await readRenameableGeneratedBranch(linked, 'feature/task')).toBe('feature/task');

    // The record travels with the branch but names the old name.
    runGit(linked, ['branch', '-m', 'feature/task', 'fix/login-timeout']);
    expect(await readRenameableGeneratedBranch(linked)).toBeNull();

    // A branch with an upstream is followed by a remote: not offered.
    runGit(linked, ['branch', '-m', 'fix/login-timeout', 'feature/task']);
    expect(await readRenameableGeneratedBranch(linked)).toBe('feature/task');
    runGit(repo, ['config', 'branch.feature/task.remote', 'origin']);
    expect(await readRenameableGeneratedBranch(linked)).toBeNull();
  });

  it('renames only a generated, unpushed branch, to a name git accepts', async () => {
    const { repo, linked } = createLinkedWorktree();
    expect(await renameGeneratedWorktreeBranch(linked, 'fix/login-timeout')).toBeNull();
    expect(runGit(linked, ['branch', '--show-current']).trim()).toBe('feature/task');

    await markGeneratedBranchName(repo, 'feature/task');
    await expect(renameGeneratedWorktreeBranch(linked, 'bad..name')).rejects.toMatchObject({ status: 400 });
    await expect(renameGeneratedWorktreeBranch(linked, 'feature/task')).rejects.toMatchObject({ status: 400 });
    await expect(renameGeneratedWorktreeBranch(linked, 'main')).rejects.toMatchObject({ status: 409 });

    expect(await renameGeneratedWorktreeBranch(linked, 'fix/login-timeout')).toEqual({ from: 'feature/task', to: 'fix/login-timeout' });
    expect(runGit(linked, ['branch', '--show-current']).trim()).toBe('fix/login-timeout');
    // Renamed, it is the agent's own name now and is not renamed again.
    expect(await renameGeneratedWorktreeBranch(linked, 'fix/other')).toBeNull();
  });

  it('records a generated name even while another git process holds the config lock', async () => {
    const { repo, linked } = createLinkedWorktree();
    const lock = path.join(repo, '.git', 'config.lock');
    fs.writeFileSync(lock, '');
    // Git holds the lock for a moment, as a worktree being made in the background does.
    setTimeout(() => fs.rmSync(lock), 120);
    await markGeneratedBranchName(repo, 'feature/task', 'feature/');
    expect(await readRenameableGeneratedBranch(linked)).toBe('feature/task');
  });

  const renameItemBranch = async (placeholder, prefix, requested) => {
    const { repo, linked } = createLinkedWorktree();
    runGit(linked, ['branch', '-m', 'feature/task', placeholder]);
    await markGeneratedBranchName(repo, placeholder, prefix);
    return (await renameGeneratedWorktreeBranch(linked, requested))?.to;
  };

  it('puts the item key of an issue branch in front of the last segment of the agent\'s name', async () => {
    expect(await renameItemBranch('issue-180-merry-salamander', 'issue-180-', 'fix/documentation-catalog'))
      .toBe('fix/180-documentation-catalog');
    expect(await renameItemBranch('issue-ENG-12-merry-salamander', 'issue-ENG-12-', 'fix/docs-catalog'))
      .toBe('fix/eng-12-docs-catalog');
    expect(await renameItemBranch('discussion-12-merry-salamander', 'discussion-12-', 'docs-catalog'))
      .toBe('discussion-12-docs-catalog');
  });

  it('takes a name that already carries the item key as it is', async () => {
    expect(await renameItemBranch('issue-180-merry-salamander', 'issue-180-', 'issue-180-docs-catalog')).toBe('issue-180-docs-catalog');
    expect(await renameItemBranch('issue-180-merry-salamander', 'issue-180-', 'fix/180-docs-catalog')).toBe('fix/180-docs-catalog');
    expect(await renameItemBranch('issue-ENG-12-merry-salamander', 'issue-ENG-12-', 'fix/ENG-12-docs')).toBe('fix/ENG-12-docs');
    // 1800 is not 180.
    expect(await renameItemBranch('issue-180-merry-salamander', 'issue-180-', 'fix/1800-docs')).toBe('fix/180-1800-docs');
  });

  it('refuses a detached worktree, which has no branch to hold a title', async () => {
    const { repo } = createLinkedWorktree();
    const detached = path.join(createTempDir(), 'detached');
    runGit(repo, ['worktree', 'add', '--detach', detached]);
    await expect(setWorktreeTaskTitle(detached, { title: 'Name', by: 'user' })).rejects.toMatchObject({ status: 409 });
    await expect(setWorktreePinned(detached, true)).rejects.toMatchObject({ status: 409 });
  });

  it('pins a worktree in its branch config, listed with the time it was pinned', async () => {
    const { repo, linked } = createLinkedWorktree();
    const entryOf = async () => (await getWorktrees(repo)).find((worktree) => fs.realpathSync(worktree.path) === fs.realpathSync(linked));

    expect((await entryOf())?.pinnedAt).toBeUndefined();
    expect(await setWorktreePinned(linked, true, null, 1234)).toEqual({ pinned: true, branch: 'feature/task' });
    expect((await entryOf())?.pinnedAt).toBe(1234);
    // Pinning again keeps the first pin's time.
    await setWorktreePinned(linked, true, null, 5678);
    expect((await entryOf())?.pinnedAt).toBe(1234);

    expect(await setWorktreePinned(linked, false)).toEqual({ pinned: false, branch: 'feature/task' });
    expect((await entryOf())?.pinnedAt).toBeUndefined();
  });

  it('tells a pinned worktree\'s folders from the project checkout, whose branch config does not count', async () => {
    const { repo, linked } = createLinkedWorktree();
    expect(await isWorktreeDirectoryPinned(linked)).toBe(false);
    await setWorktreePinned(linked, true, 'release', 1234);
    expect(await isWorktreeDirectoryPinned(linked)).toBe(true);
    fs.mkdirSync(path.join(linked, 'sub'), { recursive: true });
    expect(await isWorktreeDirectoryPinned(path.join(linked, 'sub'))).toBe(true);
    const rootBranch = String(runGit(repo, ['symbolic-ref', '--short', 'HEAD'])).trim();
    runGit(repo, ['config', `branch.${rootBranch}.openchamberPinned`, '99']);
    expect(await isWorktreeDirectoryPinned(repo)).toBe(false);
    expect(await isWorktreeDirectoryPinned(path.join(repo, 'missing'))).toBe(false);
  });

  it('files a pinned worktree into a pin list and back, keeping the first pin time', async () => {
    const { repo, linked } = createLinkedWorktree();
    const entryOf = async () => (await getWorktrees(repo)).find((worktree) => fs.realpathSync(worktree.path) === fs.realpathSync(linked));

    await setWorktreePinned(linked, true, 'release', 1234);
    expect(await entryOf()).toMatchObject({ pinnedAt: 1234, pinList: 'release' });
    await setWorktreePinned(linked, true, null, 5678);
    const entry = await entryOf();
    expect(entry?.pinnedAt).toBe(1234);
    expect(entry?.pinList).toBeUndefined();
    await expect(setWorktreePinned(linked, true, 'bad list')).rejects.toMatchObject({ status: 400 });
  });

  it('keeps a worktree\'s pin and title while a rebase or bisect has detached it, and unpins it there', async () => {
    const { repo, linked } = createLinkedWorktree();
    const entryOf = async () => (await getWorktrees(repo)).find((worktree) => fs.realpathSync(worktree.path) === fs.realpathSync(linked));
    for (const name of ['one', 'two', 'three']) runGit(linked, ['commit', '--allow-empty', '-m', name]);
    runGit(repo, ['config', 'branch.feature/task.description', 'Login timeout fix']);
    await setWorktreePinned(linked, true, 'release', 1234);

    // An exec step that fails stops the rebase with HEAD detached, as a conflict does.
    expect(() => runGit(linked, ['rebase', '--exec', 'false', 'HEAD~1'])).toThrow();
    expect(await entryOf()).toMatchObject({ branch: '', pinnedAt: 1234, pinList: 'release', title: 'Login timeout fix' });
    await setWorktreePinned(linked, false);
    expect((await entryOf())?.pinnedAt).toBeUndefined();
    await setWorktreePinned(linked, true, 'release', 1234);
    runGit(linked, ['rebase', '--abort']);

    runGit(linked, ['bisect', 'start', 'HEAD', 'HEAD~3']);
    expect(await entryOf()).toMatchObject({ branch: '', pinnedAt: 1234, pinList: 'release', title: 'Login timeout fix' });
    runGit(linked, ['bisect', 'reset']);
  });

  it('fails the listing when the pins cannot be read, instead of listing every worktree unpinned', async () => {
    if (process.platform === 'win32') return;
    const { repo, linked } = createLinkedWorktree();
    await setWorktreePinned(linked, true, 'release', 1234);
    const previousGitBinary = process.env.OPENCHAMBER_GIT_BINARY;
    const wrapper = path.join(createTempDir(), 'git-config-fails');
    fs.writeFileSync(wrapper, [
      '#!/bin/sh',
      'case "$*" in *openchamberpinned*) echo "fatal: unable to read config" >&2; exit 128;; esac',
      'exec git "$@"',
      '',
    ].join('\n'), { mode: 0o755 });
    try {
      process.env.OPENCHAMBER_GIT_BINARY = wrapper;
      await expect(getWorktrees(repo)).rejects.toThrow('unable to read config');
    } finally {
      if (previousGitBinary === undefined) delete process.env.OPENCHAMBER_GIT_BINARY;
      else process.env.OPENCHAMBER_GIT_BINARY = previousGitBinary;
    }
    // No pin set at all is an empty answer, not a failure.
    runGit(repo, ['config', '--unset', 'branch.feature/task.openchamberPinned']);
    expect((await getWorktrees(repo)).every((worktree) => worktree.pinnedAt === undefined)).toBe(true);
  });
});

describe.runIf(canRunGit())('getRangeFileVersions', () => {
  it('reads a binary file at the merge base and at the head, untouched', async () => {
    const repository = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-range-versions-'));
    const run = (...args) => execFileSync('git', args, { cwd: repository });
    run('init', '-q', '-b', 'main');
    run('config', 'user.email', 't@t');
    run('config', 'user.name', 't');
    const before = Buffer.from([0x50, 0x4b, 0x00, 0xff, 0x01]);
    const after = Buffer.from([0x50, 0x4b, 0x00, 0xff, 0x02]);
    fs.writeFileSync(path.join(repository, 'book.xlsx'), before);
    run('add', '.');
    run('commit', '-qm', 'base');
    run('switch', '-qc', 'feature');
    fs.writeFileSync(path.join(repository, 'book.xlsx'), after);
    run('commit', '-qam', 'change');
    const versions = await getRangeFileVersions(repository, { base: 'main', head: 'feature', path: 'book.xlsx' });
    expect(versions.original).toBe(`data:application/octet-stream;base64,${before.toString('base64')}`);
    expect(versions.modified).toBe(`data:application/octet-stream;base64,${after.toString('base64')}`);
    fs.rmSync(repository, { recursive: true, force: true });
  });

  describe('with the working tree', () => {
    const before = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x01]);
    const after = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x02]);
    const dataUrl = (bytes) => `data:application/octet-stream;base64,${bytes.toString('base64')}`;
    let repository;
    let outside;
    const read = (filePath) => getRangeFileVersions(repository, { base: 'main', head: 'feature', path: filePath, includeWorkingTree: true });

    beforeEach(() => {
      repository = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-range-working-'));
      outside = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-range-outside-'));
      const run = (...args) => execFileSync('git', args, { cwd: repository });
      run('init', '-q', '-b', 'main');
      run('config', 'user.email', 't@t');
      run('config', 'user.name', 't');
      fs.mkdirSync(path.join(repository, 'images'));
      fs.writeFileSync(path.join(repository, 'images', 'shot.png'), before);
      run('add', '.');
      run('commit', '-qm', 'base');
      run('switch', '-qc', 'feature');
      fs.writeFileSync(path.join(outside, 'shot.png'), after);
    });

    afterEach(() => {
      fs.rmSync(repository, { recursive: true, force: true });
      fs.rmSync(outside, { recursive: true, force: true });
    });

    it('reads an edited image and a deleted one', async () => {
      const file = path.join(repository, 'images', 'shot.png');
      fs.writeFileSync(file, after);
      expect(await read('images/shot.png')).toEqual({ original: dataUrl(before), modified: dataUrl(after) });
      fs.rmSync(file);
      expect(await read('images/shot.png')).toEqual({ original: dataUrl(before), modified: '' });
    });

    it('refuses a branch that is not checked out', async () => {
      execFileSync('git', ['switch', '-q', 'main'], { cwd: repository });
      await expect(read('images/shot.png')).rejects.toThrow(/checked-out branch/);
    });

    it('refuses a file over the size limit', async () => {
      fs.truncateSync(path.join(repository, 'images', 'shot.png'), 50 * 1024 * 1024 + 1);
      await expect(read('images/shot.png')).rejects.toMatchObject({ code: 'file-too-large' });
    });

    it.skipIf(process.platform === 'win32')('refuses a symbolic link and a folder that leads outside the repository', async () => {
      const file = path.join(repository, 'images', 'shot.png');
      fs.rmSync(file);
      fs.symlinkSync(path.join(outside, 'shot.png'), file);
      await expect(read('images/shot.png')).rejects.toMatchObject({ code: 'symbolic-link' });
      fs.rmSync(path.join(repository, 'images'), { recursive: true });
      fs.symlinkSync(outside, path.join(repository, 'images'));
      await expect(read('images/shot.png')).rejects.toMatchObject({ code: 'outside-repository' });
    });
  });

  it('reads a changed image at a commit as two pictures', async () => {
    const repository = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-commit-image-'));
    const run = (...args) => execFileSync('git', args, { cwd: repository });
    run('init', '-q', '-b', 'main');
    run('config', 'user.email', 't@t');
    run('config', 'user.name', 't');
    const before = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x01]);
    const after = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x02]);
    fs.writeFileSync(path.join(repository, 'shot.png'), before);
    run('add', '.');
    run('commit', '-qm', 'base');
    fs.writeFileSync(path.join(repository, 'shot.png'), after);
    run('commit', '-qam', 'change');
    const hash = run('rev-parse', 'HEAD').toString().trim();
    const diff = await getCommitFileDiff(repository, hash, 'shot.png', true);
    expect(diff).toEqual({
      original: `data:image/png;base64,${before.toString('base64')}`,
      modified: `data:image/png;base64,${after.toString('base64')}`,
      isBinary: false,
    });
    fs.rmSync(repository, { recursive: true, force: true });
  });

  it('finds a renamed file under its old name on the base side', async () => {
    const repository = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-range-rename-'));
    const run = (...args) => execFileSync('git', args, { cwd: repository });
    run('init', '-q', '-b', 'main');
    run('config', 'user.email', 't@t');
    run('config', 'user.name', 't');
    const before = Buffer.from([0x50, 0x4b, 0x00, 0xff, 0x01]);
    fs.mkdirSync(path.join(repository, 'old'));
    fs.mkdirSync(path.join(repository, 'new'));
    fs.writeFileSync(path.join(repository, 'old', 'book.xlsx'), before);
    fs.writeFileSync(path.join(repository, 'new', '.keep'), '');
    run('add', '.');
    run('commit', '-qm', 'base');
    run('switch', '-qc', 'feature');
    run('mv', 'old/book.xlsx', 'new/report.xlsx');
    run('commit', '-qm', 'rename');
    const dataUrl = `data:application/octet-stream;base64,${before.toString('base64')}`;
    const range = await getRangeFileVersions(repository, { base: 'main', head: 'feature', path: 'new/report.xlsx', previousPath: 'old/book.xlsx' });
    expect(range).toEqual({ original: dataUrl, modified: dataUrl });
    const hash = run('rev-parse', 'HEAD').toString().trim();
    const commit = await getCommitFileDiff(repository, hash, 'new/report.xlsx', true, 'old/book.xlsx');
    expect(commit.original).toBe(dataUrl);
    expect(commit.modified).toBe(dataUrl);
    fs.rmSync(repository, { recursive: true, force: true });
  });

  it('reads a rename inside a subfolder, past a file of the old name at the root', async () => {
    const repository = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-range-subfolder-')));
    const run = (...args) => execFileSync('git', args, { cwd: repository });
    run('init', '-q', '-b', 'main');
    run('config', 'user.email', 't@t');
    run('config', 'user.name', 't');
    const unrelated = Buffer.from([0x50, 0x4b, 0x09]);
    const before = Buffer.from([0x50, 0x4b, 0x01]);
    fs.mkdirSync(path.join(repository, 'sub'));
    fs.writeFileSync(path.join(repository, 'old.xlsx'), unrelated);
    fs.writeFileSync(path.join(repository, 'sub', 'old.xlsx'), before);
    run('add', '.');
    run('commit', '-qm', 'base');
    run('switch', '-qc', 'feature');
    run('mv', 'sub/old.xlsx', 'sub/new.xlsx');
    run('commit', '-qm', 'rename');
    const dataUrl = `data:application/octet-stream;base64,${before.toString('base64')}`;
    const directory = path.join(repository, 'sub');
    const range = await getRangeFileVersions(directory, { base: 'main', head: 'feature', path: 'new.xlsx', previousPath: 'old.xlsx' });
    expect(range).toEqual({ original: dataUrl, modified: dataUrl });
    const hash = run('rev-parse', 'HEAD').toString().trim();
    const commit = await getCommitFileDiff(directory, hash, 'new.xlsx', true, 'old.xlsx');
    expect(commit.original).toBe(dataUrl);
    fs.rmSync(repository, { recursive: true, force: true });
  });
});
// ---------------------------------------------------------------------------
// deleteBranch branch-name validation
// ---------------------------------------------------------------------------

describe.runIf(canRunGit())('deleteBranch branch names', () => {
  const initRepo = () => {
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test User']);
    fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n');
    runGit(repo, ['add', 'README.md']);
    runGit(repo, ['commit', '-m', 'Initial commit']);
    return repo;
  };
  const branches = (repo) => runGit(repo, ['branch', '--format=%(refname:short)']).split('\n').map((line) => line.trim()).filter(Boolean).sort();

  it('refuses option-shaped and shorthand names before git deletes anything', async () => {
    const repo = initRepo();
    runGit(repo, ['branch', 'feature']);
    runGit(repo, ['branch', 'other']);
    // `@{-1}` is checkout shorthand for the previously checked-out branch.
    runGit(repo, ['checkout', '-q', 'feature']);
    runGit(repo, ['checkout', '-q', 'main']);

    for (const name of ['-D', '--all', 'feature branch', '@{-1}', 'refs/heads/@{-1}', '']) {
      await expect(deleteBranch(repo, name, { force: true })).rejects.toMatchObject({ statusCode: 400, message: 'Invalid branch name' });
    }

    expect(branches(repo)).toEqual(['feature', 'main', 'other']);
  });

  it('deletes a valid branch, by name or full ref', async () => {
    const repo = initRepo();
    runGit(repo, ['branch', 'topic']);
    runGit(repo, ['branch', 'nested/topic']);

    await expect(deleteBranch(repo, 'topic')).resolves.toEqual({ success: true });
    await expect(deleteBranch(repo, 'refs/heads/nested/topic')).resolves.toEqual({ success: true });

    expect(branches(repo)).toEqual(['main']);
  });

  it('treats a missing branch as already deleted only with ifExists', async () => {
    const repo = initRepo();
    runGit(repo, ['branch', 'cleanup']);

    await expect(deleteBranch(repo, 'cleanup', { ifExists: true })).resolves.toEqual({ success: true });
    expect(branches(repo)).toEqual(['main']);
    await expect(deleteBranch(repo, 'cleanup', { ifExists: true })).resolves.toEqual({ success: true });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await expect(deleteBranch(repo, 'cleanup')).rejects.not.toMatchObject({ statusCode: 400 });
    } finally {
      log.mockRestore();
    }
  });
});

describe('removing a worktree that contains submodules', () => {
  const gitFile = (cwd, args) => runGit(cwd, ['-c', 'protocol.file.allow=always', ...args]);
  const identify = (cwd) => {
    runGit(cwd, ['config', 'user.email', 'test@example.com']);
    runGit(cwd, ['config', 'user.name', 'Test User']);
  };
  const createLibrary = (name) => {
    const library = path.join(createTempDir(), name);
    runGit(path.dirname(library), ['init', '-b', 'main', name]);
    identify(library);
    fs.writeFileSync(path.join(library, 'parser.js'), 'parse\n');
    runGit(library, ['add', '.']);
    runGit(library, ['commit', '-m', 'library']);
    return library;
  };
  // vendor/lib with deps/inner inside it, both checked out at the recorded commit with nothing local.
  const createWorktreeWithSubmodules = () => {
    const library = createLibrary('lib');
    gitFile(library, ['submodule', 'add', createLibrary('inner'), 'deps/inner']);
    runGit(library, ['commit', '-m', 'Add inner']);
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    identify(repo);
    gitFile(repo, ['submodule', 'add', library, 'vendor/lib']);
    runGit(repo, ['commit', '-m', 'Add lib']);
    const linked = path.join(createTempDir(), 'linked');
    runGit(repo, ['worktree', 'add', '-b', 'feature/task', linked]);
    gitFile(linked, ['submodule', 'update', '--init', '--recursive']);
    const sub = path.join(linked, 'vendor/lib');
    const nested = path.join(sub, 'deps/inner');
    identify(linked);
    identify(sub);
    identify(nested);
    return { repo, linked, sub, nested };
  };
  const checkedRemoval = (linked) => ({ directory: linked, keepUncommittedChanges: true });
  const commitOnSideBranch = (sub) => {
    runGit(sub, ['checkout', '-b', 'side']);
    runGit(sub, ['commit', '--allow-empty', '-m', 'Local only']);
    runGit(sub, ['checkout', '--detach', 'HEAD~1']);
  };

  it('removes it and keeps the branch when nothing in the submodules would be lost (#8914)', async () => {
    if (!canRunGit()) return;
    const { repo, linked } = createWorktreeWithSubmodules();
    expect(() => runGit(repo, ['worktree', 'remove', linked])).toThrow(/submodules/);

    await removeWorktree(repo, checkedRemoval(linked));

    expect(fs.existsSync(linked)).toBe(false);
    expect(runGit(repo, ['worktree', 'list', '--porcelain'])).not.toContain('feature/task');
    expect(runGit(repo, ['branch', '--list', 'feature/task']).trim()).toBe('feature/task');
  });

  it('removes it when a submodule is a shallow clone standing on an older commit of its remote', async () => {
    if (!canRunGit() || process.platform === 'win32') return;
    const library = createLibrary('lib');
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    identify(repo);
    gitFile(repo, ['submodule', 'add', library, 'vendor/lib']);
    runGit(repo, ['commit', '-m', 'Add lib']);
    runGit(library, ['commit', '--allow-empty', '-m', 'Newer than the pinned commit']);
    runGit(library, ['config', 'uploadpack.allowAnySHA1InWant', 'true']);
    const linked = path.join(createTempDir(), 'linked');
    runGit(repo, ['worktree', 'add', '-b', 'feature/task', linked]);
    gitFile(linked, ['submodule', 'init']);
    runGit(linked, ['config', 'submodule.vendor/lib.url', `file://${library}`]);
    gitFile(linked, ['submodule', 'update', '--depth', '1']);
    const sub = path.join(linked, 'vendor/lib');
    expect(runGit(sub, ['rev-parse', '--is-shallow-repository']).trim()).toBe('true');
    expect(runGit(sub, ['rev-list', '-n1', '--all', '--not', '--remotes']).trim()).not.toBe('');

    await removeWorktree(repo, checkedRemoval(linked));
    expect(fs.existsSync(linked)).toBe(false);
  });

  it.each([
    ['a commit on another branch that no remote has', ({ sub }) => commitOnSideBranch(sub), 'Unpushed commits in vendor/lib would be lost'],
    ['a stash entry', ({ sub }) => {
      fs.writeFileSync(path.join(sub, 'parser.js'), 'work in progress\n');
      runGit(sub, ['stash']);
    }, 'Unpushed commits in vendor/lib would be lost'],
    ['a new file in a nested submodule', ({ nested }) => fs.writeFileSync(path.join(nested, 'notes.txt'), 'notes\n'), 'Uncommitted changes in vendor/lib/deps/inner would be lost'],
    ['a submodule whose status the project hides', ({ linked, sub }) => {
      runGit(linked, ['config', 'submodule.vendor/lib.ignore', 'all']);
      fs.writeFileSync(path.join(sub, 'parser.js'), 'edited\n');
      expect(runGit(linked, ['status', '--porcelain']).trim()).toBe('');
    }, 'Uncommitted changes in vendor/lib would be lost'],
    ['unpushed commits in a submodule the checked-out branch no longer has', ({ linked, sub }) => {
      commitOnSideBranch(sub);
      runGit(linked, ['rm', '-q', 'vendor/lib']);
      runGit(linked, ['commit', '-qam', 'Drop lib']);
      expect(fs.existsSync(sub)).toBe(false);
    }, 'Unpushed commits in vendor/lib would be lost'],
    ['uncommitted files of its own', ({ linked }) => fs.writeFileSync(path.join(linked, 'notes.txt'), 'notes\n'), 'The worktree has uncommitted changes'],
  ])('keeps a worktree that holds %s and says what would be lost', async (_name, addWork, message) => {
    if (!canRunGit()) return;
    const fixture = createWorktreeWithSubmodules();
    addWork(fixture);

    await expect(removeWorktree(fixture.repo, checkedRemoval(fixture.linked))).rejects.toThrow(message);

    expect(fs.existsSync(path.join(fixture.linked, '.git'))).toBe(true);
    expect(runGit(fixture.repo, ['worktree', 'list', '--porcelain'])).toContain('feature/task');
    await removeWorktree(fixture.repo, { directory: fixture.linked });
    expect(fs.existsSync(fixture.linked)).toBe(false);
  });
});
