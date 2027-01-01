// Gerrit: every read and write it offers, what it refuses, and what happens when it answers badly.
import { home, account, signedIn, repository, url, context, look, tip, type Answer, type Json, type Scene, type World } from '../scm/build.ts';
import { sweep, type Read, type Write } from '../scm/sweep.ts';

const head = tip, mid = '2'.repeat(40), old = '1'.repeat(40), other = 'c'.repeat(40);
const changeId = 'I0123456789012345678901234567890123456789';
const srv = `https://${home.gerrit.host}`;
type Query = Record<string, string | number | boolean | null | undefined | string[]>;

const link = (path: string, params: Query = {}) => {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) for (const item of Array.isArray(value) ? value : [value]) {
    if (item === undefined || item === null || item === '') continue;
    search.append(name, String(item));
  }
  const query = search.toString();
  return `${srv}${path}${query ? `?${query}` : ''}`;
};
const bare = (method: string, path: string) => `${method} ${srv}${path}`;
const exact = (method: string, path: string, params: Query = {}) => `${method} ${link(path, params)}`;
const wild = (method: string, path: string) => `${method} ${srv}${path}?*`;
const only = (...keys: string[]) => new RegExp(`^(?:${keys.map((key) => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})$`);

// Gerrit answers JSON behind its XSSI line; some endpoints answer plain base64 text.
const gerrit = (value: Json, status = 200, headers: Record<string, string> = {}): Answer => ({
  status, text: ")]}'\n" + JSON.stringify(value), headers: { 'content-type': 'application/json', ...headers },
});
const encoded = (text: string): Answer => ({
  text: Buffer.from(text).toString('base64'), headers: { 'content-type': 'text/plain;charset=iso-8859-1', 'x-fyi-content-encoding': 'base64' },
});
const noContent: Answer = { status: 204, text: '' };

const person = (id: number, login: string, more: Record<string, Json> = {}): Record<string, Json> => ({
  _account_id: id, username: login, name: `The ${login}`, email: `${login}@example.com`, avatars: [{ url: `https://example.com/${login}.png`, height: 32 }], ...more,
});
const alice = person(11000, 'alice'), bob = person(11001, 'bob'), carol = person(11002, 'carol'), ann = person(11003, 'ann'), dave = person(11004, 'dave');

const codeReview = {
  recommended: bob,
  all: [{ value: 0, ...carol }, { value: 1, date: '2026-10-22 17:52:14.000000000', ...bob }],
  values: { '-2': 'This shall not be submitted', '-1': 'I would prefer this is not submitted as is', ' 0': 'No score', '+1': 'Looks good to me, but someone else must approve', '+2': 'Looks good to me, approved' },
  description: '', value: 1, default_value: 0,
};
const verified = {
  approved: carol,
  all: [{ value: 1, date: '2026-10-22 17:52:14.000000000', ...carol }, { value: 0, ...bob }],
  values: { '-1': 'Fails', ' 0': 'No score', '+1': 'Verified' },
  description: '', default_value: 0, optional: true,
};

const change = (number: number, more: Record<string, Json> = {}): Record<string, Json> => ({
  id: `acme%2Fwidget~${number}`, triplet_id: `acme%2Fwidget~master~${changeId}`, project: 'acme/widget', branch: 'master',
  hashtags: [], change_id: `I${'b'.repeat(40)}`, subject: `Change ${number}`, status: 'NEW',
  created: '2026-10-22 17:52:13.000000000', updated: '2026-10-22 17:52:14.000000000', submittable: false, _number: number, owner: alice,
  current_revision_number: 1, current_revision: head,
  revisions: {
    [head]: {
      kind: 'REWORK', _number: 1, created: '2026-10-22 17:52:13.000000000', uploader: alice,
      ref: `refs/changes/${String(number % 100).padStart(2, '0')}/${number}/1`,
      commit: {
        subject: `Change ${number}`, message: `Change ${number}\n\nBody words`, parents: [{ commit: mid }],
        author: { name: 'alice', email: 'alice@example.com', date: '2026-10-22 17:52:13.000000000', tz: 0 },
        committer: { name: 'alice', email: 'alice@example.com', date: '2026-10-22 17:52:13.000000000', tz: 0 },
      },
    },
  },
  ...more,
});

