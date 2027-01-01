import type { Canon, Json, Scene, Step } from './types.ts';

const get = (path: string, query: Record<string, string> = {}, extra: Partial<Step> = {}): Step => ({
  method: 'GET', path, query: { directory: '{{repo}}', ...query }, ...extra,
});
const post = (path: string, body: Json, query: Record<string, string> = {}, extra: Partial<Step> = {}): Step => ({
  method: 'POST', path, query: { directory: '{{repo}}', ...query }, body, ...extra,
});
const put = (path: string, body: Json, query: Record<string, string> = {}, extra: Partial<Step> = {}): Step => ({
  method: 'PUT', path, query: { directory: '{{repo}}', ...query }, body, ...extra,
});
const del = (path: string, body: Json, query: Record<string, string> = {}, extra: Partial<Step> = {}): Step => ({
  method: 'DELETE', path, query: { directory: '{{repo}}', ...query }, body, ...extra,
});
const sh = (command: string, extra: Partial<Step> = {}): Step => ({ sh: command, ...extra });

// Deterministic commits of write_base.
const BASE_FIRST = 'ef7d7829a4de633432810f8dcc3f2a72c11318d7';
const BASE_SECOND = '4d864a0c84f70459610de0734e50327593db65a6';
const BASE_THIRD = '2a9fe449d6256480427f55f20950241844e02d9c';
const BASE_TOPIC = '7277ab1401164964c85d7d8eda1b42e781dc210a';
const CHANGES_BASE = 'bb890c54fd41c44c1e3ab54ada0dc8549aa0bd04';
// Deterministic commits of write_conflict.
const CONFLICT_FEATURE = 'e9de0e54fb83e6958ffe433b51109ab955e3424e';
// Deterministic commits of write_integrate.
const INTEGRATE_CLEAN = '9a40415cbdf06615d8b817acffabcabca20ca722';
const INTEGRATE_TASK_ONE = '0a5f9a4fbd46b4c53d5cb8fab25338dffedf3866';
const INTEGRATE_TASK_TWO = 'b3a06ba5880f4edd7df40e613806701aac04623f';
// Deterministic stashes and their commits.
const STASH = '289176bccaabdc7b8ca86864393a28e868581c6a';
const STASH_TWO_FIRST = 'ebc7319a17066b97ff42e40d9b0de42012f0a9e8';
const STASH_TWO_SECOND = 'd770452492d3347e4a592f010e67c9bdb387b286';
const STASH_CONFLICT = '34c661ce86f39e0c452202f47580f24a669e3dd5';
const MISSING_HASH = 'ffffffffffffffffffffffffffffffffffffffff';

const PATCH_FIRST = `diff --git a/lines.txt b/lines.txt
index b4b87771a5dcaad1d6a1cf6fde67e456f48a014e..0ad48e25975e68a7047d9272039d67c3babf1908 100644
--- a/lines.txt
+++ b/lines.txt
@@ -1,5 +1,5 @@
 line0
-line1
+FIRST
 line2
 line3
 line4
`;
const PATCH_OTHER = PATCH_FIRST.replace('+FIRST', '+OTHER');
const PATCH_NO_HUNK = `diff --git a/lines.txt b/lines.txt
--- a/lines.txt
+++ b/lines.txt
`;
const PROFILE = { id: 'author-one', name: 'Work', userName: 'Author One', userEmail: 'author@example.test' };
const PROFILE_EDIT = { id: 'canon-edit', name: 'Canon', userName: 'Canon User', userEmail: 'canon@example.test' };
const PROFILE_DEL = { id: 'canon-del', name: 'Delete', userName: 'Delete Me', userEmail: 'delete@example.test' };

