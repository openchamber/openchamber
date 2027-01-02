import type { Scene } from '../types.ts';
import { repoSteps } from './steps.ts';

const { get, post, sh } = repoSteps('{{repo}}');

export const readExtraScenes: Scene[] = [
  {
    id: 'read_status_sparse_index',
    repo: 'plain',
    steps: [sh('mkdir -p sub && printf "sub\n" > sub/file.txt && printf "root\n" > root-extra.txt && git add . && git commit -q -m sparse && git sparse-checkout init --cone --sparse-index && git sparse-checkout set sub'),
      get('/api/git/status'), get('/api/git/status', { mode: 'light' })],
  },
  {
    id: 'read_status_bare',
    repo: 'read_bare',
    steps: [get('/api/git/status'), get('/api/git/check'), get('/api/git/primary-root'), get('/api/git/toplevel')],
  },
  {
    id: 'read_branches_bare',
    repo: 'read_bare',
    steps: [get('/api/git/branches'), get('/api/git/remotes'), get('/api/git/remote-url')],
  },
  {
    id: 'read_status_submodule_uninit',
    repo: 'read_submodule',
    steps: [sh('git submodule deinit -f sub'), get('/api/git/status'), get('/api/git/diff', { path: 'sub' }),
      get('/api/git/file-diff', { path: 'sub' })],
  },
  {
    id: 'read_branch_base_rebase',
    repo: 'plain',
    steps: [sh('git checkout -q -b work feature && printf "work\n" > work.txt && git add work.txt && git commit -q -m work && git branch --set-upstream-to=origin/feature work && git rebase feature'),
      get('/api/git/branch-base', { branch: 'work' })],
  },
  {
    id: 'read_branch_base_layers',
    repo: 'plain',
    steps: [sh('git checkout -q -b layer1 main && printf "l1\n" > l1.txt && git add l1.txt && git commit -q -m l1 && git checkout -q -b layer2 && printf "l2\n" > l2.txt && git add l2.txt && git commit -q -m l2 && git config branch.layer1.gh-merge-base main && git config branch.layer2.gh-merge-base layer1'),
      get('/api/git/branch-base', { branch: 'layer2' }), get('/api/git/branch-base', { branch: 'layer1' })],
  },
  {
    id: 'read_range_not_checked_out',
    repo: 'plain',
    steps: [get('/api/git/range-diff', { base: 'HEAD~1', head: 'feature', includeWorkingTree: 'true' }),
      get('/api/git/range-files', { base: 'HEAD~1', head: 'feature', includeWorkingTree: 'true' }),
      get('/api/git/range-file-versions', { base: 'HEAD~1', head: 'feature', path: 'README.md', includeWorkingTree: 'true' })],
  },
  {
    id: 'read_validate_directory_symlink',
    repo: 'plain',
    steps: [sh('ln -s repo link'), post('/api/git/validate-directory', { directory: '{{root}}/link', worktreeRoot: '{{root}}/link' })],
  },
  {
    id: 'read_canonicalize_cherry_pick',
    repo: 'conflict',
    steps: [sh('git cherry-pick feature >/dev/null 2>&1 || true'), post('/api/git/canonicalize-worktree-state', { directory: '{{repo}}' }),
      get('/api/git/conflict-details')],
  },
  {
    id: 'read_canonicalize_rebase',
    repo: 'conflict',
    steps: [sh('git checkout -q feature && git rebase main >/dev/null 2>&1 || true'), post('/api/git/canonicalize-worktree-state', { directory: '{{repo}}' })],
  },
  {
    id: 'read_log_unborn_to',
    repo: 'empty',
    steps: [get('/api/git/log', { to: 'HEAD' }), get('/api/git/log', { to: 'main' })],
  },
  {
    id: 'read_blame_windows1252',
    repo: 'read_blame_edge',
    steps: [get('/api/git/blame', { path: 'win.txt' })],
  },
  {
    id: 'read_blame_many_lines',
    repo: 'read_blame_edge',
    steps: [get('/api/git/blame', { path: 'many.txt' })],
  },
  {
    id: 'read_range_versions_moved',
    repo: 'plain',
    steps: [sh('git mv a.txt a-moved.txt && git commit -q -m moved'),
      get('/api/git/range-file-versions', { base: 'HEAD~1', head: 'HEAD', path: 'a-moved.txt', previousPath: 'a.txt' })],
  },
  {
    id: 'read_range_versions_outside',
    repo: 'plain',
    steps: [get('/api/git/range-file-versions', { base: 'HEAD', head: 'HEAD', path: '../outside.txt' }),
      get('/api/git/range-file-versions', { base: 'HEAD', head: 'HEAD', path: '/etc/passwd' })],
  },
  {
    id: 'read_range_versions_too_large',
    repo: 'plain',
    steps: [sh('truncate -s 52428801 big.bin'),
      get('/api/git/range-file-versions', { base: 'main', head: 'main', path: 'big.bin', includeWorkingTree: 'true' })],
  },
  {
    id: 'read_submodule_conflict',
    repo: 'read_submodule_conflict',
    steps: [sh('git merge feature >/dev/null 2>&1 || true'), get('/api/git/status'),
      get('/api/git/diff', { path: 'sub' }), get('/api/git/file-diff', { path: 'sub' }),
      get('/api/git/conflict-details')],
  },
  {
    id: 'read_range_fetch_missing_ref',
    repo: 'read_remote_fetch',
    steps: [get('/api/git/range-diff', { base: 'origin/extra', head: 'main' }),
      get('/api/git/range-files', { base: 'origin/extra', head: 'main' }),
      get('/api/git/range-file-versions', { base: 'origin/extra', head: 'main', path: 'extra.txt' })],
  },
];