const c42 = change(42, {
  topic: 'login', hashtags: ['ui', ''], change_id: changeId, subject: 'Add login form', owner: alice,
  labels: { 'Code-Review': codeReview, Verified: verified },
  permitted_labels: { 'Code-Review': ['-2', '-1', ' 0', '+1', '+2'], Verified: ['-1', ' 0', '+1'] },
  reviewers: { REVIEWER: [bob, carol] }, pending_reviewers: { REVIEWER: [dave] },
  messages: [
    { id: 'm1', author: alice, date: '2026-10-22 17:52:13.000000000', message: 'Uploaded patch set 1.', _revision_number: 1 },
    { id: 'm2', author: bob, date: '2026-10-22 17:52:14.000000000', message: 'Patch Set 3: Code-Review+1\n\nNice.', _revision_number: 3 },
  ],
  current_revision_number: 3, current_revision: head,
  revisions: {
    [head]: {
      kind: 'REWORK', _number: 3, created: '2026-10-22 17:52:14.000000000', uploader: alice, ref: 'refs/changes/42/42/3',
      commit: {
        subject: 'Add login form', message: 'Add login form\n\nBody words', parents: [{ commit: mid }],
        author: { name: 'alice', email: 'alice@example.com', date: '2026-10-22 17:52:13.000000000', tz: 0 },
        committer: { name: 'alice', email: 'alice@example.com', date: '2026-10-22 17:52:13.000000000', tz: 0 },
      },
    },
    [mid]: {
      kind: 'TRIVIAL_REBASE', _number: 2, created: '2026-10-21 12:00:00.000000000', uploader: bob, ref: 'refs/changes/42/42/2',
      commit: {
        subject: 'Add login form', message: 'Add login form\n\nEarlier words', parents: [{ commit: old }],
        author: { name: 'bob', email: 'bob@example.com', date: '2026-10-21 12:00:00.000000000', tz: 0 },
        committer: { name: 'bob', email: 'bob@example.com', date: '2026-10-21 12:00:00.000000000', tz: 0 },
      },
    },
    [old]: {
      kind: 'REWORK', _number: 1, created: '2026-10-20 10:00:00.000000000', uploader: alice, ref: 'refs/changes/42/42/1',
      commit: {
        subject: 'Add login form', message: 'Add login form\n\nFirst words', parents: [],
        author: { name: 'alice', email: 'alice@example.com', date: '2026-10-20 10:00:00.000000000', tz: 0 },
        committer: { name: 'alice', email: 'alice@example.com', date: '2026-10-20 10:00:00.000000000', tz: 0 },
      },
    },
  },
  submit_requirements: [
    { name: 'Code-Review', status: 'UNSATISFIED', description: 'Needs one approval' },
    { name: 'Verified', status: 'SATISFIED' },
    { name: 'Closed', status: 'NOT_APPLICABLE' },
    { name: 'Odd', status: 'SOMETHING_ELSE' },
  ],
  removable_reviewers: [bob, carol],
});
const c57 = change(57, {
  id: 'worker%2Fwidget~57', project: 'worker/widget', branch: 'main', change_id: changeId, subject: 'Fork change', owner: carol,
  reviewers: { REVIEWER: [alice] },
});
const c5 = change(5, { subject: 'Merged change', status: 'MERGED', owner: ann, change_id: `I${'c'.repeat(40)}` });
const c6 = change(6, { subject: 'Abandoned change', status: 'ABANDONED', change_id: `I${'d'.repeat(40)}` });
const c7: Record<string, Json> = { project: 'acme/widget', branch: 'master', _number: 7, status: 'NEW', subject: 'Bare change', change_id: `I${'e'.repeat(40)}`, current_revision: head };