const scenes: Scene[] = [
  {
    id: 'write_stage_commit_log_reset',
    repo: 'write_changes',
    steps: [
      get('/api/git/status'),
      post('/api/git/stage', { path: 'unstaged.txt' }),
      get('/api/git/status'),
      post('/api/git/stage', { paths: ['name with spaces.txt', 'кирилиця.txt', 'новий файл.txt'] }),
      get('/api/git/status'),
      post('/api/git/unstage', { path: 'unstaged.txt' }),
      post('/api/git/unstage', { paths: ['staged.txt'] }),
      get('/api/git/status'),
      post('/api/git/commit', { message: 'everything\n\nwith a body', addAll: true }),
      get('/api/git/status'),
      get('/api/git/log', { maxCount: '3' }),
      post('/api/git/reset-to-commit', { hash: CHANGES_BASE, mode: 'soft' }),
      get('/api/git/status'),
      post('/api/git/reset-to-commit', { hash: CHANGES_BASE, mode: 'hard' }),
      post('/api/git/reset-to-commit', { hash: CHANGES_BASE, mode: 'hard', force: true }),
      get('/api/git/status'),
      get('/api/git/log', { maxCount: '3' }),
    ],
  },
  {
    id: 'write_reset_modes',
    repo: 'write_base',
    steps: [
      post('/api/git/reset-to-commit', { hash: BASE_FIRST, mode: 'soft' }),
      get('/api/git/status'),
      post('/api/git/reset-to-commit', { hash: BASE_SECOND, mode: 'mixed' }),
      get('/api/git/status'),
      post('/api/git/reset-to-commit', { hash: BASE_SECOND, mode: 'hard' }),
      post('/api/git/reset-to-commit', { hash: BASE_SECOND, mode: 'hard', force: true }),
      get('/api/git/status'),
      post('/api/git/reset-to-commit', { hash: 'HEAD~2', mode: 'soft' }),
      post('/api/git/reset-to-commit', { hash: BASE_THIRD, mode: 'bad' }),
      post('/api/git/reset-to-commit', { mode: 'soft' }),
      { method: 'POST', path: '/api/git/reset-to-commit', body: { hash: BASE_THIRD, mode: 'soft' } },
    ],
  },
  {
    id: 'write_stage_unstage_errors',
    repo: 'write_changes',
    steps: [
      post('/api/git/stage', {}),
      post('/api/git/stage', { path: '' }),
      post('/api/git/stage', { paths: ['', null] }),
      post('/api/git/stage', { path: 'missing.txt' }),
      post('/api/git/stage', { path: '../outside.txt' }),
      post('/api/git/stage', { path: '  ' }),
      post('/api/git/unstage', {}),
      post('/api/git/unstage', { paths: [] }),
      post('/api/git/unstage', { path: 'missing.txt' }),
      { method: 'POST', path: '/api/git/stage', body: { path: 'unstaged.txt' } },
      { method: 'POST', path: '/api/git/unstage', body: { path: 'staged.txt' } },
    ],
  },
  {
    id: 'write_commit_forms',
    repo: 'write_changes',
    steps: [
      post('/api/git/commit', { message: 'staged only' }),
      get('/api/git/status'),
      get('/api/git/log', { maxCount: '2' }),
      post('/api/git/commit', { message: 'with files', files: ['both.txt', 'unstaged.txt'] }),
      get('/api/git/status'),
      sh('printf "one\\n" > s1.txt && printf "two\\n" > s2.txt && git add s1.txt s2.txt && printf "one more\\n" > s1.txt'),
      post('/api/git/commit', { message: 'subset', files: ['s1.txt'], stageFiles: ['s1.txt'] }),
      get('/api/git/status'),
      get('/api/git/log', { maxCount: '2' }),
      post('/api/git/commit', { message: 'empty files', files: [], addAll: false }),
      post('/api/git/commit', {}),
      post('/api/git/commit', { message: '' }),
      post('/api/git/commit', { message: 'no selected', files: ['missing.txt'] }),
      { method: 'POST', path: '/api/git/commit', body: { message: 'no body?' } },
      { method: 'POST', path: '/api/git/commit', query: { directory: '{{repo}}' }, body: null },
      { method: 'POST', path: '/api/git/commit', body: { message: 'no directory' } },
    ],
  },
  {
    id: 'write_commit_empty',
    repo: 'write_base',
    steps: [
      post('/api/git/commit', { message: 'nothing to commit' }),
      get('/api/git/status'),
    ],
  },
  {
    id: 'write_commit_no_identity',
    repo: 'write_noident',
    steps: [
      sh('rm -f /p/home/.gitconfig'),
      get('/api/git/has-local-identity'),
      get('/api/git/current-identity'),
      post('/api/git/commit', { message: 'no author', addAll: true }),
      get('/api/git/status'),
    ],
  },
  {
    id: 'write_commit_hooks',
    repo: 'write_base',
    steps: [
      sh('printf "#!/bin/sh\\necho hook stopped commit >&2\\nexit 1\\n" > .git/hooks/pre-commit && chmod +x .git/hooks/pre-commit && printf "hook change\\n" >> README.md'),
      post('/api/git/commit', { message: 'blocked by pre-commit', addAll: true }),
      get('/api/git/status'),
      sh('rm -f .git/hooks/pre-commit && printf "#!/bin/sh\\necho bad message >&2\\nexit 1\\n" > .git/hooks/commit-msg && chmod +x .git/hooks/commit-msg'),
      post('/api/git/commit', { message: 'blocked by commit-msg' }),
      get('/api/git/status'),
      sh('rm -f .git/hooks/commit-msg'),
      post('/api/git/commit', { message: 'now allowed' }),
      get('/api/git/log', { maxCount: '1' }),
    ],
  },
  {
    id: 'write_apply_hunk_stage',
    repo: 'write_changes',
    steps: [
      get('/api/git/diff', { path: 'lines.txt' }),
      post('/api/git/apply-hunk', { path: 'lines.txt', patch: PATCH_FIRST, action: 'stage' }),
      post('/api/git/apply-hunk', { path: 'lines.txt', patch: PATCH_FIRST, action: 'stage' }),
      get('/api/git/status'),
      get('/api/git/diff', { path: 'lines.txt' }),
      get('/api/git/diff', { path: 'lines.txt', staged: 'true' }),
    ],
  },
  {
    id: 'write_apply_hunk_discard',
    repo: 'write_changes',
    steps: [
      post('/api/git/apply-hunk', { path: 'lines.txt', patch: PATCH_FIRST, action: 'discard' }),
      post('/api/git/apply-hunk', { path: 'lines.txt', patch: PATCH_FIRST, action: 'discard' }),
      get('/api/git/status'),
      get('/api/git/diff', { path: 'lines.txt' }),
    ],
  },
  {
    id: 'write_apply_hunk_unstage',
    repo: 'write_changes',
    steps: [
      sh('git add lines.txt'),
      get('/api/git/diff', { path: 'lines.txt', staged: 'true' }),
      post('/api/git/apply-hunk', { path: 'lines.txt', patch: PATCH_FIRST, action: 'unstage' }),
      get('/api/git/status'),
      get('/api/git/diff', { path: 'lines.txt', staged: 'true' }),
      get('/api/git/diff', { path: 'lines.txt' }),
    ],
  },
  {
    id: 'write_apply_hunk_errors',
    repo: 'write_changes',
    steps: [
      post('/api/git/apply-hunk', { path: 'lines.txt', patch: PATCH_FIRST, action: 'bogus' }),
      post('/api/git/apply-hunk', { path: 'lines.txt', action: 'stage' }),
      post('/api/git/apply-hunk', { path: 'lines.txt', patch: '   ', action: 'stage' }),
      post('/api/git/apply-hunk', { patch: PATCH_FIRST, action: 'stage' }),
      post('/api/git/apply-hunk', { path: 'lines.txt', patch: PATCH_NO_HUNK, action: 'stage' }),
      post('/api/git/apply-hunk', { path: 'unstaged.txt', patch: PATCH_FIRST, action: 'stage' }),
      post('/api/git/apply-hunk', { path: 'lines.txt', patch: PATCH_OTHER, action: 'stage' }),
      { method: 'POST', path: '/api/git/apply-hunk', body: { path: 'lines.txt', patch: PATCH_FIRST, action: 'stage' } },
    ],
  },
  {
    id: 'write_apply_hunk_conflict',
    repo: 'write_conflict',
    steps: [
      sh('git merge feature >/dev/null 2>&1 || true'),
      post('/api/git/apply-hunk', { path: 'conflict.txt', patch: PATCH_FIRST, action: 'stage' }),
      get('/api/git/status'),
    ],
  },
  {
    id: 'write_revert_scopes',
    repo: 'write_changes',
    steps: [
      post('/api/git/revert', { path: 'unstaged.txt', scope: 'all' }),
      post('/api/git/revert', { path: 'both.txt', scope: 'all' }),
      post('/api/git/revert', { path: 'deleted.txt', scope: 'all' }),
      post('/api/git/revert', { path: 'новий файл.txt' }),
      sh('mkdir -p newdir && printf "x\\n" > newdir/a.txt'),
      post('/api/git/revert', { path: 'newdir' }),
      post('/api/git/revert', { path: 'missing.txt' }),
      post('/api/git/revert', { path: 'staged.txt', scope: 'bogus' }),
      get('/api/git/status'),
    ],
  },
  {
    id: 'write_revert_working',
    repo: 'write_changes',
    steps: [
      post('/api/git/revert', { path: 'both.txt', scope: 'working' }),
      post('/api/git/revert', { path: 'staged.txt', scope: 'working' }),
      post('/api/git/revert', { path: 'unstaged.txt', scope: 'unstaged' }),
      get('/api/git/status'),
      get('/api/git/diff', { path: 'both.txt' }),
      get('/api/git/diff', { path: 'both.txt', staged: 'true' }),
    ],
  },
  {
    id: 'write_revert_conflict',
    repo: 'write_conflict',
    steps: [
      sh('git merge feature >/dev/null 2>&1 || true'),
      get('/api/git/status'),
      post('/api/git/revert', { path: 'conflict.txt', scope: 'unstaged' }),
      get('/api/git/status'),
      get('/api/git/conflict-details'),
      sh('git merge --abort && git merge feature >/dev/null 2>&1 || true'),
      post('/api/git/revert', { path: 'conflict.txt', scope: 'all' }),
      get('/api/git/status'),
    ],
  },
  {
    id: 'write_revert_errors',
    repo: 'write_changes',
    steps: [
      post('/api/git/revert', {}),
      post('/api/git/revert', { path: 123 }),
      { method: 'POST', path: '/api/git/revert', body: { path: 'unstaged.txt' } },
    ],
  },
  {
    id: 'write_branches',
    repo: 'write_base',
    steps: [
      get('/api/git/branches'),
      post('/api/git/branches', { name: 'new-branch' }),
      get('/api/git/branches'),
      post('/api/git/branches', { name: 'from-first', startPoint: BASE_FIRST }),
      get('/api/git/branches'),
      post('/api/git/branches', { name: 'new-branch' }),
      post('/api/git/branches', { name: 'bad name' }),
      post('/api/git/branches', { name: 'a..b' }),
      post('/api/git/branches', { name: 'start-bad', startPoint: 'no-such-ref' }),
      post('/api/git/branches', { name: 'start-null', startPoint: null }),
      post('/api/git/branches', {}),
      post('/api/git/branches', { name: 123 }),
      { method: 'POST', path: '/api/git/branches', body: { name: 'no-dir' } },
      get('/api/git/branches'),
    ],
  },
  {
    id: 'write_branch_delete',
    repo: 'write_base',
    steps: [
      del('/api/git/branches', { branch: 'topic' }),
      get('/api/git/branches'),
      del('/api/git/branches', { branch: 'topic', force: true }),
      get('/api/git/branches'),
      del('/api/git/branches', { branch: 'topic', force: true }),
      del('/api/git/branches', { branch: 'feature' }),
      sh('git branch nested/topic'),
      del('/api/git/branches', { branch: 'refs/heads/nested/topic' }),
      del('/api/git/branches', { branch: '-D', force: true }),
      del('/api/git/branches', { branch: '--all', force: true }),
      del('/api/git/branches', { branch: 'bad name', force: true }),
      del('/api/git/branches', { branch: 'a..b', force: true }),
      del('/api/git/branches', { branch: 'main' }),
      del('/api/git/branches', {}),
      del('/api/git/branches', { branch: 123 }),
      { method: 'DELETE', path: '/api/git/branches', body: { branch: 'feature' } },
      get('/api/git/branches'),
    ],
  },
  {
    id: 'write_branch_rename',
    repo: 'write_base',
    steps: [
      put('/api/git/branches/rename', { oldName: 'feature', newName: 'feature2' }),
      get('/api/git/branches'),
      put('/api/git/branches/rename', { oldName: 'feature2', newName: 'topic' }),
      put('/api/git/branches/rename', { oldName: 'missing', newName: 'other' }),
      put('/api/git/branches/rename', { oldName: 'topic', newName: 'topic' }),
      put('/api/git/branches/rename', { oldName: 'topic', newName: 'bad name' }),
      put('/api/git/branches/rename', { oldName: 'main', newName: 'trunk' }),
      get('/api/git/branches'),
      put('/api/git/branches/rename', {}),
      put('/api/git/branches/rename', { oldName: 'topic' }),
      { method: 'PUT', path: '/api/git/branches/rename', body: { oldName: 'topic', newName: 'other' } },
    ],
  },
  {
    id: 'write_branch_worktrees',
    repo: 'worktrees',
    steps: [
      get('/api/git/branches'),
      del('/api/git/branches', { branch: 'feature' }),
      del('/api/git/branches', { branch: 'feature', force: true }),
      del('/api/git/branches', { branch: 'fix' }),
      get('/api/git/branches'),
      put('/api/git/branches/rename', { oldName: 'main', newName: 'feature' }),
      put('/api/git/branches/rename', { oldName: 'feature', newName: 'main' }),
      put('/api/git/branches/rename', { oldName: 'main', newName: 'main2' }),
      put('/api/git/branches/rename', { oldName: 'feature', newName: 'next-name' }),
      get('/api/git/branches'),
    ],
  },
  {
    id: 'write_checkout',
    repo: 'write_base',
    steps: [
      post('/api/git/checkout', { branch: 'feature' }),
      get('/api/git/branches'),
      post('/api/git/checkout', { branch: 'main' }),
      post('/api/git/checkout', { branch: 'main' }),
      sh('git push -q origin HEAD:refs/heads/remote-only'),
      post('/api/git/checkout', { branch: 'remotes/origin/remote-only' }),
      get('/api/git/branches'),
      post('/api/git/checkout', { branch: 'origin/feature' }),
      get('/api/git/status'),
      post('/api/git/checkout', { branch: 'nonexistent' }),
      post('/api/git/checkout', { branch: '-D' }),
      post('/api/git/checkout', { branch: 'remotes/origin/never-pushed' }),
      post('/api/git/checkout', {}),
      post('/api/git/checkout', { branch: 123 }),
      { method: 'POST', path: '/api/git/checkout', body: { branch: 'feature' } },
    ],
  },
  {
    id: 'write_checkout_dirty',
    repo: 'write_base',
    steps: [
      sh('printf "local edit\\n" > README.md'),
      post('/api/git/checkout', { branch: 'feature' }),
      get('/api/git/status'),
    ],
  },
  {
    id: 'write_checkout_commit',
    repo: 'write_base',
    steps: [
      post('/api/git/checkout-commit', { hash: BASE_FIRST }),
      get('/api/git/status'),
      get('/api/git/branches'),
      post('/api/git/checkout', { branch: 'main' }),
      post('/api/git/checkout-commit', { hash: 'zzzzzzz' }),
      post('/api/git/checkout-commit', { hash: '123456' }),
      post('/api/git/checkout-commit', { hash: MISSING_HASH }),
      post('/api/git/checkout-commit', {}),
      { method: 'POST', path: '/api/git/checkout-commit', body: { hash: BASE_FIRST } },
    ],
  },
  {
    id: 'write_cherry_revert',
    repo: 'write_base',
    steps: [
      post('/api/git/cherry-pick', { hash: BASE_TOPIC }),
      get('/api/git/status'),
      get('/api/git/log', { maxCount: '2' }),
      post('/api/git/cherry-pick', { hash: 'bad' }),
      post('/api/git/cherry-pick', { hash: MISSING_HASH }),
      post('/api/git/cherry-pick', {}),
      post('/api/git/revert-commit', { hash: BASE_THIRD }),
      get('/api/git/status'),
      post('/api/git/commit', { message: 'revert third' }),
      get('/api/git/log', { maxCount: '2' }),
      post('/api/git/revert-commit', { hash: 'bad' }),
      post('/api/git/revert-commit', { hash: MISSING_HASH }),
      post('/api/git/revert-commit', {}),
      { method: 'POST', path: '/api/git/cherry-pick', body: { hash: BASE_TOPIC } },
      { method: 'POST', path: '/api/git/revert-commit', body: { hash: BASE_THIRD } },
    ],
  },
  {
    id: 'write_conflict_ops',
    repo: 'write_conflict',
    steps: [
      post('/api/git/cherry-pick', { hash: CONFLICT_FEATURE }),
      get('/api/git/status'),
      get('/api/git/conflict-details'),
      sh('git cherry-pick --abort'),
      get('/api/git/status'),
      post('/api/git/revert-commit', { hash: CONFLICT_FEATURE }),
      get('/api/git/status'),
      get('/api/git/conflict-details'),
      sh('git revert --abort'),
      get('/api/git/status'),
    ],
  },
  {
    id: 'write_merge_abort',
    repo: 'write_conflict',
    steps: [
      post('/api/git/merge', { branch: 'feature' }),
      get('/api/git/status'),
      get('/api/git/conflict-details'),
      post('/api/git/merge/continue', {}),
      get('/api/git/conflict-details'),
      post('/api/git/merge/abort', {}),
      get('/api/git/status'),
      get('/api/git/conflict-details'),
      post('/api/git/merge/abort', {}),
    ],
  },
  {
    id: 'write_merge_continue',
    repo: 'write_conflict',
    steps: [
      post('/api/git/merge', { branch: 'feature' }),
      sh('printf "resolved\\n" > conflict.txt && git add conflict.txt'),
      get('/api/git/status'),
      post('/api/git/merge/continue', {}),
      get('/api/git/status'),
      get('/api/git/log', { maxCount: '2' }),
      post('/api/git/merge/continue', {}),
    ],
  },
  {
    id: 'write_merge_text',
    repo: 'write_base',
    steps: [
      post('/api/git/merge', { branch: 'topic' }),
      get('/api/git/status'),
      get('/api/git/log', { maxCount: '3' }),
      post('/api/git/merge', { branch: 'feature' }),
      post('/api/git/merge', {}),
      post('/api/git/merge', { branch: 'no-such' }),
      { method: 'POST', path: '/api/git/merge', body: { branch: 'topic' } },
      { method: 'POST', path: '/api/git/merge/continue', body: {} },
      { method: 'POST', path: '/api/git/merge/abort', body: {} },
    ],
  },
  {
    id: 'write_rebase_abort',
    repo: 'write_conflict',
    steps: [
      sh('git checkout -q feature'),
      post('/api/git/rebase', { onto: 'main' }),
      get('/api/git/status'),
      get('/api/git/conflict-details'),
      post('/api/git/rebase/continue', {}),
      post('/api/git/rebase/abort', {}),
      get('/api/git/status'),
      post('/api/git/rebase/abort', {}),
    ],
  },
  {
    id: 'write_rebase_continue',
    repo: 'write_conflict',
    steps: [
      sh('git checkout -q feature'),
      post('/api/git/rebase', { onto: 'main' }),
      sh('printf "resolved\\n" > conflict.txt && git add conflict.txt'),
      post('/api/git/rebase/continue', {}),
      get('/api/git/status'),
      get('/api/git/log', { maxCount: '3' }),
      post('/api/git/rebase/continue', {}),
    ],
  },
  {
    id: 'write_rebase_text',
    repo: 'write_base',
    steps: [
      post('/api/git/rebase', { onto: 'topic' }),
      get('/api/git/status'),
      get('/api/git/log', { maxCount: '4' }),
      post('/api/git/rebase', { onto: 'HEAD' }),
      post('/api/git/rebase', {}),
      post('/api/git/rebase', { onto: 'no-such' }),
      { method: 'POST', path: '/api/git/rebase', body: { onto: 'topic' } },
      { method: 'POST', path: '/api/git/rebase/abort', body: {} },
      { method: 'POST', path: '/api/git/rebase/continue', body: {} },
    ],
  },
  {
    id: 'write_stash_push',
    repo: 'write_changes',
    steps: [
      post('/api/git/stash', { message: 'work in progress' }),
      get('/api/git/status'),
      get('/api/git/stashes'),
      post('/api/git/stash', { message: 'again' }),
      get('/api/git/stashes'),
      sh('printf "one\\n" > unstaged.txt && printf "two\\n" > staged.txt && git add staged.txt'),
      post('/api/git/stash', { message: 'paths', paths: ['unstaged.txt'] }),
      get('/api/git/status'),
      post('/api/git/stash', { message: 'bad path', paths: ['missing.txt'] }),
      { method: 'POST', path: '/api/git/stash', body: { message: 'no dir' } },
    ],
  },
  {
    id: 'write_stash_apply',
    repo: 'write_stash',
    steps: [
      post('/api/git/stash/apply', { ref: STASH }),
      get('/api/git/status'),
      get('/api/git/stashes'),
      sh('git checkout -- a.txt'),
      post('/api/git/stash/apply', {}),
      get('/api/git/status'),
      get('/api/git/stashes'),
      post('/api/git/stash/apply', { ref: 'bad' }),
      post('/api/git/stash/apply', { ref: MISSING_HASH }),
      { method: 'POST', path: '/api/git/stash/apply', body: {} },
    ],
  },
  {
    id: 'write_stash_pop_drop',
    repo: 'write_stash',
    steps: [
      post('/api/git/stash/pop', { ref: MISSING_HASH }),
      post('/api/git/stash/drop', { ref: 'bad' }),
      post('/api/git/stash/drop', { ref: MISSING_HASH }),
      post('/api/git/stash/pop', { ref: STASH }),
      get('/api/git/status'),
      get('/api/git/stashes'),
      post('/api/git/stash/pop', { ref: STASH }),
    ],
  },
  {
    id: 'write_stash_drop_item',
    repo: 'write_stash',
    steps: [
      post('/api/git/stash/drop', { ref: STASH }),
      get('/api/git/stashes'),
      post('/api/git/stash/drop', { ref: STASH }),
      { method: 'POST', path: '/api/git/stash/drop', body: { ref: STASH } },
    ],
  },
  {
    id: 'write_stash_two',
    repo: 'write_two_stashes',
    steps: [
      get('/api/git/stashes'),
      post('/api/git/stash/drop', { ref: STASH_TWO_FIRST }),
      post('/api/git/stash/pop', { ref: STASH_TWO_SECOND }),
      post('/api/git/stash/drop', { ref: 'stash@{0}' }),
      post('/api/git/stash/apply', { ref: 'stash@{1}' }),
      get('/api/git/status'),
      get('/api/git/stashes'),
    ],
  },
  {
    id: 'write_stash_conflict',
    repo: 'write_stash_conflict',
    steps: [
      post('/api/git/stash/pop', { ref: STASH_CONFLICT }),
      get('/api/git/status'),
      get('/api/git/conflict-details'),
      get('/api/git/stashes'),
      sh('printf "resolved\\n" > a.txt && git add a.txt'),
      get('/api/git/status'),
      post('/api/git/stash/drop', { ref: STASH_CONFLICT }),
      get('/api/git/stashes'),
    ],
  },
  {
    id: 'write_stash_apply_conflict',
    repo: 'write_stash_conflict',
    steps: [
      post('/api/git/stash/apply', {}),
      get('/api/git/status'),
      get('/api/git/conflict-details'),
      get('/api/git/stashes'),
    ],
  },
  {
    id: 'write_change_id',
    repo: 'write_base',
    steps: [
      post('/api/git/change-id', { expectedHead: BASE_THIRD }, {}, { keep: { head: 'sha' } }),
      get('/api/git/log', { maxCount: '1' }),
      post('/api/git/change-id', { expectedHead: '{{head}}' }),
      post('/api/git/change-id', { expectedHead: MISSING_HASH }),
      post('/api/git/change-id', {}),
      post('/api/git/change-id', { expectedHead: 'abc' }),
      { method: 'POST', path: '/api/git/change-id', body: { expectedHead: BASE_THIRD } },
    ],
  },
  {
    id: 'write_change_id_dirty',
    repo: 'write_base',
    steps: [
      sh('printf "dirty\\n" >> README.md'),
      post('/api/git/change-id', { expectedHead: BASE_THIRD }),
      get('/api/git/status'),
    ],
  },
  {
    id: 'write_change_id_merge',
    repo: 'write_conflict',
    steps: [
      sh('git merge feature >/dev/null 2>&1 || true'),
      post('/api/git/change-id', { expectedHead: 'aeac6e4aa14eb41f5970dfb86bc7ac8d9d68dfaf' }),
      get('/api/git/status'),
    ],
  },
  {
    id: 'write_change_id_detached',
    repo: 'write_base',
    steps: [
      sh('git checkout -q --detach HEAD'),
      post('/api/git/change-id', { expectedHead: BASE_THIRD }),
    ],
  },
  {
    id: 'write_integrate_plan',
    repo: 'write_integrate',
    steps: [
      post('/api/git/integrate/plan', { repoRoot: '{{repo}}', sourceBranch: 'task', targetBranch: 'main' }),
      post('/api/git/integrate/plan', { repoRoot: '{{repo}}', sourceBranch: 'clean', targetBranch: 'main' }),
      post('/api/git/integrate/plan', { repoRoot: '{{repo}}', sourceBranch: 'HEAD', targetBranch: 'main' }),
      post('/api/git/integrate/plan', { repoRoot: '{{repo}}', sourceBranch: 'task', targetBranch: 'HEAD' }),
      post('/api/git/integrate/plan', {}),
      post('/api/git/integrate/plan', { repoRoot: '{{repo}}', targetBranch: 'main' }),
      post('/api/git/integrate/plan', { repoRoot: '{{repo}}', sourceBranch: 'task', targetBranch: '-bad' }),
      post('/api/git/integrate/plan', { repoRoot: '{{repo}}', sourceBranch: 'no-such', targetBranch: 'main' }),
    ],
  },
  {
    id: 'write_integrate_reads',
    repo: 'write_integrate',
    steps: [
      post('/api/git/integrate/conflicts', { directory: '{{repo}}' }),
      post('/api/git/integrate/conflict-details', { tempWorktreePath: '{{repo}}' }),
      post('/api/git/integrate/cherry-pick-status', { tempWorktreePath: '{{repo}}' }),
      post('/api/git/integrate/conflicts', {}),
      post('/api/git/integrate/conflict-details', {}),
      post('/api/git/integrate/cherry-pick-status', {}),
      post('/api/git/integrate/conflicts', { directory: '{{repo}}/missing' }),
      post('/api/git/integrate/conflict-details', { tempWorktreePath: '{{repo}}/missing' }),
      post('/api/git/integrate/cherry-pick-status', { tempWorktreePath: '{{repo}}/missing' }),
    ],
  },
  {
    id: 'write_integrate_clean',
    repo: 'write_integrate',
    steps: [
      post('/api/git/integrate/plan', { repoRoot: '{{repo}}', sourceBranch: 'clean', targetBranch: 'main' }),
      post('/api/git/integrate/run', {
        plan: { repoRoot: '{{repo}}', sourceBranch: 'clean', targetBranch: 'main', commits: [INTEGRATE_CLEAN] },
      }),
      get('/api/git/status'),
      get('/api/git/log', { maxCount: '2' }),
      post('/api/git/integrate/run', {
        plan: { repoRoot: '{{repo}}', sourceBranch: 'clean', targetBranch: 'main', commits: [] },
      }),
      post('/api/git/integrate/run', { plan: {} }),
      post('/api/git/integrate/run', {}),
      post('/api/git/integrate/run', {
        plan: { repoRoot: '{{repo}}', sourceBranch: 'clean', targetBranch: 'main', commits: ['xyz'] },
      }),
      post('/api/git/integrate/run', {
        plan: { repoRoot: '{{repo}}', sourceBranch: '-x', targetBranch: 'main', commits: [] },
      }),
      post('/api/git/integrate/run', {
        plan: { repoRoot: '{{repo}}', sourceBranch: 'clean', targetBranch: 'missing', commits: [] },
      }),
    ],
  },
  {
    id: 'write_integrate_conflict',
    repo: 'write_integrate',
    steps: [
      post('/api/git/integrate/run', {
        plan: { repoRoot: '{{repo}}', sourceBranch: 'task', targetBranch: 'main', commits: [INTEGRATE_TASK_ONE, INTEGRATE_TASK_TWO] },
      }, {}, { keep: { temp: 'state.tempWorktreePath' } }),
      post('/api/git/integrate/run', {
        plan: { repoRoot: '{{repo}}', sourceBranch: 'task', targetBranch: 'main', commits: [INTEGRATE_TASK_ONE, INTEGRATE_TASK_TWO] },
      }),
      post('/api/git/integrate/conflicts', { directory: '{{repo}}' }),
      post('/api/git/integrate/conflict-details', { tempWorktreePath: '{{temp}}' }),
      post('/api/git/integrate/cherry-pick-status', { tempWorktreePath: '{{temp}}' }),
      post('/api/git/integrate/continue', { state: { repoRoot: '{{repo}}', tempWorktreePath: '{{temp}}', revision: 1 } }),
      post('/api/git/integrate/continue', { state: { repoRoot: '{{repo}}', tempWorktreePath: '{{temp}}', revision: 1 } }),
      sh('printf "resolved\\n" > "{{temp}}/shared.txt" && git -C "{{temp}}" add shared.txt'),
      post('/api/git/integrate/continue', { state: { repoRoot: '{{repo}}', tempWorktreePath: '{{temp}}', revision: 2 } }),
      get('/api/git/status'),
      get('/api/git/log', { maxCount: '4' }),
      post('/api/git/integrate/conflicts', { directory: '{{repo}}' }),
    ],
  },
  {
    id: 'write_integrate_two',
    repo: 'write_integrate',
    steps: [
      sh('git branch other main && git branch third main'),
      post('/api/git/integrate/run', {
        plan: { repoRoot: '{{repo}}', sourceBranch: 'task', targetBranch: 'main', commits: [INTEGRATE_TASK_ONE, INTEGRATE_TASK_TWO] },
      }, {}, { keep: { temp: 'state.tempWorktreePath' } }),
      post('/api/git/integrate/run', {
        plan: { repoRoot: '{{repo}}', sourceBranch: 'task', targetBranch: 'other', commits: [INTEGRATE_TASK_ONE, INTEGRATE_TASK_TWO] },
      }, {}, { keep: { second: 'state.tempWorktreePath' } }),
      post('/api/git/integrate/run', {
        plan: { repoRoot: '{{repo}}', sourceBranch: 'clean', targetBranch: 'third', commits: [INTEGRATE_CLEAN] },
      }),
      // A list of both would come in the order of their random folder names.
      post('/api/git/integrate/abort', { state: { repoRoot: '{{repo}}', tempWorktreePath: '{{temp}}', revision: 1 } }),
      // Two folders with random names have no fixed order, so only one stays.
      sh('git worktree remove --force "{{temp}}"; printf "resolved\\n" > "{{second}}/shared.txt" && git -C "{{second}}" add shared.txt'),
      post('/api/git/integrate/continue', { state: { repoRoot: '{{repo}}', tempWorktreePath: '{{second}}', revision: 1 } }),
      get('/api/git/branches'),
    ],
  },
  {
    id: 'write_integrate_abort',
    repo: 'write_integrate',
    steps: [
      post('/api/git/integrate/run', {
        plan: { repoRoot: '{{repo}}', sourceBranch: 'task', targetBranch: 'main', commits: [INTEGRATE_TASK_ONE, INTEGRATE_TASK_TWO] },
      }, {}, { keep: { temp: 'state.tempWorktreePath' } }),
      post('/api/git/integrate/conflicts', { directory: '{{repo}}' }),
      post('/api/git/integrate/abort', { state: { repoRoot: '{{repo}}', tempWorktreePath: '{{temp}}', revision: 1 } }),
      post('/api/git/integrate/conflicts', { directory: '{{repo}}' }),
      get('/api/git/status'),
      get('/api/git/log', { maxCount: '2' }),
      post('/api/git/integrate/abort', { state: { repoRoot: '{{repo}}', tempWorktreePath: '{{repo}}', revision: 1 } }),
      post('/api/git/integrate/continue', { state: { repoRoot: '{{repo}}', tempWorktreePath: '{{repo}}', revision: 1 } }),
      post('/api/git/integrate/abort', {}),
      post('/api/git/integrate/continue', {}),
    ],
  },
  {
    id: 'write_identities_crud',
    repo: 'write_base',
    steps: [
      sh('rm -f /p/data/git-identities.json'),
      get('/api/git/identities'),
      post('/api/git/identities', PROFILE),
      post('/api/git/identities', {
        id: 'author-two', name: 'Account', userName: 'Two', userEmail: 'two@example.test',
        account: { provider: 'github', instance: 'github.com', accountId: 'occred:v1:github:one:r1' }, transport: 'account',
      }),
      post('/api/git/identities', {
        id: 'author-ssh', name: 'Deploy', userName: 'Deploy', userEmail: 'deploy@example.test',
        account: { provider: 'github', instance: 'github.com', accountId: 'occred:v1:github:one:r1' },
        transport: 'ssh', sshCredentialId: 'ocgit:v1:ssh:key-one',
      }),
      post('/api/git/identities', {
        id: 'author-ext', name: 'Forge', userName: 'Forge', userEmail: 'forge@example.test',
        account: { provider: 'sourcehut', instance: 'https://forge.example.com', accountId: 'occred:v1:sourcehut:one:r1' },
        transport: 'account', color: 'blue', icon: 'briefcase', signCommits: true, signingKey: '/tmp/sign.pub',
      }),
      get('/api/git/identities'),
      post('/api/git/identities', PROFILE),
      post('/api/git/identities', { ...PROFILE, id: 'legacy', sshKey: '/client/key' }),
      post('/api/git/identities', { id: 'no-account', name: 'X', userName: 'X', userEmail: 'x@example.test', transport: 'account' }),
      post('/api/git/identities', { id: 'no-key', name: 'X', userName: 'X', userEmail: 'x@example.test', transport: 'ssh' }),
      post('/api/git/identities', { id: 'bad-transport', name: 'X', userName: 'X', userEmail: 'x@example.test', transport: 'made-up' }),
      post('/api/git/identities', { ...PROFILE, id: 'extra-field', extra: true }),
      put('/api/git/identities/author-one', {
        ...PROFILE, name: 'Work Edited', userEmail: 'edited@example.test',
        signCommits: true, signingKey: '/tmp/key.pub', color: null, icon: 'briefcase',
      }),
      get('/api/git/identities'),
      put('/api/git/identities/author-one', { ...PROFILE, id: 'other' }),
      put('/api/git/identities/missing', { ...PROFILE, id: 'missing' }),
      put('/api/git/identities/author-one', { ...PROFILE, color: 7 }),
      del('/api/git/identities/author-ssh', {}),
      del('/api/git/identities/author-ssh', {}),
      get('/api/git/identities'),
    ],
  },
  {
    id: 'write_set_identity',
    repo: 'write_base',
    steps: [
      sh('rm -f /p/data/git-identities.json /p/home/.gitconfig'),
      post('/api/git/identities', { ...PROFILE, id: 'write-set-work', name: 'Work', signCommits: true, signingKey: '/tmp/sign.pub', color: 'blue', icon: 'briefcase' }),
      get('/api/git/global-identity'),
      get('/api/git/current-identity'),
      get('/api/git/has-local-identity'),
      sh('git config --unset user.name && git config --unset user.email'),
      get('/api/git/current-identity'),
      post('/api/git/set-identity', { profileId: 'write-set-work' }),
      get('/api/git/current-identity'),
      get('/api/git/has-local-identity'),
      sh('git config --get user.name && git config --get user.email && git config --get commit.gpgsign && git config --get user.signingkey'),
      post('/api/git/set-identity', { profileId: 'global' }),
      get('/api/git/current-identity'),
      get('/api/git/has-local-identity'),
      post('/api/git/set-identity', { profileId: 'missing' }),
      post('/api/git/set-identity', {}),
      post('/api/git/set-identity', { profileId: 'write-set-work', extra: true }),
      get('/api/git/current-identity', {}, { query: {} } as Partial<Step>),
      get('/api/git/has-local-identity', {}, { query: {} } as Partial<Step>),
      post('/api/git/set-identity', { profileId: 'write-set-work' }, {}, { query: {} } as Partial<Step>),
    ],
  },
  {
    id: 'write_set_identity_global',
    repo: 'write_base',
    steps: [
      sh('rm -f /p/home/.gitconfig && git config --global user.name "Global Machine" && git config --global user.email "global@example.test"'),
      get('/api/git/global-identity'),
      get('/api/git/current-identity'),
      get('/api/git/has-local-identity'),
      sh('git config --unset user.name && git config --unset user.email'),
      get('/api/git/current-identity'),
      get('/api/git/has-local-identity'),
      post('/api/git/set-identity', { profileId: 'global' }),
      get('/api/git/current-identity'),
      get('/api/git/has-local-identity'),
      sh('rm -f /p/home/.gitconfig'),
    ],
  },
  {
    id: 'write_remotes_delete',
    repo: 'write_remotes',
    steps: [
      del('/api/git/remotes', { remote: 'mirror' }),
      del('/api/git/remotes', { remote: 'origin' }),
      del('/api/git/remotes', { remote: 'missing' }),
      del('/api/git/remotes', { remote: '   ' }),
      del('/api/git/remotes', {}),
      { method: 'DELETE', path: '/api/git/remotes', body: { remote: 'mirror' } },
      del('/api/git/remotes', { remote: 123 }),
    ],
  },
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
