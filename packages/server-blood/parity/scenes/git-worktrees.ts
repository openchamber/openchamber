import type { Canon, Scene } from './types.ts';
import { createWt, get, post, waitReady } from './git/worktrees-build.ts';
import { worktreesListScenes } from './git/worktrees-list-scenes.ts';
import { worktreesModuleScenes } from './git/worktrees-module-scenes.ts';

const scenes: Scene[] = [
  ...worktreesListScenes,
  ...worktreesModuleScenes,
];

export const canon: Canon = {
  'GET /api/git/worktrees': { repo: 'wt_worktrees' },
  'POST /api/git/worktrees': { repo: 'wt_plain', body: { worktreeName: 'canon-wt', branchName: 'canon-branch' } },
  'DELETE /api/git/worktrees': {
    repo: 'wt_plain',
    before: [
      ...createWt({ worktreeName: 'canon-delete', branchName: 'canon-delete-branch' }, { canonWt: 'path' }),
      waitReady('{{canonWt}}'),
    ],
    body: { directory: '{{canonWt}}' },
  },
  'DELETE /api/git/worktrees/checked': {
    repo: 'wt_plain',
    before: [
      ...createWt({ worktreeName: 'canon-checked', branchName: 'canon-checked-branch' }, { canonChecked: 'path' }),
      waitReady('{{canonChecked}}'),
    ],
    body: { directory: '{{canonChecked}}' },
  },
  'PUT /api/git/worktrees/title': { repo: 'wt_plain', body: { title: 'Canon title', by: 'user' } },
  'PUT /api/git/worktrees/pin': { repo: 'wt_plain', body: { pinned: false } },
  'POST /api/git/worktrees/validate': { repo: 'wt_plain', body: { branchName: 'canon-valid', startRef: 'HEAD' } },
  'POST /api/git/worktrees/preview': { repo: 'wt_plain', body: { worktreeName: 'canon-preview', branchName: 'canon-preview-branch' } },
  'GET /api/git/worktrees/bootstrap-status': { repo: 'wt_plain' },
  'POST /api/git/worktrees/snapshot': { repo: 'wt_plain', body: { ref: 'refs/openchamber/runs/canon/session' } },
  'POST /api/git/worktrees/teardown': { repo: 'wt_worktrees', body: { directory: '{{root}}/wt-feature' } },
  'GET /api/git/worktrees/archives': { repo: 'wt_plain' },
  'POST /api/git/worktrees/archives': {
    repo: 'wt_plain',
    before: [
      ...createWt({ worktreeName: 'canon-archive', branchName: 'canon-archive-branch' }, { canonArchive: 'path' }),
      waitReady('{{canonArchive}}'),
    ],
    body: { directory: '{{canonArchive}}', id: 'canon-archive' },
  },
  'POST /api/git/worktrees/archives/restore': {
    repo: 'wt_plain',
    before: [
      ...createWt({ worktreeName: 'canon-restore', branchName: 'canon-restore-branch' }, { canonRestore: 'path' }),
      waitReady('{{canonRestore}}'),
      post('/api/git/worktrees/archives', { directory: '{{canonRestore}}', id: 'canon-restore' }),
      ...createWt({ mode: 'existing', existingBranch: 'canon-restore-branch', worktreeName: 'canon-restore' }, { canonRestore2: 'path' }),
      waitReady('{{canonRestore2}}'),
    ],
    query: { directory: '{{canonRestore2}}' },
    body: { id: 'canon-restore' },
  },
  'DELETE /api/git/worktrees/archives': {
    repo: 'wt_plain',
    before: [
      ...createWt({ worktreeName: 'canon-drop', branchName: 'canon-drop-branch' }, { canonDrop: 'path' }),
      waitReady('{{canonDrop}}'),
      post('/api/git/worktrees/archives', { directory: '{{canonDrop}}', id: 'canon-drop' }),
    ],
    body: { id: 'canon-drop' },
  },
  'GET /api/git/worktrees/checkout-trust': {
    repo: 'wt_trust',
    query: { directory: '{{root}}/wt-trust' },
  },
  'POST /api/git/worktrees/checkout-trust': {
    repo: 'wt_trust',
    before: [
      get('/api/git/worktrees/checkout-trust', { directory: '{{root}}/wt-trust' }, { keep: { trustDigest: 'digest' } }),
    ],
    query: { directory: '{{root}}/wt-trust' },
    body: { digest: '{{trustDigest}}', decision: 'skip' },
  },
  'GET /api/git/worktrees/submodule-work': { repo: 'wt_sub', query: { directory: '{{root}}/wt-sub' } },
};

export { scenes };