const comments42 = {
  'src/login.js': [
    { id: 'c1', author: bob, patch_set: 3, line: 2, unresolved: false, updated: '2026-10-22 17:52:14.000000000', message: 'Nit: name this field.', commit_id: head },
    { id: 'c2', author: alice, patch_set: 3, line: 2, in_reply_to: 'c1', unresolved: true, updated: '2026-10-23 09:00:00.000000000', message: 'Done.', commit_id: head },
    { id: 'c4', author: carol, patch_set: 3, line: 4, range: { start_line: 2, start_character: 0, end_line: 5, end_character: 0 }, unresolved: false, updated: '2026-10-24 10:00:00.000000000', message: 'Range note.', commit_id: head },
  ],
  'src/old.js': [
    { id: 'c3', author: carol, patch_set: 2, line: 1, unresolved: false, updated: '2026-10-21 10:00:00.000000000', message: 'Older root.', commit_id: mid },
  ],
};
const drafts42 = { 'src/a.ts': [{ id: 'd1', patch_set: 3, line: 7, range: { start_line: 5, start_character: 0, end_line: 8, end_character: 0 }, message: 'Mine' }] };
const filesHead = {
  '/COMMIT_MSG': { status: 'A', lines_inserted: 11 },
  '/MERGE_LIST': { status: 'A', lines_inserted: 1 },
  'docs/login.md': { status: 'A', lines_inserted: 3 },
  'src/login.js': { lines_inserted: 4, lines_deleted: 2 },
  'src/old.js': { status: 'D', lines_deleted: 1 },
  'src/session.js': { status: 'R', old_path: 'src/auth.js', lines_inserted: 2, lines_deleted: 1 },
};
const patchText = `From 4a01eed Mon Sep 17 00:00:00 2001\nSubject: [PATCH] Add login form\n\n---\ndiff --git a/docs/login.md b/docs/login.md\nnew file mode 100644\n--- /dev/null\n+++ b/docs/login.md\n@@ -0,0 +1,2 @@\n+# Login\n+Form\ndiff --git a/src/login.js b/src/login.js\n--- a/src/login.js\n+++ b/src/login.js\n@@ -1 +1 @@\n-old\n+new\ndiff --git a/src/old.js b/src/old.js\ndeleted file mode 100644\n--- a/src/old.js\n+++ /dev/null\n@@ -1 +0,0 @@\n-gone\ndiff --git a/src/session.js b/src/session.js\nnew file mode 100644\n--- /dev/null\n+++ b/src/session.js\n@@ -0,0 +1 @@\n+session\n-- \n2.39.0\n`;

const pAcme = encodeURIComponent('acme/widget'), pWorker = encodeURIComponent('worker/widget');
const c42Path = `/a/changes/${pAcme}~42`, c57Path = `/a/changes/${pWorker}~57`;
const STATUS_OPTIONS = ['ALL_REVISIONS', 'LABELS', 'SUBMITTABLE', 'DETAILED_ACCOUNTS'];
const K = {
  headAcme: bare('GET', `/a/projects/${pAcme}/HEAD`), headWorker: bare('GET', `/a/projects/${pWorker}/HEAD`),
  statusAcme: exact('GET', '/a/changes/', { q: `change:${changeId} project:acme/widget`, o: STATUS_OPTIONS, n: 10 }),
  statusWorker: exact('GET', '/a/changes/', { q: `change:${changeId} project:worker/widget`, o: STATUS_OPTIONS, n: 10 }),
  changesList: wild('GET', '/a/changes/'),
  change42: wild('GET', c42Path), comments42: bare('GET', `${c42Path}/comments`), drafts42: bare('GET', `${c42Path}/drafts`),
  related42: bare('GET', `${c42Path}/revisions/current/related`),
  filesHead: bare('GET', `${c42Path}/revisions/${head}/files/`), patchHead: bare('GET', `${c42Path}/revisions/${head}/patch`),
  filesMid: bare('GET', `${c42Path}/revisions/${mid}/files/`), patchMid: bare('GET', `${c42Path}/revisions/${mid}/patch`),
  accountsSelf: bare('GET', '/a/accounts/self'),
  change5: wild('GET', `/a/changes/${pAcme}~5`), comments5: bare('GET', `/a/changes/${pAcme}~5/comments`),
  change6: wild('GET', `/a/changes/${pAcme}~6`), comments6: bare('GET', `/a/changes/${pAcme}~6/comments`),
  change7: wild('GET', `/a/changes/${pAcme}~7`), comments7: bare('GET', `/a/changes/${pAcme}~7/comments`),
  related7: bare('GET', `/a/changes/${pAcme}~7/revisions/current/related`),
  change57: wild('GET', c57Path), comments57: bare('GET', `${c57Path}/comments`), related57: bare('GET', `${c57Path}/revisions/current/related`),
  branchesAcme: wild('GET', `/a/projects/${pAcme}/branches/`), branchesWorker: wild('GET', `/a/projects/${pWorker}/branches/`),
  submit: bare('POST', `${c42Path}/submit`), ready: bare('POST', `${c42Path}/ready`), wip: bare('POST', `${c42Path}/wip`),
  abandon: bare('POST', `${c42Path}/abandon`), restore: bare('POST', `${c42Path}/restore`),
  review: bare('POST', `${c42Path}/revisions/${head}/review`), commentReview: bare('POST', `${c42Path}/revisions/current/review`),
  addDraft: bare('PUT', `${c42Path}/revisions/${head}/drafts`), updateDraft: bare('PUT', `${c42Path}/revisions/3/drafts/d1`),
  deleteDraft: bare('DELETE', `${c42Path}/revisions/3/drafts/d1`),
  addReviewer: bare('POST', `${c42Path}/reviewers`), removeReviewer: bare('POST', `${c42Path}/reviewers/11001/delete`),
};

