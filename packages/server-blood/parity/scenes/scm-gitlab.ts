// GitLab: every read and write, and what happens when it answers badly.
import { home, ok, type Json, type Scene, type World } from '../scm/build.ts';
import { sweep, type Read, type Write } from '../scm/sweep.ts';

const head = 'a'.repeat(40), base = 'b'.repeat(40), other = 'c'.repeat(40);
const site = `https://${home.gitlab.host}`, api = `${site}/api/v4`, graph = `${site}/api/graphql`;
const person = (id: number, username: string, more: Record<string, Json> = {}): Record<string, Json> => ({ id, username, name: `The ${username}`, avatar_url: `https://example.com/${username}.png`, web_url: `${site}/${username}`, ...more });
const me = person(77, 'worker'), ann = person(5, 'ann'), bob = person(6, 'bob');

const project = (id: number, path: string, more: Record<string, Json> = {}): Record<string, Json> => ({ id, path_with_namespace: path, web_url: `${site}/${path}`, http_url_to_repo: `${site}/${path}.git`, ssh_url_to_repo: `git@gitlab.com:${path}.git`, default_branch: 'main', visibility: 'private', permissions: { project_access: { access_level: 40 }, group_access: { access_level: 40 } }, ...more });
const main = project(10, 'acme/widget'), fork = project(20, 'worker/widget', { forked_from_project: { id: 10, path_with_namespace: 'acme/widget' }, permissions: { project_access: { access_level: 30 } } });

const mr = (iid: number, more: Record<string, Json> = {}): Record<string, Json> => ({
  id: 100 + iid, iid, title: `Change ${iid}`, description: 'What it does', state: 'opened', draft: false, work_in_progress: false,
  source_branch: 'feature', target_branch: 'main', source_project_id: 10, target_project_id: 10, author: me,
  labels: [{ name: 'bug', color: '#ff0000' }, { name: 'docs', color: '#00ff00' }], sha: head,
  diff_refs: { base_sha: base, start_sha: base, head_sha: head }, detailed_merge_status: 'mergeable', merge_status: 'can_be_merged',
  has_conflicts: false, merge_error: null, web_url: `${site}/acme/widget/-/merge_requests/${iid}`,
  created_at: '2026-01-02T03:04:05Z', updated_at: '2026-02-02T03:04:05Z', references: { full: `acme/widget!${iid}`, short: `!${iid}`, relative: `!${iid}` },
  reviewers: [ann], user: { can_merge: true }, head_pipeline: { id: 9, project_id: 10, status: 'failed', sha: head, ref: 'feature', started_at: '2026-01-01T00:00:00Z' }, ...more });
const bareMr = { id: 108, iid: 8, title: 'Bare', web_url: `${site}/acme/widget/-/merge_requests/8`, state: 'opened', source_branch: 'bare', target_branch: 'main', source_project_id: 10, target_project_id: 10 };

