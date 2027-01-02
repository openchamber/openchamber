import type { Scene } from '../types.ts';
import { repoSteps } from './steps.ts';

const { get, post, sh } = repoSteps('{{repo}}');

export const readRefsScenes: Scene[] = [
  {
    id: 'read_branches_local',
    repo: 'plain',
    steps: [get('/api/git/branches')],
  },
  {
    id: 'read_branches_live',
    repo: 'plain',
    steps: [get('/api/git/branches', { remote: 'live' })],
  },
  {
    id: 'read_branches_tracking',
    repo: 'read_tracking',
    steps: [get('/api/git/branches')],
  },
  {
    id: 'read_branches_detached',
    repo: 'plain',
    steps: [sh('git checkout -q --detach HEAD~1'), get('/api/git/branches')],
  },
  {
    id: 'read_branches_unborn',
    repo: 'empty',
    steps: [get('/api/git/branches')],
  },
  {
    id: 'read_branches_nonrepo',
    repo: 'folder',
    open: false,
    steps: [get('/api/git/branches')],
  },
  {
    id: 'read_branch_push_status',
    repo: 'plain',
    steps: [post('/api/git/branch-push-status', { branches: ['main', 'feature', 'missing'] })],
  },
  {
    id: 'read_branch_push_status_tracking',
    repo: 'read_tracking',
    steps: [post('/api/git/branch-push-status', { branches: ['main', 'ahead', 'diverged', 'gone'] })],
  },
  {
    id: 'read_branch_push_status_invalid',
    repo: 'plain',
    steps: [post('/api/git/branch-push-status', { branches: 'main' }),
      post('/api/git/branch-push-status', { branches: [1, 'main'] })],
  },
  {
    id: 'read_stashes_none',
    repo: 'plain',
    steps: [get('/api/git/stashes')],
  },
  {
    id: 'read_stashes_single',
    repo: 'read_stash_single',
    steps: [get('/api/git/stashes'), post('/api/git/stashes/file-counts', { refs: ['stash@{0}', 'stash@{0}', 'missing'] })],
  },
  {
    id: 'read_stashes_many',
    repo: 'stashes',
    steps: [get('/api/git/stashes'), post('/api/git/stashes/file-counts', { refs: ['stash@{0}', 'stash@{1}'] })],
  },
  {
    id: 'read_stashes_nonrepo',
    repo: 'folder',
    open: false,
    steps: [get('/api/git/stashes'), post('/api/git/stashes/file-counts', { refs: ['stash@{0}'] })],
  },
  {
    id: 'read_worktree_type',
    repo: 'plain',
    steps: [get('/api/git/worktree-type')],
  },
  {
    id: 'read_worktree_type_linked',
    repo: 'read_linked',
    steps: [get('/api/git/worktree-type')],
  },
  {
    id: 'read_worktree_type_nonrepo',
    repo: 'folder',
    open: false,
    steps: [get('/api/git/worktree-type')],
  },
  {
    id: 'read_remotes_local',
    repo: 'plain',
    steps: [get('/api/git/remotes')],
  },
  {
    id: 'read_remotes_remote',
    repo: 'read_remote',
    steps: [get('/api/git/remotes')],
  },
  {
    id: 'read_remotes_nonrepo',
    repo: 'folder',
    open: false,
    steps: [get('/api/git/remotes')],
  },
  {
    id: 'read_remote_url',
    repo: 'read_remote',
    steps: [get('/api/git/remote-url'), get('/api/git/remote-url', { remote: 'backup' }), get('/api/git/remote-url', { remote: 'missing' })],
  },
  {
    id: 'read_remotes_plain_url',
    repo: 'plain',
    steps: [get('/api/git/remote-url')],
  },
  {
    id: 'read_projects_repo',
    repo: 'dirty',
    steps: [post('/api/git/projects', { directories: ['{{repo}}'], fields: ['status', 'root'] })],
  },
  {
    id: 'read_projects_fields',
    repo: 'plain',
    steps: [post('/api/git/projects', { directories: ['{{repo}}'], fields: ['root'] }),
      post('/api/git/projects', { directories: ['{{repo}}'], fields: ['status'] }),
      post('/api/git/projects', { directories: ['{{repo}}'], fields: [] })],
  },
  {
    id: 'read_projects_nonrepo',
    repo: 'folder',
    open: false,
    steps: [post('/api/git/projects', { directories: ['{{repo}}'], fields: ['status', 'root'] })],
  },
  {
    id: 'read_projects_invalid',
    repo: 'plain',
    steps: [post('/api/git/projects', { directories: [] }), post('/api/git/projects', { directories: 'x' })],
  },
  {
    id: 'read_project_worktrees',
    repo: 'worktrees',
    steps: [post('/api/git/project-worktrees', { directories: ['{{repo}}'] })],
  },
  {
    id: 'read_project_worktrees_nonrepo',
    repo: 'folder',
    open: false,
    steps: [post('/api/git/project-worktrees', { directories: ['{{repo}}'] })],
  },
  {
    id: 'read_validate_directory',
    repo: 'plain',
    steps: [post('/api/git/validate-directory', { directory: '{{repo}}', worktreeRoot: '{{root}}' }),
      sh('mkdir -p sub'), post('/api/git/validate-directory', { directory: '{{repo}}', worktreeRoot: '{{repo}}/sub' })],
  },
  {
    id: 'read_validate_directory_errors',
    repo: 'plain',
    steps: [post('/api/git/validate-directory', { directory: '{{repo}}' }),
      post('/api/git/validate-directory', { worktreeRoot: '{{root}}' })],
  },
  {
    id: 'read_validate_directory_nonrepo',
    repo: 'folder',
    open: false,
    steps: [post('/api/git/validate-directory', { directory: '{{repo}}', worktreeRoot: '{{root}}' })],
  },
  {
    id: 'read_canonicalize',
    repo: 'plain',
    steps: [post('/api/git/canonicalize-worktree-state', { directory: '{{repo}}' })],
  },
  {
    id: 'read_canonicalize_detached',
    repo: 'plain',
    steps: [sh('git checkout -q --detach HEAD~1'), post('/api/git/canonicalize-worktree-state', { directory: '{{repo}}' })],
  },
  {
    id: 'read_canonicalize_unborn',
    repo: 'empty',
    steps: [post('/api/git/canonicalize-worktree-state', { directory: '{{repo}}' })],
  },
  {
    id: 'read_canonicalize_merge',
    repo: 'conflict',
    steps: [sh('git merge feature >/dev/null 2>&1 || true'), post('/api/git/canonicalize-worktree-state', { directory: '{{repo}}' })],
  },
  {
    id: 'read_canonicalize_linked',
    repo: 'read_linked',
    steps: [post('/api/git/canonicalize-worktree-state', { directory: '{{repo}}' })],
  },
  {
    id: 'read_canonicalize_nonrepo',
    repo: 'folder',
    open: false,
    steps: [post('/api/git/canonicalize-worktree-state', { directory: '{{repo}}' })],
  },
];