const world: World = {
  [K.headAcme]: gerrit('refs/heads/master'), [K.headWorker]: gerrit('refs/heads/main'),
  [K.statusAcme]: gerrit([c42]), [K.statusWorker]: gerrit([c57]),
  [K.changesList]: gerrit([c42, c5, c6, c7]),
  [K.change42]: gerrit(c42), [K.comments42]: gerrit(comments42), [K.drafts42]: gerrit(drafts42),
  [K.related42]: gerrit({ changes: [
    { project: 'acme/widget', _change_number: 43, _revision_number: 1, _current_revision_number: 1, status: 'NEW', commit: { subject: 'Follow up' } },
    { project: 'acme/widget', _change_number: 42, _revision_number: 3, _current_revision_number: 3, status: 'NEW', commit: { subject: 'Add login form' } },
    { project: 'acme/widget', _change_number: 41, _revision_number: 1, _current_revision_number: 1, status: 'NEW', commit: { subject: 'Base' } },
  ] }),
  [K.filesHead]: gerrit(filesHead), [K.patchHead]: encoded(patchText),
  [K.filesMid]: gerrit({ 'src/login.js': { lines_inserted: 1 } }), [K.patchMid]: encoded(patchText),
  [K.accountsSelf]: gerrit(alice),
  [K.change5]: gerrit(c5), [K.comments5]: gerrit({}),
  [K.change6]: gerrit(c6), [K.comments6]: gerrit({}),
  [K.change7]: gerrit(c7), [K.comments7]: gerrit({}), [K.related7]: gerrit({ changes: [] }),
  [K.change57]: gerrit(c57), [K.comments57]: gerrit({}),
  [K.related57]: gerrit({ changes: [{ project: 'worker/widget', _change_number: 57, _revision_number: 1, _current_revision_number: 1, status: 'NEW', commit: { subject: 'Fork change' } }] }),
  [K.branchesAcme]: gerrit([
    { ref: 'HEAD', revision: 'master' }, { ref: 'refs/meta/config', revision: old }, { ref: 'refs/heads/master', revision: head },
    { ref: 'refs/heads/release-0.9', revision: mid }, { ref: 'refs/heads/stable-1.0', revision: old },
  ]),
  [K.branchesWorker]: gerrit([{ ref: 'HEAD', revision: 'main' }, { ref: 'refs/heads/main', revision: head }]),
  [K.submit]: gerrit({ ...c42, status: 'MERGED' }), [K.ready]: gerrit(''), [K.wip]: gerrit(''),
  [K.abandon]: gerrit({ ...c42, status: 'ABANDONED' }), [K.restore]: gerrit({ ...c42, status: 'NEW' }),
  [K.review]: gerrit({ labels: { 'Code-Review': 2 }, change_info: { _number: 42 } }),
  [K.commentReview]: gerrit({}),
  [K.addDraft]: gerrit({ id: 'd2', patch_set: 3, line: 4, message: 'Look' }),
  [K.updateDraft]: gerrit({ id: 'd1', patch_set: 3, line: 7, message: 'New words' }),
  [K.deleteDraft]: noContent,
  [K.addReviewer]: gerrit({ input: '11003', reviewers: [dave] }),
  [K.removeReviewer]: noContent,
};

