import type { Scene } from '../types.ts';
import { repoSteps } from './steps.ts';

const { get, post, sh } = repoSteps('{{repo}}');

export const readStatusScenes: Scene[] = [
  {
    id: 'read_status_plain',
    repo: 'plain',
    steps: [get('/api/git/status'), get('/api/git/status', { mode: 'light' }), get('/api/git/status', { afterIndexWrites: '1' })],
  },
  {
    id: 'read_status_dirty',
    repo: 'dirty',
    steps: [get('/api/git/status'), get('/api/git/status', { mode: 'light' })],
  },
  {
    id: 'read_status_subfolder',
    repo: 'plain',
    steps: [sh('mkdir -p sub/deep && printf "nested\\n" > sub/deep/file.txt && printf "nested staged\\n" > sub/a.txt && git add sub/a.txt'),
      get('/api/git/status', { directory: '{{repo}}/sub/deep' })],
  },
  {
    id: 'read_status_detached',
    repo: 'plain',
    steps: [sh('git checkout -q --detach HEAD~1'), get('/api/git/status')],
  },
  {
    id: 'read_status_unborn',
    repo: 'empty',
    steps: [get('/api/git/status')],
  },
  {
    id: 'read_status_tracking_ahead',
    repo: 'read_tracking',
    steps: [sh('git checkout -q ahead'), get('/api/git/status')],
  },
  {
    id: 'read_status_tracking_behind',
    repo: 'read_tracking',
    steps: [get('/api/git/status')],
  },
  {
    id: 'read_status_tracking_diverged',
    repo: 'read_tracking',
    steps: [sh('git checkout -q diverged'), get('/api/git/status')],
  },
  {
    id: 'read_status_tracking_gone',
    repo: 'read_tracking',
    steps: [sh('git checkout -q gone'), get('/api/git/status')],
  },
  {
    id: 'read_status_merge',
    repo: 'conflict',
    steps: [sh('git merge feature >/dev/null 2>&1 || true'), get('/api/git/status'), get('/api/git/status', { mode: 'light' })],
  },
  {
    id: 'read_status_rebase',
    repo: 'conflict',
    steps: [sh('git checkout -q feature && git rebase main >/dev/null 2>&1 || true'), get('/api/git/status')],
  },
  {
    id: 'read_status_linked',
    repo: 'read_linked',
    steps: [get('/api/git/status')],
  },
  {
    id: 'read_status_nonrepo',
    repo: 'folder',
    open: false,
    steps: [get('/api/git/status'), get('/api/git/status', { mode: 'light' })],
  },
  {
    id: 'read_status_special',
    repo: 'read_special',
    steps: [get('/api/git/status'), get('/api/git/status', { mode: 'light' })],
  },
  {
    id: 'read_status_submodule',
    repo: 'read_submodule',
    steps: [get('/api/git/status')],
  },
  {
    id: 'read_status_truncation',
    repo: 'plain',
    steps: [sh('mkdir -p many && i=0 && while [ $i -lt 1001 ]; do : > "many/f$i.txt"; i=$((i+1)); done'), get('/api/git/status')],
  },
  {
    id: 'read_status_cache',
    repo: 'plain',
    steps: [get('/api/git/status'), get('/api/git/status'), sh('printf "changed\\n" > README.md && git add README.md'), get('/api/git/status'), get('/api/git/status')],
  },
  {
    id: 'read_status_batch_plain',
    repo: 'plain',
    steps: [post('/api/git/status/batch', { directories: ['{{repo}}'] }, { directory: '{{repo}}' })],
  },
  {
    id: 'read_status_batch_light',
    repo: 'dirty',
    steps: [post('/api/git/status/batch', { directories: ['{{repo}}'], mode: 'light' })],
  },
  {
    id: 'read_status_batch_duplicates',
    repo: 'dirty',
    steps: [post('/api/git/status/batch', { directories: ['{{repo}}', ' {{repo}} '] }, { directory: '{{repo}}' })],
  },
  {
    id: 'read_check_repo',
    repo: 'plain',
    steps: [get('/api/git/check')],
  },
  {
    id: 'read_check_subfolder',
    repo: 'plain',
    steps: [sh('mkdir -p sub/inner'), get('/api/git/check', { directory: '{{repo}}/sub/inner' })],
  },
  {
    id: 'read_check_linked',
    repo: 'read_linked',
    steps: [get('/api/git/check')],
  },
  {
    id: 'read_check_nonrepo',
    repo: 'folder',
    open: false,
    steps: [get('/api/git/check')],
  },
  {
    id: 'read_toplevel_repo',
    repo: 'plain',
    steps: [get('/api/git/toplevel')],
  },
  {
    id: 'read_toplevel_subfolder',
    repo: 'plain',
    steps: [sh('mkdir -p sub/deep'), get('/api/git/toplevel', { directory: '{{repo}}/sub/deep' })],
  },
  {
    id: 'read_toplevel_linked',
    repo: 'read_linked',
    steps: [get('/api/git/toplevel')],
  },
  {
    id: 'read_toplevel_nonrepo',
    repo: 'folder',
    open: false,
    steps: [get('/api/git/toplevel')],
  },
  {
    id: 'read_primary_root_repo',
    repo: 'plain',
    steps: [get('/api/git/primary-root')],
  },
  {
    id: 'read_primary_root_subfolder',
    repo: 'plain',
    steps: [sh('mkdir -p sub/deep'), get('/api/git/primary-root', { directory: '{{repo}}/sub/deep' })],
  },
  {
    id: 'read_primary_root_linked',
    repo: 'read_linked',
    steps: [get('/api/git/primary-root')],
  },
  {
    id: 'read_primary_root_nonrepo',
    repo: 'folder',
    open: false,
    steps: [get('/api/git/primary-root')],
  },
];
