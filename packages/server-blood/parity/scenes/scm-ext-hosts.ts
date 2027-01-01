// Git hosts that an extension brings: descriptors, sign-in, reads, writes and what stays after it is gone.
import { account, look, ok, query, repository, scene, signedIn, type Json, type Provider, type Scene, type Step, type World } from '../scm/build.ts';
import { dropped, granted, installed, type Guest, type Rule } from '../scm/guest.ts';

const site = 'https://forge.example.com';
const repoUrl = `${site}/acme/widget.git`;
const head = 'a'.repeat(40), base = 'b'.repeat(40);
const user = { id: 7, login: 'worker', name: 'Worker', avatarUrl: 'https://example.com/w.png' };
const project = { id: '10', owner: 'acme', name: 'widget' };
const projectFull = { provider: 'ext-acmegit', instance: site, id: '10', owner: 'acme', name: 'widget', url: `${site}/acme/widget` };
const person = (id: number, username: string, more: Record<string, Json> = {}): Record<string, Json> => ({ provider: 'ext-acmegit', instance: site, id: String(id), username, name: `The ${username}`, avatarUrl: `https://example.com/${username}.png`, ...more });
const mr = (n: number, more: Record<string, Json> = {}): Record<string, Json> => ({ provider: 'ext-acmegit', instance: site, id: `10#${n}`, number: n, project: projectFull, title: `Change ${n}`, url: `${site}/acme/widget/pulls/${n}`, state: 'open', draft: false, base: 'main', head: 'feature', headSha: head, body: 'What it does', labels: [{ name: 'bug', color: 'ff0000' }, { name: 'docs', color: '00ff00' }], mergeable: true, mergeableState: 'mergeable', author: person(5, 'ann'), createdAt: '2026-01-02T03:04:05Z', updatedAt: '2026-02-02T03:04:05Z', ...more });
const issue = (n: number, more: Record<string, Json> = {}): Record<string, Json> => ({ provider: 'ext-acmegit', instance: site, id: `10#${n}`, number: n, project: projectFull, title: `Issue ${n}`, url: `${site}/acme/widget/issues/${n}`, state: 'open', body: 'Words', author: person(5, 'ann'), assignees: [person(7, 'worker')], labels: [{ name: 'bug', color: 'ff0000' }], createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-05T00:00:00Z', ...more });
const note = (id: number, more: Record<string, Json> = {}): Record<string, Json> => ({ provider: 'ext-acmegit', instance: site, id: String(id), body: `Note ${id}`, url: `${site}/acme/widget/pulls/3#note-${id}`, author: person(5, 'ann'), createdAt: '2026-01-03T00:00:00Z', updatedAt: '2026-01-04T00:00:00Z', ...more });

const ci = { summary: { state: 'failure', total: 2, success: 1, failure: 1, pending: 0, startedAt: '2026-01-01T00:00:00Z' },
  runs: [{ provider: 'ext-acmegit', instance: site, id: 'j-1', name: 'test', status: 'completed', conclusion: 'failure', detailsUrl: `${site}/acme/widget/actions/1`, startedAt: '2026-01-01T00:00:00Z', completedAt: '2026-01-01T00:01:00Z' }, { provider: 'ext-acmegit', instance: site, id: 'j-2', name: 'lint', status: 'completed', conclusion: 'success' }] };
const files = [{ path: 'src/a.ts', status: 'modified', patch: '@@ -1,2 +1,2 @@\n-old\n+new\n ctx', additions: 1, deletions: 1 }, { path: 'README.md', status: 'added', patch: '@@ -0,0 +1 @@\n+hello\n', additions: 1, deletions: 0 }];
const references = [{ kind: 'issue', number: 7, url: `${site}/acme/widget/issues/7`, createdAt: '2026-01-01T00:00:00Z', title: 'Issue 7', repo: 'acme/widget', author: { login: 'ann', avatarUrl: 'https://example.com/ann.png' } }];
const contextData = {
  provider: 'ext-acmegit', instance: site, project: projectFull, changeRequest: mr(3),
  issueComments: [note(1)], reviewComments: [note(2, { path: 'src/a.ts', line: 4 })], files, diff: '@@ -1,2 +1,2 @@\n-old\n+new\n ctx',
  ci, reviewers: [person(5, 'ann'), person(6, 'bob')], verdicts: [{ state: 'approved', url: `${site}/acme/widget/pulls/3#note-1`, createdAt: '2026-01-04T00:00:00Z', author: { login: 'ann', avatarUrl: 'https://example.com/ann.png' } }],
  reviewerStates: [{ user: { id: '5', username: 'ann', avatarUrl: 'https://example.com/ann.png' }, state: 'approved' }, { user: { id: '6', username: 'bob' }, state: 'pending' }],
  reviews: [{ id: 'r-1', state: 'approved', author: { login: 'ann', avatarUrl: 'https://example.com/ann.png' }, submittedAt: '2026-01-04T00:00:00Z' }, { id: 'r-2', state: 'pending', author: { login: 'bob' }, submittedAt: null }],
  commits: [{ sha: head, headline: 'First change', authorName: 'Ann', committedAt: '2026-01-02T00:00:00Z', url: `${site}/acme/widget/commits/${head}` }],
  commitsComplete: true, canDismissReviews: true, branchWriteAccess: true, references,
};
const statusData = {
  identity: { provider: 'ext-acmegit', instance: site }, project: projectFull, branch: 'feature', changeRequest: mr(3), ci,
  canMerge: true, defaultBranch: 'main', resolvedRemoteName: 'origin',
};
const reviewStateData = {
  connected: true, viewerIsAuthor: false, headSha: head,
  draft: { id: '3', body: '', comments: [{ id: 'd-1', path: 'src/a.ts', side: 'new', line: 4, startLine: null, body: 'Draft words', author: { login: 'worker', avatarUrl: 'https://example.com/w.png' } }] },
  threads: [{ id: 't-1', path: 'src/a.ts', side: 'new', line: 4, startLine: 1, resolved: false, outdated: false, canReply: true, canResolve: true,
    comments: [{ id: 'c-1', body: 'Look here', createdAt: '2026-01-03T00:00:00Z', url: `${site}/acme/widget/pulls/3#c-1`, author: { login: 'ann', avatarUrl: 'https://example.com/ann.png' } },
      { id: 'c-2', body: 'Reply', createdAt: '2026-01-04T00:00:00Z', url: `${site}/acme/widget/pulls/3#c-2`, author: null }] }],
  truncated: false,
};

const rules: Record<string, Rule> = {
  'auth.probe': { data: { supported: true, version: '1.0' } },
  'auth.verify': { data: { user } },
  'auth.status': { data: { user } },
  changeRequestStatus: { data: statusData },
  listChangeRequests: { data: { items: [mr(3), mr(4, { title: 'Change 4', draft: true })], page: 1, hasMore: false } },
  changeRequestContext: { data: contextData },
  listIssues: { data: { items: [issue(7), issue(8, { state: 'closed' })], page: 1, hasMore: false } },
  getIssue: { data: issue(7, { references }) },
  issueComments: { data: [note(1), note(2, { body: 'Second comment' })] },
  projectUpstream: { data: { provider: 'ext-acmegit', instance: site, isFork: false, upstream: null } },
  projectBranches: { data: ['main', 'feature'] },
  listLabels: { data: [{ name: 'bug', color: 'ff0000', description: 'Wrong' }, { name: 'docs' }, { name: 'plain' }] },
  listReviewerCandidates: { data: [{ id: '5', login: 'ann', avatarUrl: 'https://example.com/ann.png' }, { id: '6', login: 'bob' }] },
  readChangeRequestPatch: { data: { patch: 'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,2 +1,2 @@\n-old\n+new\n ctx\n', meta: { owner: 'acme', repo: 'widget', number: 3 } } },
  readChangeRequestFile: { data: { original: 'old\n', modified: 'new\n' } },
  liveSummaries: { data: { summaries: [{ owner: 'acme', repo: 'widget', number: 3, state: 'open', draft: false, title: 'Change 3', mergeable: true, mergeableState: 'mergeable', checks: { state: 'failure' }, headSha: head, base: 'main' },
    { owner: 'acme', repo: 'widget', number: 5, state: 'merged', draft: false, title: 'Change 5', mergeable: null, mergeableState: null, checks: null }], issueSummaries: [{ owner: 'acme', repo: 'widget', number: 7, title: 'Issue 7', state: 'open' }] } },
  readChangeRequestHead: { data: { project, headSha: head, headBranch: 'feature', headOwner: 'acme' } },
  resolveChangeRequestSource: { data: { sourceProject: project, targetProject: project, classification: 'same-repository', headSha: head, headRef: 'refs/heads/feature', endpoint: repoUrl } },
  reviewState: { data: reviewStateData },
  'mutation.resolveTarget': { data: { providerTarget: { projectId: '10', number: 3, headRef: 'refs/heads/feature' }, target: { repositoryId: '$context', bindingRevision: 0, primaryRemote: 'origin', project: { id: '10', owner: 'acme', name: 'widget' } } } },
  'mutation.perform': { verb: 'POST', data: {} },
  'mutation.reconcile': { data: { state: 'succeeded', result: {} } },
};

// Same table as guest.ts, with the placeholder for the repository the request itself names filled in.
const serviceProgram = `
import http from 'node:http';
import fs from 'node:fs';
const table = JSON.parse(fs.readFileSync(new URL('./answers.json', import.meta.url), 'utf8'));
const base = process.env.OPENCHAMBER_HOST_CALLBACK_URL;
http.createServer(async (req, res) => {
  const parts = [];
  for await (const part of req) parts.push(part);
  const end = (status, value) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(typeof value === 'string' ? value : JSON.stringify(value)); };
  const at = new URL(req.url, 'http://127.0.0.1').pathname;
  if (at === '/health') return end(200, { ok: true });
  let ask; try { ask = JSON.parse(Buffer.concat(parts).toString()); } catch { return end(400, { error: 'body' }); }
  const rule = table[ask.method] ?? { data: {} };
  const { handle, ...session } = ask.session ?? {};
  let heard = { status: 0 };
  if (!rule.still && handle) {
    const saw = JSON.stringify({ v: ask.v, method: ask.method, provider: ask.provider, session, input: ask.input }).slice(0, 2000);
    const answer = await fetch(base + at + '/outbound', { method: 'POST', headers: { authorization: 'Bearer ' + handle, 'content-type': 'application/json' },
      body: JSON.stringify({ method: rule.verb ?? 'GET', path: rule.path ?? '/seen', query: { saw }, ...(rule.verb ? { body: '{"a":1}' } : {}), ...rule.more }) });
    const told = await answer.json();
    heard = answer.ok ? { status: told.status, headers: told.headers } : { status: 0, refused: told.error.code };
  }
  const context = ask.input && ask.input.context ? ask.input.context : {};
  const repositoryId = context.repositoryId ?? '';
  const contextTarget = context.target ?? {};
  const swap = (value) => {
    if (typeof value === 'string') return value.split('{{repositoryId}}').join(repositoryId);
    if (Array.isArray(value)) return value.map(swap);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, swap(item)]));
    return value;
  };
  let data = rule.data;
  if (data && typeof data === 'object' && data.target && data.target.repositoryId === '$context') {
    const target = { ...data.target, repositoryId: context.repositoryId ?? data.target.repositoryId, bindingRevision: context.bindingRevision ?? data.target.bindingRevision, primaryRemote: context.primaryRemote ?? data.target.primaryRemote,
      project: { ...data.target.project, ...(contextTarget.project ?? {}) } };
    for (const key of ['number', 'head', 'base', 'headSha']) if (contextTarget[key] !== undefined) target[key] = contextTarget[key];
    if (ask.input && ask.input.input && ask.input.input.expectedHeadSha !== undefined) target.headSha = ask.input.input.expectedHeadSha;
    data = { ...data, target };
  }
  data = swap(data);
  if (rule.raw !== undefined) return end(rule.status ?? 200, rule.raw);
  if (heard.refused) return end(200, { ok: false, error: { message: 'Refused: ' + heard.refused, code: heard.refused, status: 502 } });
  if (heard.status >= 400) {
    const code = heard.status === 401 ? 'UNAUTHORIZED' : heard.status === 403 ? 'FORBIDDEN' : heard.status === 404 ? 'NOT_FOUND' : heard.status >= 500 ? 'SERVER_ERROR' : 'HTTP_ERROR';
    return end(200, { ok: false, error: { message: 'The server said ' + heard.status, code, status: heard.status } });
  }
  end(200, rule.error ? { ok: false, error: rule.error } : { ok: true, data, ...(rule.health ? { health: rule.health } : {}) });
}).listen(Number(process.env.OPENCHAMBER_SERVICE_PORT), '127.0.0.1');
`;

const caps = (more: Record<string, Json | undefined> = {}): Record<string, Json> => ({
  projects: true, issues: true, changeRequests: true, draftChangeRequests: true, draftConversion: true,
  merge: { methods: ['merge', 'squash', 'rebase'] }, ci: true, comments: true, commentEdit: true, reviews: true, state: true, labels: true, reviewers: true,
  reviewThreads: { reply: true, resolve: true }, reviewDrafts: { fileComments: true }, reviewDismiss: 'others', reviewUndismiss: true,
  changeRequestPatch: true, liveSummaries: true, reviewModel: 'verdict', revisions: true, ...more,
} as unknown as Record<string, Json>);
const offer = (more: Record<string, Json | undefined> = {}): Record<string, Json> => ({
  sourceControl: {
    wire: 1, label: 'Acme Git',
    terminology: { changeRequest: 'pullRequest', ci: 'checks' },
    referencePrefix: { changeRequest: '#', issue: '!' },
    repositoryPath: 'owner/name',
    instances: { defaultInstances: [site], custom: false, allowLoopbackHttp: false, allowPort: false, placeholder: site },
    capabilities: caps(),
    token: { header: 'authorization', scheme: 'bearer', scopes: ['read', 'write'], createPath: '/tokens/new' },
    transport: { httpsUsername: { kind: 'login' }, appendDotGitToHttpsClone: true },
    limits: { commentMaxLength: 1000, reviewerId: 'numeric', labelsMax: 10, reviewersMax: 5 },
    trackedItems: { batchLimit: 10 },
    presentation: {
      abbreviation: 'PR', promptNoun: 'pull request', sharedNumberSpace: true, iconPath: 'M0 0h1v1z',
      urls: { changeRequest: ['/{owner}/{repo}/pulls/{number}'], issue: ['/{owner}/{repo}/issues/{number}'] },
      features: { authorCanReview: true, issueCloseReason: false, issueAssignees: true, issueEdit: true, changeRequestEdit: true, baseChange: true, updateBranch: true, rebase: true },
      changeRequestTemplates: ['.acme/pull_request_template.md'],
    },
    ...more,
  } as unknown as Json,
});
const guest = (more: Partial<Guest> = {}, changed: Record<string, Rule> = {}, part: Record<string, Json | undefined> = {}): Guest => ({
  id: 'acmegit', name: 'Acme Git', provides: ['source-control'], contributes: offer(part), rules: { ...rules, ...changed }, ...more,
});

const T = '/api/source-control/ext-acmegit';
const world: World = {
  [`GET ${site}/*`]: ok({ fine: true }, { etag: '"e"', 'x-ratelimit-left': '5', 'x-other': 'no' }),
  [`POST ${site}/*`]: ok({ fine: true }), [`PUT ${site}/*`]: ok({ fine: true }),
  [`PATCH ${site}/*`]: ok({ fine: true }), [`DELETE ${site}/*`]: ok({ fine: true }),
};
const get = (path: string, step: Partial<Step> = {}): Step => ({ target: path, ...step });
const send = (method: string, path: string, body?: Json, step: Partial<Step> = {}): Step => ({ method, target: path, ...(body === undefined ? {} : { body }), ...step });
const instanceQ = (instance = site) => query({ instance });
const statusUrl = (instance = site) => `${T}/auth/status?${instanceQ(instance)}`;
const accountsUrl = (instance = site) => `${T}/auth/accounts?${instanceQ(instance)}`;
const capsUrl = (instance = site) => `${T}/capabilities?${instanceQ(instance)}`;
const login = (instance = site, more: Record<string, Json> = {}): Step => send('POST', `${T}/auth/token?${instanceQ(instance)}`, { instance, token: 'invented-token', ...more });
const takeAccount: Step = { target: statusUrl(), take: { account: 'accounts.0.id' } };
const readCtx = (more: Record<string, unknown> = {}) => ({ directory: '/p/project', repositoryId: '{{repository}}', instance: site, accountId: '{{account}}', bindingRevision: 0, primaryRemote: 'origin', ...more });
const read = (suffix: string, ask: Record<string, unknown> = {}, step: Partial<Step> = {}): Step => ({ target: `${T}${suffix}?${query({ ...readCtx(), ...ask })}`, ...step });
const walk = (path: string, source: Record<string, Json>, more: Record<string, unknown> = {}, step: Partial<Step> = {}): Step => ({ target: `${path}?${query({ ...readCtx({ provider: 'ext-acmegit' }), source: JSON.stringify(source), ...more })}`, ...step });
const write = (path: string, key: string, target: Record<string, Json>, input: Record<string, Json> = {}, more: Record<string, Json> = {}, step: Partial<Step> = {}): Step => ({
  method: 'POST', target: `${T}${path}`,
  body: { directory: '/p/project', repositoryId: '{{repository}}', provider: 'ext-acmegit', instance: site, accountId: '{{account}}', bindingRevision: 0, primaryRemote: 'origin', idempotencyKey: key, target: { project: { owner: 'acme', name: 'widget' }, ...target }, ...input, ...more },
  ...step,
});
const enter = (): Step[] => [look, login(), takeAccount];

const out: Scene[] = [];
const add = (name: string, steps: Step[], one: Guest = guest(), more: { world?: World; files?: NonNullable<Scene['files']> } = {}) => {
  const files = installed(one);
  files[`ext/${one.id}/service/main.mjs`] = serviceProgram;
  // An empty list of secrets says the same as no file.
  out.push(scene(`extension git hosts: ${name}`, [granted(one), ...steps, dropped(one)], { skip: '^guest-plugin-secret-bindings', world: more.world ?? world, files: { ...repository({ origin: repoUrl }), ...files, ...more.files } }));
};
const views = [capsUrl(), statusUrl(), accountsUrl()].map((path) => get(path));
const allStill = Object.fromEntries(Object.entries(rules).map(([method, rule]) => [method, { ...rule, still: true }])) as Record<string, Rule>;
const serviceLogin = { login: { kind: 'service', hint: 'Run acme auth login on the server' } };

// What an extension is and who it says is signed in.
add('offered', [get('/api/source-control/providers'), get('/api/source-control/instances'), get(capsUrl()), get(statusUrl()), get(accountsUrl())]);
add('signed in', [look, login(), takeAccount, get('/api/source-control/providers'), ...views, read('/pr/status', { branch: 'feature', force: 1 }), read('/pulls/list'), login(), get(statusUrl())]);
add('sign-in refused', [login(site, { token: '' }), login(site, { token: '   ' }), login(site, { token: 7 }), send('POST', `${T}/auth/token?${instanceQ()}`, {}), login(), get(statusUrl()), get(accountsUrl())],
  guest({}, { 'auth.verify': { data: { user: { id: 0, login: '' } } } }));
add('bad instances', [login(''), login('nonsense'), login('http://forge.example.com'), login('https://forge.example.com/path'), login('https://tracker.example.com'),
  login('https://else.example'), get(statusUrl('')), get(statusUrl('nonsense')), get(statusUrl('http://forge.example.com')), get(capsUrl('https://tracker.example.com')), get(accountsUrl('https://else.example'))]);
add('server says 401', [login(), get(statusUrl()), get(accountsUrl()), get(capsUrl())], guest(), { world: { ...world, [`GET ${site}/*`]: { status: 401, json: { message: 'no' } } } });
add('server away', [login(), get(statusUrl())], guest(), { world: { ...world, [`GET ${site}/*`]: { drop: true } } });
add('not this product', [login(), get(statusUrl()), get(accountsUrl())], guest({}, { 'auth.probe': { data: { supported: false, message: 'Another product' } } }));
add('several accounts and sign-out', [look, login(), get(statusUrl(), { take: { account: 'accounts.0.id' } }), login(site, { token: 'invented-token-two' }), get(statusUrl(), { take: { account2: 'accounts.1.id' } }), get(accountsUrl()),
  send('POST', `${T}/auth/activate?${instanceQ()}`, { accountId: '{{account}}' }), get(statusUrl()), send('POST', `${T}/auth/activate?${instanceQ()}`, { accountId: '{{account2}}' }), get(statusUrl()),
  send('POST', `${T}/auth/activate?${instanceQ()}`, { accountId: 'nobody' }), send('POST', `${T}/auth/activate?${instanceQ()}`, {}),
  send('DELETE', `${T}/auth?${query({ instance: site, accountId: '{{account}}' })}`), get(statusUrl()), get(accountsUrl()),
  send('DELETE', `${T}/auth?${query({ instance: site, accountId: '{{account}}' })}`), send('DELETE', `${T}/auth?${instanceQ()}`), send('DELETE', `${T}/auth?${instanceQ()}`, { accountId: '{{account2}}' }), get(statusUrl())]);
for (const verb of ['POST', 'DELETE', 'HEAD', 'get']) add(`a read that sends ${verb}`, [...enter(), read('/pulls/list'), read('/issues/list')],
  guest({}, { listChangeRequests: { ...(rules.listChangeRequests as Rule), verb }, listIssues: { ...(rules.listIssues as Rule), verb } }));
add('basic sign-in', [look, login(), login(site, { username: 'worker' }), get(statusUrl(), { take: { account: 'accounts.0.id' } }), get(accountsUrl()), read('/pulls/list'),
  login(site, { username: 'a:b' }), login(site, { username: '  ' })], guest({}, {}, { token: { header: 'authorization', scheme: 'basic', username: true, scopes: [] } }));
add('service signs in itself', [look, get('/api/source-control/providers'), get(statusUrl()), get(accountsUrl()), get(capsUrl()), login(), get(statusUrl(), { take: { account: 'accounts.0.id' } }), read('/pulls/list'),
  send('POST', `${T}/auth/activate?${instanceQ()}`, { accountId: `${site}#cli:7` }), get(statusUrl()), get(accountsUrl()), read('/pulls/list', { accountId: `${site}#cli:7` }),
  write('/issues/comment', 'key-cli-comment', { number: 7 }, { body: 'Words' }, { accountId: `${site}#cli:7` }),
  send('POST', `${T}/auth/cli?${instanceQ()}`, { disabled: true }), get(statusUrl()), send('POST', `${T}/auth/cli?${instanceQ()}`, { disabled: false }), get(statusUrl())],
  guest({}, allStill, { ...serviceLogin }));
add('service signs in itself only', [look, get('/api/source-control/providers'), get(statusUrl(), { take: { account: 'accounts.0.id' } }), get(accountsUrl()), get(capsUrl()),
  send('POST', `${T}/auth/token?${instanceQ()}`, { instance: site, token: 'invented-token' }), read('/pulls/list'), read('/issues/list'),
  write('/pr/comment', 'key-cli-comment', { number: 3 }, { body: 'Words' }),
  send('POST', `${T}/auth/cli?${instanceQ()}`, { disabled: true }), get(statusUrl()), send('POST', `${T}/auth/cli?${instanceQ()}`, { disabled: false }), get(statusUrl())],
  guest({}, allStill, { ...serviceLogin, token: undefined }));
add('service is signed out', [look, get('/api/source-control/providers'), get(statusUrl()), get(accountsUrl()), read('/pulls/list', { accountId: `${site}#cli:7` })],
  guest({}, { ...allStill, 'auth.status': { still: true, data: { user: null } } }, { ...serviceLogin, token: undefined }));
add('turned off and on', [look, login(), takeAccount, get('/api/source-control/providers'), read('/pulls/list'), send('PUT', '/api/guests/acmegit/enabled', { enabled: false }), get('/api/source-control/providers'),
  get(statusUrl()), read('/pulls/list'), send('PUT', '/api/guests/acmegit/enabled', { enabled: true }), get('/api/source-control/providers'), get(statusUrl()), read('/pulls/list')]);
add('removed', [look, login(), takeAccount, get('/api/source-control/providers'), read('/pulls/list'), send('DELETE', '/api/guests/acmegit'), get('/api/source-control/providers'), get(statusUrl()), read('/pulls/list')]);
add('without consent', [get('/api/source-control/providers'), get(statusUrl()), get(accountsUrl()), get(capsUrl()), login()], guest({ grants: [] }));

const saved = { ...account('ext-acmegit' as unknown as Provider, 1, { instance: site }) };
add('saved sign-in', [look, get(statusUrl()), get(accountsUrl()), read('/pulls/list', { accountId: saved.id })],
  guest(), { files: signedIn([['ext-acmegit' as unknown as Provider, saved]]) });
add('a broken account file', [look, login(), get(statusUrl()), get(accountsUrl())], guest(), { files: { 'data/source-control-auth.json': { raw: 1 } } });

// Every read address, then the questions it refuses and the answers a service should not give.
add('reads', [...enter(), get('/api/source-control/providers'), get('/api/source-control/instances'), ...views,
  read('/pr/status', { branch: 'feature', force: 1 }), read('/pr/status', { branch: 'nothing' }),
  read('/pulls/list'), read('/pulls/list', { linked: '1' }), read('/pulls/list', { page: 2, state: 'closed', people: 'assigned', query: 'word', label: 'bug' }), read('/pulls/list', { state: 'weird', people: 'weird' }),
  read('/pulls/context', { number: 3, owner: 'acme', repo: 'widget', diff: 1, checkDetails: 1, timeline: 1, references: 1 }), read('/pulls/context', { number: 3, owner: 'acme', repo: 'widget' }), read('/pulls/context', { number: 3, owner: 'acme', repo: 'widget', revision: head }),
  read('/issues/list'), read('/issues/list', { page: 2, state: 'all', people: 'created', query: 'a b', label: ['bug', 'docs'] }),
  read('/issues/get', { number: 7, owner: 'acme', repo: 'widget', references: 1 }), read('/issues/comments', { number: 7, owner: 'acme', repo: 'widget' }),
  read('/repo/upstream'), read('/repo/branches', { owner: 'acme', repo: 'widget' }),
  read('/references/labels', { owner: 'acme', repo: 'widget' }), read('/references/reviewers', { owner: 'acme', repo: 'widget' }), read('/references/reviewers', { owner: 'acme', repo: 'widget', role: 'reviewer' }), read('/references/reviewers', { owner: 'acme', repo: 'widget', role: 'assignee' }),
  read('/pr/review/state', { number: 3, owner: 'acme', repo: 'widget' }),
  walk('/api/walkthrough/pr-diff', { kind: 'pr', number: 3, sourceRepo: { owner: 'acme', repo: 'widget' } }),
  walk('/api/walkthrough/pr-file', { kind: 'pr', number: 3 }, { path: 'src/a.ts', status: 'M' }),
  walk('/api/walkthrough/pr-file', { kind: 'pr', number: 3, revision: head }, { path: 'src/a.ts', previousPath: 'old/a.ts', status: 'R' })]);
add('reads refused', [...enter(), read('/pulls/context', { number: 0 }), read('/pulls/context', { number: 'x' }), read('/pulls/context', { number: 3, owner: 'acme' }), read('/pulls/context', { number: 3, revision: 'HEAD' }),
  read('/issues/get', { number: 7, owner: 'acme' }), read('/issues/get', {}), read('/issues/comments', {}), read('/repo/branches', {}), read('/pr/review/state', { number: 3, owner: 'acme' }),
  read('/references/labels', {}), read('/references/labels', { owner: 'acme' }), read('/references/reviewers', { owner: 'acme', repo: 'widget', role: 'bad' }),
  read('/pr/status', { directory: undefined, branch: 'feature', force: 1 }), read('/pulls/list', { accountId: 'nobody' })]);

type Fault = { rule?: Rule; world?: World; suffix?: string; ask?: Record<string, unknown> };
const fault = (name: string, one: Fault) => {
  const suffix = one.suffix ?? '/pulls/list';
  const key = suffix === '/pulls/list' ? 'listChangeRequests' : suffix === '/pr/status' ? 'changeRequestStatus' : 'reviewState';
  const steps: Step[] = [...enter(), read(suffix, one.ask ?? {}, one.world ? { world: one.world } : {})];
  add(name, steps, guest({}, one.rule ? { [key]: one.rule } : {}));
};
fault('service answers not JSON', { rule: { raw: 'words' } });
fault('service answers not an envelope', { rule: { raw: { items: [], page: 1, hasMore: false } } });
fault('service answers another shape', { rule: { data: 5 } });
fault('service answers status 500', { rule: { raw: { ok: true, data: { items: [], page: 1, hasMore: false } }, status: 500 } });
fault('service answers an error with status', { rule: { error: { message: 'Too odd', code: 'ODD', status: 418 } } });
fault('service answers an error without status', { rule: { error: { message: 'Too odd' } } });
fault('service answers a write in a read', { rule: { verb: 'POST', data: { items: [], page: 1, hasMore: false } } });
fault('service answers another server', { rule: { more: { path: '//else.example/x' }, data: { items: [], page: 1, hasMore: false } } });
fault('service answers a headers wish', { rule: { more: { headers: { accept: 'text/plain', cookie: 'a' } }, data: { items: [], page: 1, hasMore: false } } });
fault('host says 401 on a read', { world: { ...world, [`GET ${site}/*`]: { status: 401, json: { message: 'no' } } } });
fault('host says 404 on a read', { world: { ...world, [`GET ${site}/*`]: { status: 404, json: { message: 'gone' } } } });
fault('host says 500 on a read', { world: { ...world, [`GET ${site}/*`]: { status: 500, json: { message: 'broken' } } } });
add('token refused later', [...enter(), read('/pulls/list', {}, { world: { ...world, [`GET ${site}/*`]: { status: 401, json: { message: 'no' } } } }), get(statusUrl(), { world }), read('/pulls/list')]);
fault('a status in another shape', { suffix: '/pr/status', ask: { branch: 'feature', force: 1 }, rule: { data: { identity: { provider: 'ext-acmegit', instance: site }, branch: 5 } } });
fault('a status for another provider', { suffix: '/pr/status', ask: { branch: 'feature', force: 1 }, rule: { data: { identity: { provider: 'gitea', instance: site }, project: null, branch: 'feature', changeRequest: null } } });
fault('a review state in another shape', { suffix: '/pr/review/state', ask: { number: 3, owner: 'acme', repo: 'widget' }, rule: { data: { connected: true } } });

// Every write kind, the questions refused before a request goes out, and the ways one fails.
const crWrites: Step[] = [
  write('/pr/create', 'key-create', { head: 'feature', base: 'main' }, { title: 'Change 9', body: 'What it does' }),
  write('/pr/create', 'key-create', { head: 'feature', base: 'main' }, { title: 'Change 9', body: 'What it does' }),
  write('/pr/create', 'key-create', { head: 'feature', base: 'main' }, { title: 'Other', body: 'What it does' }),
  write('/pr/create', 'key-create-draft', { head: 'feature', base: 'main' }, { title: 'Draft 10', draft: true }),
  write('/pr/update', 'key-update', { number: 3 }, { title: 'New title', body: 'New words' }),
  write('/pr/merge', 'key-merge', { number: 3, headSha: head }, { method: 'merge' }),
  write('/pr/merge', 'key-merge-squash', { number: 3, headSha: head }, { method: 'squash' }),
  write('/pr/merge', 'key-merge-rebase', { number: 3, headSha: head }, { method: 'rebase' }),
  write('/pr/ready', 'key-ready', { number: 4 }), write('/pr/draft', 'key-draft', { number: 3 }),
  write('/pr/comment', 'key-comment', { number: 3 }, { body: 'Words' }),
  write('/pr/comment/update', 'key-comment-update', { number: 3 }, { commentId: '50', body: 'New words' }),
  write('/pr/comment/delete', 'key-comment-delete', { number: 3 }, { commentId: '50' }),
  write('/pr/state', 'key-pr-state', { number: 3 }, { state: 'closed' }),
  write('/pr/labels', 'key-pr-labels', { number: 3 }, { labels: ['bug', 'docs'] }),
  write('/pr/reviewers', 'key-pr-reviewers', { number: 3 }, { reviewers: ['5'] }),
  write('/pr/base', 'key-pr-base', { number: 3 }, { base: 'next' }),
  write('/pr/update-branch', 'key-pr-update-branch', { number: 3, headSha: head }, { expectedHeadSha: head }),
  write('/pr/rebase', 'key-pr-rebase', { number: 3, headSha: head }, { expectedHeadSha: head }),
  write('/pr/review', 'key-review-approve', { number: 3, headSha: head }, { verdict: 'approve', body: 'Looks good' }),
  write('/pr/review', 'key-review-changes', { number: 3, headSha: head }, { verdict: 'request-changes', body: 'Fix it' }),
  write('/pr/review', 'key-review-comment', { number: 3, headSha: head }, { verdict: 'comment', body: 'Words' }),
  write('/pr/review/dismiss', 'key-review-dismiss', { number: 3 }, { reviewId: 'r-1', message: 'Old' }),
  write('/pr/review/dismiss', 'key-review-undismiss', { number: 3 }, { reviewId: 'r-1', dismissed: false }),
  write('/pr/review/comment', 'key-review-comment-line', { number: 3, headSha: head }, { path: 'src/a.ts', side: 'new', line: 4, body: 'Look' }),
  write('/pr/review/comment', 'key-review-comment-file', { number: 3, headSha: head }, { path: 'src/a.ts', body: 'Whole file' }),
  write('/pr/review/comment/update', 'key-review-comment-update', { number: 3 }, { commentId: 'd-1', body: 'Edited' }),
  write('/pr/review/comment/delete', 'key-review-comment-delete', { number: 3 }, { commentId: 'd-1' }),
  write('/pr/review/discard', 'key-review-discard', { number: 3 }),
  write('/pr/thread/reply', 'key-thread-reply', { number: 3 }, { threadId: 't-1', body: 'Reply' }),
  write('/pr/thread/resolve', 'key-thread-resolve', { number: 3 }, { threadId: 't-1', resolved: true }),
];
add('writes on change requests', [...enter(), ...crWrites]);
const issueWrites: Step[] = [
  write('/issues/comment', 'key-issue-comment', { number: 7 }, { body: 'Words' }),
  write('/issues/comment/update', 'key-issue-comment-update', { number: 7 }, { commentId: '50', body: 'New words' }),
  write('/issues/comment/delete', 'key-issue-comment-delete', { number: 7 }, { commentId: '50' }),
  write('/issues/update', 'key-issue-update', { number: 7 }, { title: 'New title', body: 'New words' }),
  write('/issues/state', 'key-issue-state', { number: 7 }, { state: 'closed' }),
  write('/issues/labels', 'key-issue-labels', { number: 7 }, { labels: ['bug', 'docs'] }),
  write('/issues/assignees', 'key-issue-assignees', { number: 7 }, { assignees: ['5'] }),
];
add('writes on issues', [...enter(), ...issueWrites]);
add('writes refused before the service', [...enter(),
  write('/pr/create', 'key-no-title', { head: 'feature', base: 'main' }, {}),
  write('/pr/merge', 'key-bad-method', { number: 3, headSha: head }, { method: 'odd' }),
  write('/pr/comment', 'key-empty-comment', { number: 3 }, { body: '  ' }),
  write('/pr/state', 'key-state-reason', { number: 3 }, { state: 'closed', reason: 'completed' }),
  write('/pr/reviewers', 'key-bad-reviewer', { number: 3 }, { reviewers: ['ann'] }),
  write('/pr/review', 'key-votes-on-verdict', { number: 3, headSha: head }, { votes: { 'Code-Review': 1 } }),
  write('/pr/review/comment', 'key-file-comment-no-head', { number: 3 }, { path: 'src/a.ts', side: 'new', line: 4, body: 'Look' }),
  write('/pr/thread/resolve', 'key-bad-thread', { number: 3 }, { threadId: 'bad id', resolved: true }),
  write('/pr/base', 'key-empty-base', { number: 3 }, { base: '' })]);
add('write target does not match', [...enter(), write('/pr/merge', 'key-target', { number: 3, headSha: head }, { method: 'merge' })],
  guest({}, { 'mutation.resolveTarget': { data: { providerTarget: { projectId: '10', number: 99 }, target: { repositoryId: '{{repositoryId}}', bindingRevision: 0, primaryRemote: 'origin', project: { id: '10', owner: 'acme', name: 'widget' }, number: 99, headSha: head } } } }));
add('write refused by host with 401', [...enter(), write('/pr/comment', 'key-write-401', { number: 3 }, { body: 'Words' }, {}, { world: { ...world, [`POST ${site}/*`]: { status: 401, json: { message: 'no' } } } }), get(statusUrl(), { world }), read('/issues/list')]);
add('write fails before any request', [...enter(), write('/pr/comment', 'key-still-failed', { number: 3 }, { body: 'Words' }), write('/pr/comment', 'key-still-failed', { number: 3 }, { body: 'Words' })],
  guest({}, { 'mutation.perform': { still: true, error: { message: 'Refused by service', code: 'NOPE', status: 422 } } }));
add('write outcome unknown and the same key again', [...enter(), write('/pr/comment', 'key-unknown', { number: 3 }, { body: 'Words' }), write('/pr/comment', 'key-unknown', { number: 3 }, { body: 'Words' })],
  guest({}, { 'mutation.perform': { verb: 'POST', error: { message: 'Lost answer', code: 'LOST', status: 500 } } }));

// Votes and revisions where the contribution declares them, and what happens where it does not.
add('votes and revisions', [...enter(), read('/pulls/context', { number: 3, owner: 'acme', repo: 'widget', revision: head }), read('/pulls/context', { number: 3, owner: 'acme', repo: 'widget', revision: 'HEAD' }),
  walk('/api/walkthrough/pr-diff', { kind: 'pr', number: 3, revision: head }),
  write('/pr/review', 'key-vote', { number: 3, headSha: head }, { votes: { 'Code-Review': 2, Verified: 1 }, body: 'Ship it' }),
  write('/pr/review', 'key-vote-message', { number: 3, headSha: head }, { body: 'Words' }),
  write('/pr/review', 'key-verdict', { number: 3, headSha: head }, { verdict: 'approve' }),
  write('/pr/review', 'key-bad-votes', { number: 3, headSha: head }, { votes: { 'bad label': 1 } }),
  write('/pr/review', 'key-no-head', { number: 3 }, { votes: { 'Code-Review': 1 } }),
  write('/pr/review', 'key-empty-vote', { number: 3, headSha: head }, { votes: {} })], guest({}, {}, { capabilities: caps({ reviewModel: 'votes' }) }));
add('without revisions', [...enter(), read('/pulls/context', { number: 3, owner: 'acme', repo: 'widget', revision: head }), walk('/api/walkthrough/pr-diff', { kind: 'pr', number: 3, revision: head })],
  guest({}, {}, { capabilities: caps({ revisions: false }) }));
add('capabilities turned off', [...enter(), get('/api/source-control/providers'), read('/pulls/list'), read('/issues/list'), read('/repo/upstream'), read('/repo/branches', { owner: 'acme', repo: 'widget' }),
  read('/references/labels', { owner: 'acme', repo: 'widget' }), read('/references/reviewers', { owner: 'acme', repo: 'widget' }), read('/pr/review/state', { number: 3, owner: 'acme', repo: 'widget' }),
  write('/pr/merge', 'key-off-merge', { number: 3, headSha: head }, { method: 'merge' }), write('/pr/review', 'key-off-review', { number: 3, headSha: head }, { verdict: 'approve' }),
  write('/pr/comment', 'key-off-comment', { number: 3 }, { body: 'Words' }), write('/pr/review/comment', 'key-off-draft', { number: 3, headSha: head }, { path: 'src/a.ts', side: 'new', line: 4, body: 'Look' }),
  write('/issues/update', 'key-off-issue', { number: 7 }, { title: 'New title' }), walk('/api/walkthrough/pr-diff', { kind: 'pr', number: 3 })],
  guest({}, {}, { capabilities: caps({ issues: false, reviews: false, changeRequestPatch: false, labels: false, reviewers: false, comments: false, merge: false, state: false, projects: false, reviewDrafts: undefined, reviewDismiss: undefined, reviewUndismiss: undefined }) }));

add('addresses not served', [...enter(),
  send('POST', `${T}/auth/start?${instanceQ()}`, {}), send('POST', `${T}/auth/complete?${instanceQ()}`, { flowId: 'x' }), send('POST', `${T}/auth/ssh-url?${instanceQ()}`, { sshUrl: 'git@forge.example.com' }),
  get(`${T}/me?${instanceQ()}`), send('POST', `${T}/references/across`, {}),
  read('/references', { kind: 'issue' }), read('/references/detail', { kind: 'item', number: 7, owner: 'acme', repo: 'widget' }), read('/references/status', { pulls: 'acme/widget#3' }),
  read('/uploads/0123456789abcdef/a.png', { owner: 'acme', repo: 'widget' }),
  send('POST', `${T}/pr/thread/start`, { directory: '/p/project', repositoryId: '{{repository}}', provider: 'ext-acmegit', instance: site, accountId: '{{account}}', bindingRevision: 0, primaryRemote: 'origin', idempotencyKey: 'key-thread-start', target: { project: { owner: 'acme', name: 'widget' }, number: 3 }, body: 'x' }),
  send('POST', `${T}/discussions/comment`, { directory: '/p/project', repositoryId: '{{repository}}', provider: 'ext-acmegit', instance: site, accountId: '{{account}}', bindingRevision: 0, primaryRemote: 'origin', idempotencyKey: 'key-discussion', target: { project: { owner: 'acme', name: 'widget' }, number: 3 }, body: 'x' })]);

// People of this host are known by a name, not by a number.
add('reviewers by name', [look, login(), takeAccount, ...[['ann', 'bob'], ['5'], ['a\nb'], ['x'.repeat(257)], []].map((reviewers, i) => write('/pr/reviewers', `key-by-name-${i}`, { number: 3 }, { reviewers }))],
  guest({}, {}, { limits: { commentMaxLength: 1000, reviewerId: 'login', labelsMax: 10, reviewersMax: 5 } }));
export default out;
export { guest as host };
