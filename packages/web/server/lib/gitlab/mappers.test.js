import { describe, expect, it } from 'vitest';
import { mapGitLabCI, mapGitLabDiff, mapGitLabIssue, mapGitLabMergeRequest, mapGitLabNote, mapGitLabProject } from './mappers.js';

const identity = { provider: 'gitlab', instance: 'https://gitlab.example.com' };
const projectPayload = { id: 7, path_with_namespace: 'group/team/repo', web_url: 'https://gitlab.example.com/group/team/repo', default_branch: 'main' };

describe('GitLab provider mappers', () => {
  it('maps subgroup projects and merge requests into shared DTOs', () => {
    const project = mapGitLabProject(projectPayload, identity, 'origin');
    expect(project).toMatchObject({ ...identity, id: '7', owner: 'group/team', name: 'repo', defaultBranch: 'main', remoteName: 'origin' });
    expect(mapGitLabMergeRequest({
      iid: 12, title: 'Feature', web_url: 'https://gitlab.example.com/group/team/repo/-/merge_requests/12', state: 'opened',
      source_branch: 'feature', target_branch: 'main', draft: true, detailed_merge_status: 'mergeable', sha: 'abc',
      author: { id: 2, username: 'alex' },
    }, identity, project)).toMatchObject({ number: 12, state: 'open', draft: true, base: 'main', head: 'feature', mergeable: true, author: { id: '2', username: 'alex' } });
  });

  it('rejects project URLs outside the provider instance or project path', () => {
    expect(mapGitLabProject({
      ...projectPayload,
      http_url_to_repo: 'https://127.0.0.1/internal.git',
    }, identity)).toBeNull();
    for (const webUrl of [
      'http://other.example.com/group/team/repo',
      'http://gitlab.example.com:8080/group/team/repo',
      'http://gitlab.example.com/group/team/other',
      'http://user@gitlab.example.com/group/team/repo',
    ]) {
      expect(mapGitLabProject({ ...projectPayload, web_url: webUrl }, identity)).toBeNull();
      expect(mapGitLabProject({ ...projectPayload, http_url_to_repo: `${webUrl}.git` }, identity)).toBeNull();
    }
    expect(mapGitLabProject({
      ...projectPayload,
      ssh_url_to_repo: 'git@gitlab.example.com:other/repo.git',
    }, identity)).toBeNull();
    expect(mapGitLabProject({
      ...projectPayload,
      ssh_url_to_repo: 'git@gitlab-ssh.example.net:other/repo.git',
    }, identity)).toBeNull();
    expect(mapGitLabProject({
      ...projectPayload,
      ssh_url_to_repo: 'https://gitlab-ssh.example.net/group/team/repo.git',
    }, identity)).toBeNull();
    expect(mapGitLabProject({ ...projectPayload, ssh_url_to_repo: 42 }, identity)).toBeNull();
  });

  it.each([
    ['http://gitlab.example.com', identity.instance],
    ['http://gitlab.example.com:8443', 'https://gitlab.example.com:8443'],
    ['http://localhost:8929', 'http://localhost:8929'],
  ])('maps project URLs from %s for an instance at %s', (reportedOrigin, instance) => {
    const path = projectPayload.path_with_namespace;
    expect(mapGitLabProject({
      ...projectPayload,
      web_url: `${reportedOrigin}/${path}`,
      http_url_to_repo: `${reportedOrigin}/${path}.git`,
    }, { ...identity, instance })).toMatchObject({
      url: `${instance}/${path}`,
      cloneUrl: `${instance}/${path}.git`,
    });
  });

  it('accepts an SSH clone host that differs from the web address', () => {
    for (const sshUrl of ['git@gitlab-ssh.example.net:group/team/repo.git', 'ssh://git@gitlab-ssh.example.net:2222/group/team/repo.git']) {
      expect(mapGitLabProject({
        ...projectPayload,
        http_url_to_repo: 'https://gitlab.example.com/group/team/repo.git',
        ssh_url_to_repo: sshUrl,
      }, identity)).toMatchObject({ id: '7', cloneUrl: 'https://gitlab.example.com/group/team/repo.git', sshUrl });
    }
  });

  it('maps issues without confusing incidents or malformed entries', () => {
    const project = mapGitLabProject(projectPayload, identity);
    expect(mapGitLabIssue({ iid: 3, title: 'Bug', web_url: 'https://gitlab.example.com/x/-/issues/3', state: 'opened', labels: ['bug', { name: 'P1', color: '#ff0000' }] }, identity, project))
      .toMatchObject({ number: 3, state: 'open', labels: [{ name: 'bug' }, { name: 'P1', color: 'ff0000' }] });
    expect(mapGitLabIssue({ iid: 4, title: 'Incident', web_url: 'x', state: 'opened', issue_type: 'incident' }, identity, project)).toBeNull();
  });

  it('filters system notes and retains line positions', () => {
    expect(mapGitLabNote({ id: 1, body: 'changed title', system: true }, identity)).toBeNull();
    expect(mapGitLabNote({ id: 2, body: 'Review', author: { id: 2, username: 'alex' }, position: { new_path: 'src/a.ts', new_line: 8 } }, identity, 'mr-url'))
      .toMatchObject({ id: '2', body: 'Review', path: 'src/a.ts', line: 8, url: 'mr-url' });
    expect(mapGitLabNote({ id: 3, body: '', position: { new_path: 42, old_path: 'old.ts', new_line: '8', old_line: 0 } }, identity))
      .not.toHaveProperty('path');
    expect(mapGitLabNote({ id: 4, body: '', position: { old_path: 'old.ts', new_line: '8', old_line: 0 } }, identity))
      .toMatchObject({ path: 'old.ts', line: 0 });
  });

  it('reads a normalized note URL once with its original receiver', () => {
    const reads = [];
    const payload = {
      id: 5,
      body: 'Review',
      get web_url() {
        reads.push(this);
        return reads.length === 1 ? 'first-url' : 'second-url';
      },
    };
    expect(mapGitLabNote(payload, identity)).toMatchObject({ url: 'first-url' });
    expect(reads).toEqual([payload]);
  });

  it('maps diffs and aggregates pipeline jobs', () => {
    expect(mapGitLabDiff({ new_path: 'src/new.ts', old_path: 'src/old.ts', renamed_file: true, diff: '@@' }))
      .toEqual({ path: 'src/new.ts', status: 'renamed', patch: '@@', additions: 0, deletions: 0 });
    expect(mapGitLabDiff({ new_path: 42, old_path: 'src/old.ts' }))
      .toEqual({ path: 42, status: 'modified' });
    // Hunks arrive without file headers, so a line starting `+++` is content.
    expect(mapGitLabDiff({ new_path: 'a.md', old_path: 'a.md', diff: '@@ -1,2 +1,3 @@\n context\n-old\n+new\n+++ added\n\\ No newline at end of file\n' }))
      .toMatchObject({ additions: 2, deletions: 1 });
    expect(mapGitLabCI({ id: 9, status: 'running', started_at: '2026-01-01T00:00:00Z' }, [
      { id: 1, name: 'test', status: 'success' }, { id: 2, name: 'lint', status: 'running' },
    ], identity)).toMatchObject({
      summary: { state: 'pending', total: 2, success: 1, failure: 0, pending: 1 },
      runs: [{ name: 'test', status: 'completed' }, { name: 'lint', status: 'in_progress' }],
    });
  });

  it('gives CI runs the status vocabulary the checks list draws', () => {
    const ci = mapGitLabCI({ id: 9, status: 'running' }, [
      { id: 1, name: 'build', status: 'success' },
      { id: 2, name: 'test', status: 'running' },
      { id: 3, name: 'deploy', status: 'pending' },
      { id: 4, name: 'release', status: 'manual' },
      { id: 5, name: 'lint', status: 'failed' },
    ], identity);
    expect(ci.runs.map((run) => run.status)).toEqual(['completed', 'in_progress', 'queued', 'manual', 'completed']);
  });

  it('does not fail a passed pipeline over a job allowed to fail', () => {
    const ci = mapGitLabCI({ id: 9, status: 'success' }, [
      { id: 1, name: 'test', status: 'success' }, { id: 2, name: 'optional', status: 'failed', allow_failure: true },
    ], { provider: 'gitlab', instance: 'https://gitlab.com' });
    expect(ci.summary).toMatchObject({ state: 'success', failure: 0, success: 2 });
    expect(ci.runs[1].conclusion).toBe('failure');
  });

  // Jobs as `GET /projects/:id/pipelines/:pid/jobs` returns them for a review-app pipeline (#8006).
  const job = (id, name, status, allowFailure) => ({
    id, name, status, stage: 'review', allow_failure: allowFailure, web_url: `https://gitlab.example.com/group/repo/-/jobs/${id}`,
  });
  const reviewJobs = (stopAllowFailure) => [
    job(598242, 'unit tests', 'success', false),
    job(598247, 'deploy:review', 'success', false),
    job(598248, 'stop:review', 'manual', stopAllowFailure),
  ];

  it('reads a pipeline that only has optional manual jobs left as passed, as GitLab does', () => {
    // GitLab ignores a manual job with allow_failure: true, so the pipeline itself reports `success`.
    const ci = mapGitLabCI({ id: 9, status: 'success' }, reviewJobs(true), identity);
    expect(ci.summary).toMatchObject({ state: 'success', total: 3, success: 3, failure: 0, pending: 0 });
    expect(ci.runs.find((run) => run.name === 'stop:review')).toMatchObject({ status: 'manual', conclusion: null });
  });

  it('keeps a pipeline blocked on a manual job in progress', () => {
    // A blocking manual job (allow_failure: false) makes GitLab report the pipeline as `manual`, shown there as "Blocked".
    const ci = mapGitLabCI({ id: 9, status: 'manual' }, reviewJobs(false), identity);
    expect(ci.summary).toMatchObject({ state: 'pending', total: 3, success: 2, failure: 0, pending: 1 });
  });
});
