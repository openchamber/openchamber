import type { Canon, Scene } from './types.ts';
import { repoSteps } from './git/steps.ts';
import { BASE_FIRST, BASE_SECOND, BASE_THIRD, BASE_TOPIC, PATCH_FIRST, PROFILE_DEL, PROFILE_EDIT, STASH } from './git/write-shared.ts';
import { writeStagingScenes } from './git/write-staging.ts';
import { writeBranchesScenes } from './git/write-branches.ts';
import { writeMergeScenes } from './git/write-merge.ts';
import { writeStashScenes } from './git/write-stash.ts';
import { writeChangeIdScenes } from './git/write-change-id.ts';
import { writeIntegrateScenes } from './git/write-integrate.ts';
import { writeIdentitiesScenes } from './git/write-identities.ts';

const { post, sh } = repoSteps('{{repo}}');

const scenes: Scene[] = [
  ...writeStagingScenes,
  ...writeBranchesScenes,
  ...writeMergeScenes,
  ...writeStashScenes,
  ...writeChangeIdScenes,
  ...writeIntegrateScenes,
  ...writeIdentitiesScenes,
];

export const canon: Canon = {
  'POST /api/git/stage': { repo: 'write_changes', body: { path: 'unstaged.txt' } },
  'POST /api/git/unstage': { repo: 'write_changes', body: { path: 'staged.txt' } },
  'POST /api/git/apply-hunk': { repo: 'write_changes', body: { path: 'lines.txt', patch: PATCH_FIRST, action: 'stage' } },
  'POST /api/git/revert': { repo: 'write_changes', body: { path: 'unstaged.txt', scope: 'all' } },
  'POST /api/git/commit': { repo: 'write_changes', body: { message: 'canon commit', addAll: true } },
  'POST /api/git/change-id': { repo: 'write_base', body: { expectedHead: BASE_THIRD } },
  'POST /api/git/branches': { repo: 'write_base', body: { name: 'canon-branch' } },
  'DELETE /api/git/branches': { repo: 'write_base', body: { branch: 'feature' } },
  'PUT /api/git/branches/rename': { repo: 'write_base', body: { oldName: 'feature', newName: 'renamed' } },
  'POST /api/git/checkout': { repo: 'write_base', body: { branch: 'feature' } },
  'POST /api/git/checkout-commit': { repo: 'write_base', body: { hash: BASE_FIRST } },
  'POST /api/git/cherry-pick': { repo: 'write_base', body: { hash: BASE_TOPIC } },
  'POST /api/git/revert-commit': { repo: 'write_base', body: { hash: BASE_THIRD } },
  'POST /api/git/reset-to-commit': { repo: 'write_base', body: { hash: BASE_SECOND, mode: 'soft' } },
  'POST /api/git/merge': { repo: 'write_base', body: { branch: 'topic' } },
  'POST /api/git/merge/abort': {
    repo: 'write_conflict', before: [sh('git merge feature >/dev/null 2>&1 || true')], body: {},
  },
  'POST /api/git/merge/continue': {
    repo: 'write_conflict',
    before: [sh('git merge feature >/dev/null 2>&1 || true'), sh('printf "resolved\\n" > conflict.txt && git add conflict.txt')],
    body: {},
  },
  'POST /api/git/rebase': { repo: 'write_base', body: { onto: 'topic' } },
  'POST /api/git/rebase/abort': {
    repo: 'write_conflict', before: [sh('git checkout -q feature && git rebase main >/dev/null 2>&1 || true')], body: {},
  },
  'POST /api/git/rebase/continue': {
    repo: 'write_conflict',
    before: [sh('git checkout -q feature && git rebase main >/dev/null 2>&1 || true'), sh('printf "resolved\\n" > conflict.txt && git add conflict.txt')],
    body: {},
  },
  'POST /api/git/stash': { repo: 'write_base', body: { message: 'canon stash' } },
  'POST /api/git/stash/apply': { repo: 'write_stash', body: {} },
  'POST /api/git/stash/pop': { repo: 'write_stash', body: { ref: STASH } },
  'POST /api/git/stash/drop': { repo: 'write_stash', body: { ref: STASH } },
  'POST /api/git/integrate/plan': { repo: 'write_base', body: { repoRoot: '{{repo}}', sourceBranch: 'topic', targetBranch: 'main' } },
  'POST /api/git/integrate/conflicts': { repo: 'write_base', body: { directory: '{{repo}}' } },
  'POST /api/git/integrate/conflict-details': { repo: 'write_base', body: { tempWorktreePath: '{{repo}}' } },
  'POST /api/git/integrate/cherry-pick-status': { repo: 'write_base', body: { tempWorktreePath: '{{repo}}' } },
  'POST /api/git/integrate/run': {
    repo: 'write_base',
    body: { plan: { repoRoot: '{{repo}}', sourceBranch: 'topic', targetBranch: 'main', commits: [BASE_TOPIC] } },
  },
  'POST /api/git/integrate/abort': {
    repo: 'write_base', body: { state: { repoRoot: '{{repo}}', tempWorktreePath: '{{repo}}', revision: 1 } },
  },
  'POST /api/git/integrate/continue': {
    repo: 'write_base', body: { state: { repoRoot: '{{repo}}', tempWorktreePath: '{{repo}}', revision: 1 } },
  },
  'GET /api/git/identities': { repo: 'write_base' },
  'POST /api/git/identities': { repo: 'write_base', body: PROFILE_EDIT },
  'PUT /api/git/identities/{}': {
    repo: 'write_base',
    before: [post('/api/git/identities', PROFILE_EDIT)],
    body: { id: 'canon-edit', name: 'Edited', userName: 'Canon Edited', userEmail: 'edited@example.test' },
  },
  'DELETE /api/git/identities/{}': {
    repo: 'write_base',
    before: [post('/api/git/identities', PROFILE_DEL)],
  },
  'GET /api/git/global-identity': { repo: 'write_base' },
  'GET /api/git/current-identity': { repo: 'write_base' },
  'GET /api/git/has-local-identity': { repo: 'write_base' },
  'POST /api/git/set-identity': { repo: 'write_base', body: { profileId: 'global' } },
  'DELETE /api/git/remotes': { repo: 'write_remotes', body: { remote: 'mirror' } },
};

export { scenes };