const named = { owner: 'acme', repo: 'widget' };
const three = { number: 42, headSha: head };
const reads: Read[] = [
  { name: 'status of a branch', path: '/pr/status', ask: { branch: 'feature', force: 1 }, touch: only(K.headAcme, K.statusAcme, K.related42) },
  { name: 'status of a fork', path: '/pr/status', ask: { branch: 'feature', primaryRemote: 'fork', force: 1 }, touch: only(K.headWorker, K.statusWorker, K.related57) },
  { name: 'status without a change', path: '/pr/status', ask: { branch: 'main', force: 1 }, world: { [K.statusAcme]: gerrit([]) } },
  { name: 'pull requests', path: '/pulls/list', ask: {}, touch: only(K.changesList) },
  { name: 'pull requests, page 2', path: '/pulls/list', ask: { page: 2, state: 'closed' }, world: { [K.changesList]: gerrit([c42, { ...c5, _more_changes: true }]) } },
  { name: 'pull requests, merged', path: '/pulls/list', ask: { state: 'merged' } },
  { name: 'pull requests, all', path: '/pulls/list', ask: { state: 'all' } },
  { name: 'pull requests, odd', path: '/pulls/list', ask: { state: 'odd' } },
  { name: 'pull requests, created', path: '/pulls/list', ask: { people: 'created', query: 'word' } },
  { name: 'pull requests, assigned', path: '/pulls/list', ask: { people: 'assigned' } },
  { name: 'pull requests, reviewRequested', path: '/pulls/list', ask: { people: 'reviewRequested', query: '42' } },
  { name: 'pull requests with labels', path: '/pulls/list', ask: { label: ['ui', 'needs "review"'] } },
  { name: 'pull requests of a fork', path: '/pulls/list', ask: { primaryRemote: 'fork' }, world: { [K.changesList]: gerrit([c57]) } },
  { name: 'a change', path: '/pulls/context', ask: { number: 42, ...named, diff: 1, timeline: 1 }, touch: only(K.change42, K.comments42, K.filesHead, K.patchHead) },
  { name: 'a change, little asked', path: '/pulls/context', ask: { number: 42 } },
  { name: 'a merged change', path: '/pulls/context', ask: { number: 5, ...named }, touch: only(K.change5, K.comments5) },
  { name: 'an abandoned change', path: '/pulls/context', ask: { number: 6, ...named }, touch: only(K.change6, K.comments6) },
  { name: 'a change without optional fields', path: '/pulls/context', ask: { number: 7, ...named }, touch: only(K.change7, K.comments7, K.related7) },
  { name: 'a change from a fork', path: '/pulls/context', ask: { number: 57, owner: 'worker', repo: 'widget', primaryRemote: 'fork' }, touch: only(K.change57, K.comments57) },
  { name: 'a change at an earlier patchset', path: '/pulls/context', ask: { number: 42, ...named, revision: mid, diff: 1 }, touch: only(K.filesMid, K.patchMid) },
  { name: 'a change with a missing patchset', path: '/pulls/context', ask: { number: 42, ...named, revision: other } },
  { name: 'a change with a bad revision', path: '/pulls/context', ask: { number: 42, ...named, revision: 'HEAD' } },
  ...[undefined, 0, 'x', '3x', 999].map((number) => ({ name: `change ${number}`, path: '/pulls/context', ask: { number, ...named } })),
  { name: 'a change elsewhere', path: '/pulls/context', ask: { number: 42, owner: 'x', repo: 'y' } },
  { name: 'half a project', path: '/pulls/context', ask: { number: 42, owner: 'x' } },
  { name: 'a parent repository', path: '/repo/upstream', ask: {} },
  { name: 'a parent of a fork', path: '/repo/upstream', ask: { primaryRemote: 'fork' } },
  { name: 'branches', path: '/repo/branches', ask: named, touch: only(K.branchesAcme) },
  { name: 'branches of a fork', path: '/repo/branches', ask: { owner: 'worker', repo: 'widget', primaryRemote: 'fork' }, touch: only(K.branchesWorker) },
  { name: 'branches without a project', path: '/repo/branches', ask: {} },
  { name: 'branches elsewhere', path: '/repo/branches', ask: { owner: 'x', repo: 'y' } },
  { name: 'branches of a top-level project', path: '/repo/branches', ask: { owner: '', repo: 'demo' } },
  { name: 'reviewers', path: '/references/reviewers', ask: named },
  { name: 'reviewers as assignees', path: '/references/reviewers', ask: { ...named, role: 'assignee' } },
  { name: 'reviewers as reviewers', path: '/references/reviewers', ask: { ...named, role: 'reviewer' } },
  { name: 'reviewers with a wrong role', path: '/references/reviewers', ask: { ...named, role: 'x' } },
  { name: 'reviewers of a fork', path: '/references/reviewers', ask: { owner: 'worker', repo: 'widget', primaryRemote: 'fork' }, world: { [K.changesList]: gerrit([c57]) } },
  { name: 'my review', path: '/pr/review/state', ask: { number: 42, ...named }, touch: only(K.drafts42, K.accountsSelf) },
  { name: 'my review with an older draft', path: '/pr/review/state', ask: { number: 42, ...named }, world: { [K.drafts42]: gerrit({ 'src/a.ts': [{ id: 'd0', patch_set: 2, line: 4, message: 'Old draft' }] }) } },
  { name: 'my review without a number', path: '/pr/review/state', ask: named },
  { name: 'my review elsewhere', path: '/pr/review/state', ask: { number: 42, owner: 'x', repo: 'y' } },
];

