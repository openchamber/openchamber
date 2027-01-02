import type { Scene } from '../types.ts';
import { repoSteps } from './steps.ts';

const { get, post, sh } = repoSteps('{{repo}}');

export const readHistoryScenes: Scene[] = [
  {
    id: 'read_branch_base',
    repo: 'plain',
    steps: [sh('git checkout -q feature && git branch topic main'), get('/api/git/branch-base', { branch: 'topic' }),
      get('/api/git/branch-base', { branch: 'feature' }), get('/api/git/branch-base', { branch: 'missing-branch' })],
  },
  {
    id: 'read_branch_base_recorded',
    repo: 'plain',
    steps: [sh('git config branch.feature.gh-merge-base main'), get('/api/git/branch-base', { branch: 'feature' })],
  },
  {
    id: 'read_blame_plain',
    repo: 'plain',
    steps: [get('/api/git/blame', { path: 'README.md' })],
  },
  {
    id: 'read_blame_modified',
    repo: 'plain',
    steps: [sh('printf "dirty\\n" >> README.md'), get('/api/git/blame', { path: 'README.md' })],
  },
  {
    id: 'read_blame_states',
    repo: 'plain',
    steps: [sh('printf "new\\n" > untracked.txt'), get('/api/git/blame', { path: 'untracked.txt' }),
      get('/api/git/blame', { path: 'missing.txt' }), get('/api/git/blame', { path: '.' })],
  },
  {
    id: 'read_blame_special',
    repo: 'read_special',
    steps: [get('/api/git/blame', { path: 'big.txt' }), get('/api/git/blame', { path: 'lfs.bin' }),
      get('/api/git/blame', { path: 'link.txt' }), get('/api/git/blame', { path: 'name with spaces.txt' })],
  },
  {
    id: 'read_blame_submodule',
    repo: 'read_submodule',
    steps: [get('/api/git/blame', { path: 'sub' })],
  },
  {
    id: 'read_log_default',
    repo: 'plain',
    steps: [get('/api/git/log')],
  },
  {
    id: 'read_log_paging',
    repo: 'plain',
    steps: [get('/api/git/log', { maxCount: '1' }), get('/api/git/log', { maxCount: '2' }), get('/api/git/log', { maxCount: '0' })],
  },
  {
    id: 'read_log_ranges',
    repo: 'plain',
    steps: [get('/api/git/log', { from: 'feature' }), get('/api/git/log', { to: 'feature' }),
      get('/api/git/log', { from: 'main', to: 'feature' }), get('/api/git/log', { file: 'a.txt' })],
  },
  {
    id: 'read_log_all',
    repo: 'plain',
    steps: [get('/api/git/log', { all: 'true' })],
  },
  {
    id: 'read_log_unknown',
    repo: 'plain',
    steps: [get('/api/git/log', { to: 'no-such-ref' })],
  },
  {
    id: 'read_log_unborn',
    repo: 'empty',
    steps: [get('/api/git/log')],
  },
  {
    id: 'read_log_nonrepo',
    repo: 'folder',
    open: false,
    steps: [get('/api/git/log')],
  },
  {
    id: 'read_log_folder_beside_files',
    repo: 'plain',
    steps: [sh('mkdir kit && echo 1 > kit/a.txt && echo 1 > kit/b.txt && echo 1 > kit-a.txt && echo 1 > kit.txt && git add . && git commit -qm folder && git commit -q --allow-empty -m empty && git rm -rq kit && echo 2 > kit && echo 2 > kit-a.txt && git add . && git commit -qm "file for folder"'),
      get('/api/git/log', { maxCount: '3' }, { keep: { sha: 'latest.hash', beside: 'all.2.hash' } }),
      get('/api/git/commit-files', { hash: '{{sha}}' }), get('/api/git/commit-files', { hash: '{{beside}}' }),
      get('/api/git/commit-diff', { hash: '{{beside}}' })],
  },
  {
    id: 'read_commit_details',
    repo: 'plain',
    steps: [get('/api/git/log', { maxCount: '1' }, { keep: { sha: 'latest.hash' } }),
      get('/api/git/commit-files', { hash: '{{sha}}' }),
      get('/api/git/commit-diff', { hash: '{{sha}}', path: 'README.md', context: '1' }),
      get('/api/git/commit-file-diff', { hash: '{{sha}}', path: 'README.md' }),
      post('/api/git/commit-summaries', { shas: ['{{sha}}'] })],
  },
  {
    id: 'read_commit_special',
    repo: 'read_special',
    steps: [get('/api/git/log', { maxCount: '1' }, { keep: { sha: 'latest.hash' } }),
      get('/api/git/commit-files', { hash: '{{sha}}' }),
      get('/api/git/commit-file-diff', { hash: '{{sha}}', path: 'pic.png', binary: 'true' }),
      get('/api/git/commit-file-diff', { hash: '{{sha}}', path: 'big.txt' })],
  },
  {
    id: 'read_commit_missing',
    repo: 'plain',
    steps: [post('/api/git/commit-summaries', { shas: ['deadbeefdeadbeefdeadbeefdeadbeefdeadbeef'] }),
      post('/api/git/commit-summaries', { shas: ['zz'] }),
      get('/api/git/commit-files', { hash: 'deadbeef' }),
      get('/api/git/commit-file-diff', { hash: 'abc', path: 'README.md' })],
  },
  {
    id: 'read_commit_summaries_many',
    repo: 'plain',
    steps: [get('/api/git/log', { maxCount: '1' }, { keep: { one: 'latest.hash' } }),
      get('/api/git/log', { to: 'HEAD~1', maxCount: '1' }, { keep: { two: 'latest.hash' } }),
      post('/api/git/commit-summaries', { shas: ['{{one}}', '{{two}}', '{{one}}'] })],
  },
  {
    id: 'read_conflict_details_merge',
    repo: 'conflict',
    steps: [sh('git merge feature >/dev/null 2>&1 || true'), get('/api/git/conflict-details')],
  },
  {
    id: 'read_conflict_details_rebase',
    repo: 'conflict',
    steps: [sh('git checkout -q feature && git rebase main >/dev/null 2>&1 || true'), get('/api/git/conflict-details')],
  },
  {
    id: 'read_conflict_details_clean',
    repo: 'plain',
    steps: [get('/api/git/conflict-details')],
  },
];