const issue = (iid: number, more: Record<string, Json> = {}): Record<string, Json> => ({ id: 200 + iid, iid, title: `Issue ${iid}`, description: 'Words', state: 'opened', issue_type: 'issue', web_url: `${site}/acme/widget/-/issues/${iid}`, author: ann, assignees: [me], labels: [{ name: 'bug', color: '#ff0000' }], created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-05T00:00:00Z', ...more });
const bareIssue = { id: 208, iid: 8, title: 'Bare issue', web_url: `${site}/acme/widget/-/issues/8`, state: 'closed', issue_type: 'issue' };

const mrNote = (id: number, user: Json, more: Record<string, Json> = {}): Record<string, Json> => ({ id, body: `Note ${id}`, author: user, system: false, created_at: '2026-01-03T00:00:00Z', updated_at: '2026-01-04T00:00:00Z', noteable_iid: 3, noteable_type: 'MergeRequest', ...more });
const issueNote = (id: number, user: Json, more: Record<string, Json> = {}): Record<string, Json> => ({ id, body: `Note ${id}`, author: user, system: false, created_at: '2026-01-03T00:00:00Z', updated_at: '2026-01-04T00:00:00Z', noteable_iid: 7, noteable_type: 'Issue', ...more });
const mrNote2 = mrNote(2, me, { body: 'Note 2' }), issueNote2 = issueNote(2, me, { body: 'Note 2' });

const discussions = [
  { id: 'abc', individual_note: false, notes: [
    { id: 10, type: 'DiffNote', body: 'Look here', author: ann, system: false, resolvable: true, resolved: false, created_at: '2026-01-03T00:00:00Z', position: { position_type: 'text', new_path: 'src/a.ts', old_path: 'src/a.ts', new_line: 4, old_line: null, head_sha: head } },
    { id: 11, body: 'Reply', author: bob, system: false, resolvable: true, resolved: false, created_at: '2026-01-04T00:00:00Z' },
  ] },
  { id: 'def', individual_note: true, notes: [mrNote(12, me, { body: 'Plain comment' })] },
  { id: 'ghi', individual_note: true, notes: [{ id: 13, system: true, body: 'mentioned in issue #21 and merge request !4', author: bob, created_at: '2026-01-06T00:00:00Z' }] },
];
const diffs = [
  { old_path: 'src/a.ts', new_path: 'src/a.ts', a_mode: '100644', b_mode: '100644', diff: '@@ -1,4 +1,5 @@\n ctx1\n ctx2\n-old3\n-old4\n+new3\n+new4\n+new5\n' },
  { old_path: 'gone.txt', new_path: 'gone.txt', deleted_file: true, a_mode: '100644', b_mode: '0', diff: '@@ -1 +0,0 @@\n-bye\n' },
  { old_path: 'new.md', new_path: 'new.md', new_file: true, a_mode: '0', b_mode: '100644', diff: '@@ -0,0 +1 @@\n+hello\n' },
];
const mrNotes = [
  mrNote(1, ann, { body: 'Looks good' }),
  { id: 2, body: 'approved this merge request', system: true, created_at: '2026-01-04T00:00:00Z', author: ann },
  { id: 3, body: 'requested changes', system: true, created_at: '2026-01-05T00:00:00Z', author: bob },
];
const issueNotes = [
  issueNote(1, ann, { body: 'First comment' }),
  issueNote(2, me, { body: 'Second comment' }),
  { id: 3, system: true, body: 'mentioned in issue #21 and merge request !4', author: bob, created_at: '2026-01-02T00:00:00Z' },
  { id: 4, system: true, body: 'added 1 commit', author: bob, created_at: '2026-01-03T00:00:00Z' },
];
const commits = [
  { id: head, title: 'First change', author_name: 'Ann', committed_date: '2026-01-02T00:00:00Z', web_url: `${site}/acme/widget/-/commit/${head}` },
  { id: other, title: 'Second change', author_name: 'Bob', committed_date: '2026-01-03T00:00:00Z', web_url: `${site}/acme/widget/-/commit/${other}` },
];
const jobs = [
  { id: 1, name: 'test', status: 'failed', allow_failure: false, web_url: `${site}/acme/widget/-/jobs/1`, started_at: '2026-01-01T00:00:00Z', finished_at: '2026-01-01T00:01:00Z' },
  { id: 2, name: 'lint', status: 'success', allow_failure: false },
  { id: 3, name: 'manual', status: 'manual', allow_failure: true },
  { id: 4, name: 'blocked', status: 'manual', allow_failure: false },
];
const members = [
  person(77, 'worker', { state: 'active' }),
  person(5, 'ann', { state: 'active' }),
  person(6, 'bob', { state: 'blocked' }),
];
const approvals = { approved: true, user_has_approved: false, user_can_approve: true, approved_by: [{ user: ann, approved_at: '2026-01-07T00:00:00Z' }, { user: bob, approved_at: null }] };
const partiallyResolved = (resolved: boolean) => ({ id: 'abc', notes: [{ id: 10, resolvable: true, resolved }] });

const graphAnswers: Record<string, Json> = {
  diffStats: { data: { project: { mergeRequest: { diffStats: [{ path: 'src/a.ts', additions: 3, deletions: 2 }, { path: 'gone.txt', additions: 0, deletions: 1 }, { path: 'new.md', additions: 1, deletions: 0 }] } } } },
  discussionLocked: { data: { project: { mergeRequest: { discussionLocked: false, userPermissions: { createNote: true }, discussions: { nodes: [
    { id: 'gid://gitlab/Discussion/abc', notes: { nodes: [{ userPermissions: { resolveNote: true } }] } },
    { id: 'gid://gitlab/Discussion/def', notes: { nodes: [{ userPermissions: { resolveNote: false } }] } },
  ] } } } } },
  mergeRequestRequestChanges: { data: { mergeRequestRequestChanges: { mergeRequest: { iid: '3' }, errors: [] } } },
};
// The answers of GraphQL with some of them changed.
const graphql = (more: Record<string, Json> = {}): World => ({
  [`POST ${graph}`]: { cases: Object.entries({ ...more, ...Object.fromEntries(Object.entries(graphAnswers).filter(([has]) => !(has in more))) }).map(([has, json]) => ({ has, json })) },
});

const P_ACME = `${api}/projects/acme%2Fwidget`, P_WORKER = `${api}/projects/worker%2Fwidget`;
const P10 = `${api}/projects/10`, P20 = `${api}/projects/20`;
const MR3 = `${P10}/merge_requests/3`, MR4 = `${P10}/merge_requests/4`, MR5 = `${P10}/merge_requests/5`, MR6 = `${P10}/merge_requests/6`;
const MR_LIST = `${P10}/merge_requests?*`, MR_LIST_FORK = `${P20}/merge_requests?*`;
const DISC3 = `${MR3}/discussions?per_page=100`, DISC_ABC = `${MR3}/discussions/abc`, NOTES3 = `${MR3}/notes?per_page=100`;
const DIFFS3 = `${MR3}/diffs?per_page=30`, COMMITS3 = `${MR3}/commits?per_page=50`, REV3 = `${MR3}/reviewers`, APP3 = `${MR3}/approvals`;
const DN3 = `${MR3}/draft_notes`, NOTE_MR2 = `${MR3}/notes/2`, NOTES5 = `${MR5}/notes?per_page=100`, NOTES6 = `${MR6}/notes?per_page=100`;
const JOBS = `${P10}/pipelines/9/jobs?per_page=100`;
const ISSUES = `${P10}/issues?*`, ISSUE7 = `${P10}/issues/7`, NOTES_ISSUE7 = `${ISSUE7}/notes?*`, NOTE_ISSUE2 = `${ISSUE7}/notes/2`;
const BRANCHES = `${P10}/repository/branches?per_page=100`, LABELS = `${P10}/labels?per_page=100`, MEMBERS = `${P10}/members/all?per_page=100`;
const UPLOAD = `${P10}/uploads/0123456789abcdef/a.png`;

const world: World = {
  [`GET ${api}/user`]: ok(me),
  [`GET ${P_ACME}`]: ok(main), [`GET ${P_WORKER}`]: ok(fork), [`GET ${P10}`]: ok(main), [`GET ${P20}`]: ok(fork),
  [`GET ${MR_LIST}`]: ok([mr(3), mr(4, { title: 'Draft: Change 4', draft: true, work_in_progress: true }), mr(5, { state: 'merged', detailed_merge_status: 'not_open', head_pipeline: null }), mr(6, { source_project_id: 20, source_branch: 'theirs', sha: other, head_pipeline: null, web_url: `${site}/acme/widget/-/merge_requests/6` }), mr(7, { state: 'closed', source_branch: 'old', head_pipeline: null }), bareMr]),
  [`GET ${MR_LIST_FORK}`]: ok([]),
  [`GET ${MR3}`]: ok(mr(3)), [`GET ${MR4}`]: ok(mr(4, { title: 'Draft: Change 4', draft: true, work_in_progress: true })),
  [`GET ${MR5}`]: ok(mr(5, { state: 'merged', detailed_merge_status: 'not_open', head_pipeline: null })),
  [`GET ${MR6}`]: ok(mr(6, { source_project_id: 20, source_branch: 'theirs', sha: other, head_pipeline: null, web_url: `${site}/acme/widget/-/merge_requests/6` })),
  [`GET ${DISC3}`]: ok(discussions), [`GET ${DISC_ABC}`]: ok(partiallyResolved(true)),
  [`GET ${NOTES3}`]: ok(mrNotes), [`GET ${NOTES5}`]: ok([]), [`GET ${NOTES6}`]: ok([]),
  [`GET ${DIFFS3}`]: ok(diffs), [`GET ${COMMITS3}`]: ok(commits), [`GET ${REV3}`]: ok([{ user: ann, state: 'reviewed' }, { user: bob, state: 'requested_changes' }, { user: me, state: 'approved' }]),
  [`GET ${APP3}`]: ok(approvals), [`GET ${DN3}`]: ok([]), [`GET ${NOTE_MR2}`]: ok(mrNote2), [`GET ${JOBS}`]: ok(jobs),
  [`GET ${ISSUES}`]: ok([issue(7), bareIssue]), [`GET ${ISSUE7}`]: ok(issue(7)), [`GET ${NOTES_ISSUE7}`]: ok(issueNotes), [`GET ${NOTE_ISSUE2}`]: ok(issueNote2),
  [`GET ${BRANCHES}`]: ok([{ name: 'main', commit: { id: base } }, { name: 'feature', commit: { id: head } }]),
  [`GET ${LABELS}`]: ok([{ name: 'bug', color: '#ff0000', description: 'Wrong' }, { name: 'docs', color: '00ff00' }, { name: 'plain' }]),
  [`GET ${MEMBERS}`]: ok(members),
  [`GET ${UPLOAD}`]: { base64: 'iVBORw0KGgo=', headers: { 'content-type': 'image/png' } },
  ...graphql(),
  [`POST ${P10}/merge_requests`]: { status: 201, json: mr(9, { title: 'Change 9' }) },
  [`POST ${P20}/merge_requests`]: { status: 201, json: mr(9, { source_project_id: 20, title: 'Change 9' }) },
  [`PUT ${MR3}`]: ok(mr(3)), [`PUT ${MR4}`]: ok(mr(4, { title: 'Change 4', draft: false, work_in_progress: false })),
  [`PUT ${MR3}/merge`]: ok(mr(3, { state: 'merged' })), [`PUT ${MR3}/rebase`]: ok({}),
  [`POST ${DN3}`]: ok({ id: 33 }), [`PUT ${DN3}/33`]: ok({ id: 33, note: 'New words' }), [`DELETE ${DN3}/33`]: { status: 204 },
  [`POST ${DN3}/bulk_publish`]: ok({}), [`POST ${MR3}/approve`]: ok({}), [`POST ${MR3}/unapprove`]: ok({}),
  [`POST ${MR3}/notes`]: { status: 201, json: { id: 50, body: 'Words' } },
  [`PUT ${NOTE_MR2}`]: ok(mrNote(2, me, { body: 'New words' })), [`DELETE ${NOTE_MR2}`]: { status: 204 },
  [`POST ${MR3}/discussions`]: { status: 201, json: { id: 'abc', notes: [{ id: 10, body: 'x' }] } },
  [`POST ${MR3}/discussions/abc/notes`]: { status: 201, json: { id: 11, body: 'Words' } },
  [`PUT ${DISC_ABC}?resolved=true`]: ok(partiallyResolved(true)), [`PUT ${DISC_ABC}?resolved=false`]: ok(partiallyResolved(false)),
  [`PUT ${ISSUE7}`]: ok(issue(7)),
  [`POST ${ISSUE7}/notes`]: { status: 201, json: { id: 50, body: 'Words' } },
  [`PUT ${NOTE_ISSUE2}`]: ok(issueNote(2, me, { body: 'New words' })), [`DELETE ${NOTE_ISSUE2}`]: { status: 204 },
};

const named = { owner: 'acme', repo: 'widget' };
const fullContext = /^GET .*merge_requests\/3\/(diffs\?per_page=30|commits\?per_page=50|approvals|reviewers)$|^GET .*pipelines\/9\/jobs\?per_page=100$|diffStats|discussionLocked/;
const reads: Read[] = [
  { name: 'status of a branch', path: '/pr/status', ask: { branch: 'feature', force: 1 }, touch: /^GET .*projects\/10\/merge_requests\?\*$/ },
  { name: 'status of a branch without a pull request', path: '/pr/status', ask: { branch: 'nothing' }, world: { [`GET ${MR_LIST}`]: ok([]) } },
  { name: 'status of a fork', path: '/pr/status', ask: { branch: 'feature', primaryRemote: 'fork', force: 1 }, touch: /^GET .*projects\/20\/merge_requests\?\*$/ },
  { name: 'pull requests', path: '/pulls/list', ask: {} }, { name: 'pull requests, page 2', path: '/pulls/list', ask: { page: 2, state: 'closed' } },
  ...['merged', 'all', 'odd'].map((state) => ({ name: `pull requests, ${state}`, path: '/pulls/list', ask: { state } })),
  ...['created', 'assigned', 'reviewRequested'].map((people) => ({ name: `pull requests, ${people}`, path: '/pulls/list', ask: { people, query: 'word' }, ...(people === 'reviewRequested' ? { touch: /^GET https:\/\/gitlab\.com\/api\/v4\/user$/ } : {}) })),
  { name: 'pull requests with labels', path: '/pulls/list', ask: { label: ['bug', 'docs'] } },
  { name: 'pull requests with a comma label', path: '/pulls/list', ask: { label: ['bug,docs'] } },
  { name: 'pull requests of a fork', path: '/pulls/list', ask: { primaryRemote: 'fork' } },
  { name: 'a pull request', path: '/pulls/context', ask: { number: 3, ...named, diff: 1, checkDetails: 1, timeline: 1, references: 1 }, touch: fullContext },
  { name: 'a pull request, little asked', path: '/pulls/context', ask: { number: 3, ...named }, touch: /^GET .*merge_requests\/3$|^GET .*merge_requests\/3\/notes\?per_page=100$/ },
  { name: 'a merged pull request', path: '/pulls/context', ask: { number: 5, ...named }, touch: /^GET .*merge_requests\/5$|^GET .*merge_requests\/5\/notes\?per_page=100$/ },
  { name: 'a pull request from a fork', path: '/pulls/context', ask: { number: 6, ...named }, touch: /^GET .*merge_requests\/6$|^GET .*merge_requests\/6\/notes\?per_page=100$|^GET .*projects\/(10|20)$/ },
  ...[undefined, 0, 'x', 999].map((number) => ({ name: `pull request ${number}`, path: '/pulls/context', ask: { number, ...named } })),
  { name: 'a pull request elsewhere', path: '/pulls/context', ask: { number: 3, owner: 'x', repo: 'y' } },
  { name: 'half a project', path: '/pulls/context', ask: { number: 3, owner: 'x' } },
  { name: 'a revision', path: '/pulls/context', ask: { number: 3, ...named, revision: head } },
  { name: 'issues', path: '/issues/list', ask: {}, touch: /^GET .*projects\/10\/issues\?\*$/ },
  { name: 'issues by a word', path: '/issues/list', ask: { query: 'a b', state: 'all', people: 'created', label: 'bug', page: 2 } },
  { name: 'issues with a comma label', path: '/issues/list', ask: { label: ['bug,docs'] } },
  { name: 'an issue', path: '/issues/get', ask: { number: 7, ...named, references: 1 }, touch: /^GET .*projects\/10\/issues\/7$|^GET .*issues\/7\/notes\?\*$/ },
  { name: 'an issue without a number', path: '/issues/get', ask: { ...named } },
  { name: 'comments of an issue', path: '/issues/comments', ask: { number: 7, ...named } },
  { name: 'a parent repository', path: '/repo/upstream', ask: {}, touch: /^GET .*projects\/acme%2Fwidget$/ },
  { name: 'a parent of a fork', path: '/repo/upstream', ask: { primaryRemote: 'fork' }, touch: /^GET .*projects\/worker%2Fwidget$/ },
  { name: 'branches', path: '/repo/branches', ask: named, touch: /repository\/branches\?per_page=100$/ },
  { name: 'branches of nothing', path: '/repo/branches', ask: {} },
  { name: 'labels', path: '/references/labels', ask: named, touch: /projects\/10\/labels\?per_page=100$/ },
  { name: 'reviewers', path: '/references/reviewers', ask: named, touch: /projects\/10\/members\/all\?per_page=100$/ },
  { name: 'assignees', path: '/references/reviewers', ask: { ...named, role: 'assignee' } },
  { name: 'a wrong role', path: '/references/reviewers', ask: { ...named, role: 'x' } },
  { name: 'my review', path: '/pr/review/state', ask: { number: 3, ...named }, touch: /^GET .*merge_requests\/3\/discussions\?per_page=100$|^GET .*merge_requests\/3\/draft_notes$/ },
  { name: "my review with another person's draft", path: '/pr/review/state', ask: { number: 3, ...named }, world: { [`GET ${DN3}`]: ok([{ id: 34, note: 'Draft words', author: ann, position: { position_type: 'text', new_path: 'src/a.ts', old_line: null, new_line: 4, head_sha: head } }]) } },
  { name: 'an upload', path: '/uploads/0123456789abcdef/a.png', ask: named, touch: /uploads\/0123456789abcdef\/a\.png$/ },
  ...['/references', '/references/detail', '/references/status'].map((path) => ({ name: path, path, ask: { kind: 'item', number: 7, ...named, pulls: 'acme/widget#3' } })),
  { name: 'the retired account', path: '/me', ask: {} },
];

const three = { number: 3, headSha: head }, seven = { number: 7 };
const writes: Write[] = [
  { name: 'a new pull request', path: '/pr/create', target: { head: 'feature', base: 'main' }, input: { title: ' Change 9 ', body: 'What it does' }, touch: /^POST .*projects\/10\/merge_requests$/ },
  { name: 'a new draft', path: '/pr/create', target: { head: 'feature', base: 'main' }, input: { title: 'Change 9', draft: true }, world: { [`POST ${P10}/merge_requests`]: { status: 201, json: mr(9, { title: 'Draft: Change 9', draft: true, work_in_progress: true }) } } },
  { name: 'a new pull request from a fork', path: '/pr/create', target: { head: 'feature', base: 'main' }, input: { title: 'Change 9', primaryRemote: 'fork' }, world: { [`POST ${P20}/merge_requests`]: { status: 201, json: mr(9, { source_project_id: 20, title: 'Change 9' }) } }, touch: /^POST .*projects\/20\/merge_requests$/ },
  { name: 'a pull request without a title', path: '/pr/create', target: { head: 'feature', base: 'main' }, input: {} },
  { name: 'a pull request from another remote', path: '/pr/create', target: { head: 'feature', base: 'main' }, input: { title: 'Change 9', headRemote: 'fork' } },
  { name: 'a pull request revised', path: '/pr/update', target: three, input: { title: 'New title', body: 'New words' }, world: { [`PUT ${MR3}`]: ok(mr(3, { title: 'New title', description: 'New words' })) }, touch: /^PUT .*merge_requests\/3$/ },
  { name: 'an issue revised', path: '/issues/update', target: seven, input: { title: 'New title', body: 'New words' }, world: { [`PUT ${ISSUE7}`]: ok(issue(7, { title: 'New title', description: 'New words' })) }, touch: /^PUT .*projects\/10\/issues\/7$/ },
  { name: 'a merge, merge', path: '/pr/merge', target: three, input: { method: 'merge' }, touch: /^PUT .*merge_requests\/3\/merge$/ },
  { name: 'a merge, squash', path: '/pr/merge', target: three, input: { method: 'squash' }, world: { [`PUT ${MR3}/merge`]: ok(mr(3, { state: 'merged' })) } },
  { name: 'a merge, rebase', path: '/pr/merge', target: three, input: { method: 'rebase' } },
  { name: 'a merge with another head', path: '/pr/merge', target: { number: 3, headSha: other }, input: { method: 'merge' } },
  { name: 'a merge refused', path: '/pr/merge', target: three, input: { method: 'merge' }, world: { [`PUT ${MR3}/merge`]: { status: 405, json: { message: 'not allowed' } } } },
  { name: 'a merge whose head moved', path: '/pr/merge', target: three, input: { method: 'merge' }, world: { [`PUT ${MR3}/merge`]: { status: 409, json: { message: 'SHA does not match HEAD of source branch' } } } },
  { name: 'ready', path: '/pr/ready', target: { number: 4 }, world: { [`GET ${MR4}`]: ok(mr(4, { title: 'Draft: Change 4', draft: true, work_in_progress: true })), [`PUT ${MR4}`]: ok(mr(4, { title: 'Change 4', draft: false, work_in_progress: false })) }, touch: /^GET .*merge_requests\/4$|^PUT .*merge_requests\/4$/ },
  { name: 'back to a draft', path: '/pr/draft', target: three, world: { [`PUT ${MR3}`]: ok(mr(3, { title: 'Draft: Change 3', draft: true, work_in_progress: true })) } },
  { name: 'a review, approve', path: '/pr/review', target: three, input: { verdict: 'approve', body: 'Words' }, touch: /^POST .*merge_requests\/3\/approve$/ },
  { name: 'a review, request changes', path: '/pr/review', target: three, input: { verdict: 'request-changes', body: 'Words' }, touch: /mergeRequestRequestChanges/ },
  { name: 'a review, comment', path: '/pr/review', target: three, input: { verdict: 'comment', body: 'Words' } },
  { name: 'a review without a draft or words', path: '/pr/review', target: three, input: { verdict: 'comment' } },
  { name: 'a review of an older head', path: '/pr/review', target: { number: 3, headSha: other }, input: { verdict: 'approve' } },
  { name: 'a review refused', path: '/pr/review', target: three, input: { verdict: 'approve' }, world: { [`POST ${MR3}/approve`]: { status: 401, json: { message: 'not allowed' } } } },
  { name: 'a review GitLab declines', path: '/pr/review', target: three, input: { verdict: 'request-changes' }, world: graphql({ mergeRequestRequestChanges: { data: { mergeRequestRequestChanges: { mergeRequest: null, errors: ['Reviewer not found'] } } } }) },
  { name: 'a review that publishes drafts', path: '/pr/review', target: three, input: { verdict: 'approve' }, world: { [`GET ${DN3}`]: ok([{ id: 33, note: 'Draft' }]) }, touch: /^POST .*draft_notes\/bulk_publish$/ },
  { name: 'a draft comment', path: '/pr/review/comment', target: three, input: { path: 'src/a.ts', side: 'new', line: 4, body: 'Look' }, touch: /^POST .*merge_requests\/3\/draft_notes$/ },
  { name: 'a draft comment on old lines', path: '/pr/review/comment', target: three, input: { path: 'src/a.ts', side: 'old', startLine: 1, line: 4, body: 'Look' } },
  { name: 'a draft comment on a file', path: '/pr/review/comment', target: three, input: { path: 'src/a.ts', body: 'Look' } },
  { name: 'a draft comment off the diff', path: '/pr/review/comment', target: three, input: { path: 'src/a.ts', side: 'new', line: 90, body: 'Look' } },
  { name: 'a draft comment edited', path: '/pr/review/comment/update', target: three, input: { commentId: '33', body: 'New words' }, world: { [`PUT ${DN3}/33`]: ok({ id: 33, note: 'New words' }) }, touch: /^PUT .*draft_notes\/33$/ },
  { name: 'a draft comment removed', path: '/pr/review/comment/delete', target: three, input: { commentId: '33' }, touch: /^DELETE .*draft_notes\/33$/ },
  { name: 'a draft discarded', path: '/pr/review/discard', target: three, world: { [`GET ${DN3}`]: ok([{ id: 33, note: 'a' }]) } },
  { name: 'a review withdrawn', path: '/pr/review/dismiss', target: three, input: {}, touch: /^POST .*merge_requests\/3\/unapprove$/ },
  { name: 'a review withdrawn with a number', path: '/pr/review/dismiss', target: three, input: { reviewId: '31' } },
  { name: 'a withdrawal that does not hold', path: '/pr/review/dismiss', target: three, input: {}, world: { [`GET ${APP3}`]: ok({ ...approvals, user_has_approved: true }) } },
  { name: 'another base', path: '/pr/base', target: three, input: { base: 'next' }, world: { [`PUT ${MR3}`]: ok(mr(3, { target_branch: 'next' })) } },
  { name: 'a rebase', path: '/pr/rebase', target: three, input: { expectedHeadSha: head }, touch: /^PUT .*merge_requests\/3\/rebase$/ },
  { name: 'a branch brought up to date', path: '/pr/update-branch', target: three, input: { expectedHeadSha: head } },
  { name: 'assignees set', path: '/issues/assignees', target: seven, input: { assignees: ['77'] }, world: { [`PUT ${ISSUE7}`]: ok(issue(7, { assignees: [me] })) } },
  { name: 'assignees that are not ids', path: '/issues/assignees', target: seven, input: { assignees: ['ann'] } },
  { name: 'reviewers set', path: '/pr/reviewers', target: three, input: { reviewers: ['77'] }, world: { [`PUT ${MR3}`]: ok(mr(3, { reviewers: [me] })) } },
  { name: 'reviewers that are not ids', path: '/pr/reviewers', target: three, input: { reviewers: ['ann'] } },
  { name: 'an unknown reviewer', path: '/pr/reviewers', target: three, input: { reviewers: ['999'] }, world: { [`PUT ${MR3}`]: ok(mr(3, { reviewers: [person(999, 'ghost')] })) } },
  { name: 'labels of a pull request', path: '/pr/labels', target: three, input: { labels: ['bug', 'docs'] }, world: { [`PUT ${MR3}`]: ok(mr(3, { labels: [{ name: 'bug' }, { name: 'docs' }] })) } },
  { name: 'an unknown label', path: '/issues/labels', target: seven, input: { labels: ['none'] }, world: { [`PUT ${ISSUE7}`]: ok(issue(7, { labels: [{ name: 'none' }] })) } },
  { name: 'a pull request closed', path: '/pr/state', target: three, input: { state: 'closed' }, world: { [`PUT ${MR3}`]: ok(mr(3, { state: 'closed' })) } },
  { name: 'an issue closed', path: '/issues/state', target: seven, input: { state: 'closed' }, world: { [`PUT ${ISSUE7}`]: ok(issue(7, { state: 'closed' })) } },
  { name: 'an issue closed for a reason', path: '/issues/state', target: seven, input: { state: 'closed', reason: 'completed' }, world: { [`PUT ${ISSUE7}`]: ok(issue(7, { state: 'closed' })) } },
  { name: 'a pull request with an unknown state', path: '/pr/state', target: three, input: { state: 'odd' } },
  { name: 'a comment on a pull request', path: '/pr/comment', target: three, input: { body: 'Words' }, touch: /^POST .*merge_requests\/3\/notes$/ },
  { name: 'an empty comment', path: '/pr/comment', target: three, input: { body: '  ' } },
  { name: 'a comment on an issue', path: '/issues/comment', target: seven, input: { body: 'Words' }, touch: /^POST .*projects\/10\/issues\/7\/notes$/ },
  { name: 'a comment of a pull request edited', path: '/pr/comment/update', target: three, input: { commentId: '2', body: 'New words' }, world: { [`GET ${NOTE_MR2}`]: ok(mrNote2), [`PUT ${NOTE_MR2}`]: ok(mrNote(2, me, { body: 'New words' })) }, touch: /^GET .*merge_requests\/3\/notes\/2$|^PUT .*merge_requests\/3\/notes\/2$/ },
  { name: 'a comment of a pull request removed', path: '/pr/comment/delete', target: three, input: { commentId: '2' }, touch: /^DELETE .*merge_requests\/3\/notes\/2$/ },
  { name: 'a comment elsewhere edited', path: '/pr/comment/update', target: three, input: { commentId: '2', body: 'New words' }, world: { [`GET ${NOTE_MR2}`]: ok(mrNote(2, me, { noteable_iid: 9 })) } },
  { name: 'a comment of an issue edited', path: '/issues/comment/update', target: seven, input: { commentId: '2', body: 'New words' }, world: { [`GET ${NOTE_ISSUE2}`]: ok(issueNote2), [`PUT ${NOTE_ISSUE2}`]: ok(issueNote(2, me, { body: 'New words' })) }, touch: /^GET .*issues\/7\/notes\/2$|^PUT .*issues\/7\/notes\/2$/ },
  { name: 'a comment of an issue removed', path: '/issues/comment/delete', target: seven, input: { commentId: '2' }, touch: /^DELETE .*issues\/7\/notes\/2$/ },
  { name: 'a thread started', path: '/pr/thread/start', target: three, input: { body: 'x' }, touch: /^POST .*merge_requests\/3\/discussions$/ },
  { name: 'a thread answered', path: '/pr/thread/reply', target: three, input: { threadId: 'abc', body: 'Words' }, touch: /^POST .*merge_requests\/3\/discussions\/abc\/notes$/ },
  { name: 'a thread resolved', path: '/pr/thread/resolve', target: three, input: { threadId: 'abc', resolved: true }, touch: /^GET .*merge_requests\/3\/discussions\/abc$|^PUT .*merge_requests\/3\/discussions\/abc\?resolved=true$/ },
  { name: 'a thread reopened', path: '/pr/thread/resolve', target: three, input: { threadId: 'abc', resolved: false }, touch: /^PUT .*merge_requests\/3\/discussions\/abc\?resolved=false$/ },
  { name: 'an unsupported discussion comment', path: '/discussions/comment', target: seven, input: { body: 'x' } },
  { name: 'an unsupported discussion update', path: '/discussions/comment/update', target: seven, input: { commentId: '2', body: 'x' } },
  { name: 'lists across folders', path: '/references/across', input: {} },
];

const out: Scene[] = sweep({ provider: 'gitlab', first: 9000, world, reads, writes });
export { api as labApi, fork as labFork, main as labMain, mr, world as labWorld };
export default out;