const writes: Write[] = [
  { name: 'a submit', path: '/pr/merge', target: three, input: { method: 'submit' }, touch: only(K.submit) },
  { name: 'a merge, odd method', path: '/pr/merge', target: three, input: { method: 'merge' } },
  { name: 'a merge without a patchset', path: '/pr/merge', target: { number: 42 }, input: { method: 'submit' } },
  { name: 'a submit with another head', path: '/pr/merge', target: { number: 42, headSha: other }, input: { method: 'submit' } },
  { name: 'a submit after another upload', path: '/pr/merge', target: three, input: { method: 'submit' }, world: { [K.change42]: [gerrit(c42), gerrit({ ...c42, current_revision: other })] } },
  { name: 'a submit refused', path: '/pr/merge', target: three, input: { method: 'submit' }, world: { [K.submit]: { status: 409, text: "Failed to submit 1 change due to the following problems:\nChange 42: submit requirement 'Code-Review' is unsatisfied.\n" } } },
  { name: 'a change ready', path: '/pr/ready', target: { number: 42 }, input: {}, world: { [K.change42]: gerrit({ ...c42, work_in_progress: true }) }, touch: only(K.ready) },
  { name: 'ready already', path: '/pr/ready', target: { number: 42 } },
  { name: 'back to a draft', path: '/pr/draft', target: { number: 42 }, touch: only(K.wip) },
  { name: 'draft already', path: '/pr/draft', target: { number: 42 }, world: { [K.change42]: gerrit({ ...c42, work_in_progress: true }) } },
  { name: 'a review', path: '/pr/review', target: three, input: { votes: { 'Code-Review': 2 }, body: 'LGTM' }, touch: only(K.review) },
  { name: 'a review with words alone', path: '/pr/review', target: three, input: { votes: {}, body: 'Words' } },
  { name: 'a review of drafts alone', path: '/pr/review', target: three, input: { votes: {}, publishDrafts: true } },
  { name: 'a review with nothing in it', path: '/pr/review', target: three, input: { votes: {}, publishDrafts: true }, world: { [K.drafts42]: gerrit({}) } },
  { name: 'a review with a verdict', path: '/pr/review', target: three, input: { verdict: 'approve', body: 'Words' } },
  { name: 'a review with an impossible vote', path: '/pr/review', target: three, input: { votes: { 'Code-Review': 11 } } },
  { name: 'a review refused', path: '/pr/review', target: three, input: { votes: { 'Code-Review': 2 } }, world: { [K.review]: gerrit({ error: 'You are not permitted to vote' }) } },
  { name: 'a draft comment', path: '/pr/review/comment', target: three, input: { path: 'src/a.ts', side: 'new', line: 4, body: 'Look' }, touch: only(K.addDraft) },
  { name: 'a draft comment on old lines', path: '/pr/review/comment', target: three, input: { path: 'src/a.ts', side: 'old', startLine: 1, line: 4, body: 'Look' } },
  { name: 'a draft comment on a file', path: '/pr/review/comment', target: three, input: { path: 'src/a.ts', body: 'Look' } },
  { name: 'a draft comment without lines', path: '/pr/review/comment', target: three, input: { path: 'src/a.ts', side: 'new', body: 'Look' } },
  { name: 'a draft comment edited', path: '/pr/review/comment/update', target: { number: 42 }, input: { commentId: 'd1', body: 'New words' }, touch: only(K.updateDraft) },
  { name: 'an unknown draft edited', path: '/pr/review/comment/update', target: { number: 42 }, input: { commentId: 'missing', body: 'New words' } },
  { name: 'a draft comment removed', path: '/pr/review/comment/delete', target: { number: 42 }, input: { commentId: 'd1' }, touch: only(K.deleteDraft) },
  { name: 'an unknown draft removed', path: '/pr/review/comment/delete', target: { number: 42 }, input: { commentId: 'missing' } },
  { name: 'a draft discarded', path: '/pr/review/discard', target: { number: 42 }, input: {} },
  { name: 'a comment', path: '/pr/comment', target: { number: 42 }, input: { body: 'Words' }, touch: only(K.commentReview) },
  { name: 'an empty comment', path: '/pr/comment', target: { number: 42 }, input: { body: '  ' } },
  { name: 'a long comment', path: '/pr/comment', target: { number: 42 }, input: { body: 'x'.repeat(16385) } },
  { name: 'a thread reply', path: '/pr/thread/reply', target: three, input: { threadId: 'c1', body: 'Agreed' } },
  { name: 'a reply to an older thread', path: '/pr/thread/reply', target: three, input: { threadId: 'c3', body: 'Agreed' } },
  { name: 'a reply to an unknown thread', path: '/pr/thread/reply', target: three, input: { threadId: 'nope', body: 'Agreed' } },
  { name: 'a change closed', path: '/pr/state', target: { number: 42 }, input: { state: 'closed' }, touch: only(K.abandon) },
  { name: 'a change opened', path: '/pr/state', target: { number: 42 }, input: { state: 'open' }, touch: only(K.restore) },
  { name: 'a change closed for a reason', path: '/pr/state', target: { number: 42 }, input: { state: 'closed', reason: 'done' } },
  { name: 'reviewers added', path: '/pr/reviewers', target: { number: 42 }, input: { reviewers: ['11001', '11002', '11003'] }, touch: only(K.addReviewer) },
  { name: 'a reviewer removed', path: '/pr/reviewers', target: { number: 42 }, input: { reviewers: ['11002'] }, touch: only(K.removeReviewer) },
  { name: 'an unknown reviewer', path: '/pr/reviewers', target: { number: 42 }, input: { reviewers: ['11001', '11002', '9999'] }, world: { [K.addReviewer]: gerrit({ input: '9999', error: "Account '9999' not found" }) } },
  { name: 'a reviewer by name', path: '/pr/reviewers', target: { number: 42 }, input: { reviewers: ['alice'] } },
  { name: 'a write elsewhere', path: '/pr/merge', target: { project: { owner: 'x', name: 'y' }, number: 42, headSha: head }, input: { method: 'submit' } },
  { name: 'a write to a missing change', path: '/pr/merge', target: { number: 999, headSha: head }, input: { method: 'submit' } },
];

