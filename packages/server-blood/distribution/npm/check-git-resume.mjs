import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const home = await mkdtemp(join(tmpdir(), 'git-resume-'));
const cwd = join(home, 'repo');
const load = name => import(pathToFileURL(resolve(process.argv[2], 'build/server/lib', `${name}.js`)));
try {
  Object.assign(process.env, { HOME: home, TMPDIR: home, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_DATE: '2021-01-01T00:00:00Z',
    GIT_COMMITTER_DATE: '2021-01-01T00:00:00Z', SSH_AUTH_SOCK: join(home, 'socket') });
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  execFileSync('git', ['init', '-q', '-b', 'main', cwd]);
  const api = await load('git/index');
  const records = await load('git/worktree-archive-record');
  const { createRemoteProvisioning } = await load('git/remote-provisioning');
  const { createWorktreeResume } = await load('git/worktree-resume');
  const { fingerprintRemoteUrl } = await load('source-control/url-redaction');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  git('commit', '-qm', 'one', '--allow-empty');
  git('branch', 'unused');
  const head = git('rev-parse', 'HEAD');
  const run = { runGitCommand: api.runGitCommand, async runGitCommandOrThrow(dir, args) {
    const result = await api.runGitCommand(dir, args);
    if (!result.success) throw new Error(result.message);
    return result;
  } };
  const remote = createRemoteProvisioning(run);
  const url = 'https://example.invalid/repo';
  const before = await remote.captureRemoteUrl(cwd, 'fork');
  const results = await Promise.allSettled([url, url + '2', url].map(endpoint => remote.ensureRemoteWithUrl(cwd, 'fork', endpoint)));
  assert.deepEqual(results.map(item => item.status), ['fulfilled', 'rejected', 'fulfilled']);
  assert.equal(results[1].reason.code, 'CONTRIBUTOR_REMOTE_COLLISION');
  git('remote', 'set-url', '--push', 'fork', home);
  assert.equal(await remote.networkRemoteName(cwd, 'fork'), '');
  await remote.restoreProvisionedRemote(cwd, 'fork', url, before);
  const input = { mode: 'existing', changeRequestTransfer: true, expectedRevision: head, branchName: 'main',
    contributorFork: true, ensureRemoteName: 'fork', ensureRemoteUrl: url };
  const provenance = { sourceSha: head, endpointFingerprint: fingerprintRemoteUrl(url), sourceRef: 'refs/heads/main',
    sourceProjectId: 1, targetProjectId: 2 };
  const options = { contributorProvenance: { read: async () => ({ revision: 5, provenance }) },
    contributorSource: { headRef: provenance.sourceRef, sourceProject: { id: 1 }, targetProject: { id: 2 } } };
  const { resumeFailedChangeRequestWorktree: resume } = createWorktreeResume({
    ...remote, ...run, findBranchInUse: async () => ({ worktree: cwd }), readFailedWorktreeSetup: async () => ({ phase: 'directory-created' }),
    normalizeGitOutputPath: value => value, checkPathExists: file => access(file).then(() => true, () => false),
    async startWorktreeBootstrap(task) { assert.ok(task.populated && task.resumed); return { phase: 'git-ready' }; },
  });
  const context = { primaryWorktree: cwd, requestedDirectory: cwd };
  const result = await resume(context, input, options);
  assert.equal(result.provenance.revision, 5);
  provenance.sourceProjectId = 3;
  assert.equal(await resume(context, input, options), null);
  for (const [branch, archivedAt] of [['unused', 2], ['main', 5]]) {
    const message = records.formatWorktreeArchiveMessage({ path: basename(cwd), branch, archivedAt, sessionIds: [null, 'one', '', 'two'] });
    const sha = git('commit-tree', 'HEAD^{tree}', '-p', head, '-m', message);
    git('update-ref', records.WORKTREE_ARCHIVE_REF_PREFIX + branch, sha);
  }
  const list = await api.listWorktreeArchives(cwd);
  assert.deepEqual(list.map(row => row.branch), ['main', 'unused']);
  assert.deepEqual(list[0].sessionIds, ['one', 'two']);
  assert.throws(() => records.parseArchivedSubmodules('bad'), /unreadable/);
  await assert.rejects(api.deleteWorktreeArchive(cwd, { id: '../main' }), /Invalid worktree archive id/);
  for (const row of list) {
    const deleted = await api.deleteWorktreeArchive(cwd, { id: row.id, deleteBranch: true });
    assert.equal(deleted.branchDeleted, row.branch === 'unused');
  }
  assert.deepEqual(await api.listWorktreeArchives(cwd), []);
  console.log(JSON.stringify({ list, provenance: result.provenance }));
} finally { await rm(home, { recursive: true, force: true }); }