const first = 11000;
const out: Scene[] = sweep({ provider: 'gerrit', first, world, reads, writes });

// Routes Gerrit turns off answer 501; the retired account user route answers 410.
const base = '/api/source-control/gerrit';
const unsupported: Scene['steps'] = [
  ...['/issues/list', '/issues/get', '/issues/comments', '/references/labels', '/references', '/references/detail', '/references/status', `/uploads/${'0'.repeat(32)}/a.png`, '/me']
    .map((path) => ({ target: `${base}${path}` })),
  ...['/references/across', '/pr/create', '/pr/update', '/pr/labels', '/pr/review/dismiss', '/pr/thread/start', '/pr/thread/resolve', '/issues/comment', '/issues/update', '/issues/state', '/issues/labels', '/issues/assignees', '/pr/comment/update', '/pr/comment/delete', '/issues/comment/update', '/issues/comment/delete', '/pr/base', '/pr/update-branch', '/pr/rebase', '/discussions/comment', '/discussions/comment/update', '/discussions/comment/delete', '/discussions/state', '/discussions/answer', '/discussions/labels', '/discussions/update', '/auth/start', '/auth/complete', '/auth/cli']
    .map((path) => ({ method: 'POST', target: `${base}${path}`, body: {} })),
];
out.push({ name: 'gerrit: routes it does not support', world: {}, files: { ...repository({ origin: url('gerrit'), fork: url('gerrit', 'worker/widget') }), ...signedIn([['gerrit', account('gerrit', first + 3000)]]) }, steps: unsupported, skip: '^repository-identities/|^settings|^remote-clients|^opencode-trust|^projects/' });

void context; void look;
export default out;
