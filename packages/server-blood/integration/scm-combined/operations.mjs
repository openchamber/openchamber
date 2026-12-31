// Run in a private network namespace with only loopback and an absolute server path.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as httpsServer } from 'node:https';
import { networkInterfaces } from 'node:os';
import { createInterface } from 'node:readline';
import { createVariants } from './create-variants.mjs';

const tls = process.argv.includes('--github');
const createOnly = process.argv.includes('--create');
const variants = process.argv.includes('--variants');
const parentFixture = { fault: '', posts: 0 };
const records = [];
let reviewFailure;
assert(Object.entries(networkInterfaces()).every(([name, addresses]) =>
  name === 'lo' && addresses.every(address => address.internal || (tls && address.address === '11.0.0.1'))));
const directory = mkdtempSync('/tmp/opencode/scm-test-');
const home = mkdtempSync('/tmp/opencode/oc-profile-');
const token = randomUUID();
const env = {
  HOME: home, PATH: '', OPENCHAMBER_LOCAL_DIRECTORY: directory, OPENCHAMBER_LOCAL_PROFILE: home,
  OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_GIT_WRITES: '1', OPENCHAMBER_LOCAL_GIT_EMPTY_SESSIONS: '1',
  XDG_CONFIG_HOME: home, GIT_CONFIG_NOSYSTEM: '1', OPENCHAMBER_DATA_DIR: home,
};
const git = (...args) => execFileSync('/usr/bin/git', args, { cwd: directory, env });
const providers = ['gerrit', 'gitlab', 'gitea', 'forgejo'];
if (tls) providers.push('github');
const sha = 'a'.repeat(40);
const changeId = `I${'d'.repeat(40)}`;
let localSha;
let draft = false;
let head = sha;
let writes = 0;
let requests = 0;
const reviewed = [];
const merged = [];
const comments = [];
const interruptedComments = new Map();
const draftTitles = new Map();
let githubDraft = false;
let active;
let origin;
let server;
let exit;
let instance;
async function posted(req) {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  return JSON.parse(raw);
}
async function handle(req, res) {
  requests++;
  if (variants && req.method === 'POST') parentFixture.posts++;
  const { pathname } = new URL(req.url, instance);
  const path = decodeURIComponent(pathname);
  const auth = req.headers.authorization;
  const record = async () => {
    assert.equal(req.method, 'POST');
    const body = await posted(req);
    records.push({ path, body });
    return body;
  };
  const reply = data => {
    res.setHeader('content-type', 'application/json');
    res.end((path.startsWith('/a/') || path === '/config/server/version' ? ")]}'\n" : '') + JSON.stringify(data));
  };
  const comment = async provider => {
    assert.equal(req.method, 'POST');
    const { body } = await posted(req);
    if (body === 'lost response') {
      assert(!interruptedComments.has(provider));
      interruptedComments.set(provider, true);
      return res.destroy();
    }
    assert.equal(body, `hello ${provider}`);
    comments.push(provider);
    return reply({ id: 8 });
  };
  if (req.socket.encrypted) {
    if (path === '/user' && auth === 'Bearer github-second-fake') return reply({ login: 'other', id: 22 });
    assert.equal(auth, 'Bearer github-fake');
    const user = { login: 'eve', id: 21 };
    if (path === '/user') return reply(user);
    if (path.endsWith('/issues/7/comments')) return comment('github');
    if (path === '/graphql') {
      const { query, variables } = await posted(req);
      for (const action of ['convertPullRequestToDraft', 'markPullRequestReadyForReview']) {
        if (!query.includes(action)) continue;
        assert.equal(variables.pullRequestId, 'PR_7');
        githubDraft = action === 'convertPullRequestToDraft';
        return reply({ data: { [action]: { pullRequest: { id: 'PR_7', isDraft: githubDraft } } } });
      }
      if (query.includes('BoundStatus')) return reply({ data: {
        viewer: { databaseId: user.id }, repository: { nameWithOwner: 'team/github',
          pullRequest: { number: 7, state: 'MERGED', title: 'github', headRefOid: sha, isDraft: false } },
      } });
      assert.match(query, /PENDING/);
      return reply({ data: { repository: { pullRequest: { reviews: { nodes: [] } } } } });
    }
    if (path.endsWith('/merge-async')) {
      assert.equal((await posted(req)).sha, sha);
      merged.push('github');
      return reply({ status: 'merged' });
    }
    if (path.endsWith('/reviews')) {
      if (createOnly) {
        const { event } = await record();
        return reply({ state: event === 'COMMENT' ? 'COMMENTED' : 'CHANGES_REQUESTED' });
      }
      const body = await posted(req);
      assert.equal(body.commit_id, sha);
      assert.equal(body.event, 'APPROVE');
      reviewed.push('github');
      return reply({ state: 'APPROVED' });
    }
    const repo = { name: 'github', owner: { login: 'team' }, html_url: 'https://github.com/team/github' };
    const parent = { name: 'github-base', owner: { login: 'upstream' }, html_url: 'https://github.com/upstream/github-base' };
    if (path === '/repos/team/github') return reply({ ...repo, fork: true, parent });
    const base = path.startsWith('/repos/upstream/') ? parent : repo;
    const issue = path.includes('/issues');
    const item = { user, title: 'github', number: 7, node_id: 'PR_7', state: 'open', draft: githubDraft, merged: false,
      html_url: `${base.html_url}/${issue ? 'issues' : 'pull'}/7`,
      head: { ref: 'topic', sha: head, repo }, base: { ref: 'main', repo: base } };
    assert.match(path, /^\/repos\/(team\/github|upstream\/github-base)\/(issues|pulls)(\/7)?$/);
    if (path.endsWith('/pulls') && req.method === 'POST') {
      const { title, draft } = await record();
      return reply({ ...item, title, draft: draft ?? false });
    }
    return reply(path.endsWith('/7') ? item : [item]);
  }
  if (path === '/config/server/version') { assert(!auth); return reply('3.10.9'); }
  if (path.startsWith('/a/')) {
    if (path === '/a/accounts/self' && auth === `Basic ${Buffer.from('other:gerrit-second-fake').toString('base64')}`) {
      return reply({ _account_id: 19, username: 'other' });
    }
    assert.equal(auth, `Basic ${Buffer.from('bob:gerrit-fake').toString('base64')}`);
    const change = {
      _number: 7, project: 'team/gerrit', branch: 'main', subject: 'patch', status: 'NEW',
      change_id: changeId, work_in_progress: draft, current_revision: head,
      revisions: { [head]: { _number: 2 }, [localSha]: { _number: 1 } }, owner: { _account_id: 3 },
    };
    if (path === '/a/accounts/self') return reply({ _account_id: 9, username: 'bob' });
    if (path === '/a/projects/team/gerrit/branches/') return reply([{ ref: 'HEAD' }, { ref: 'refs/heads/main' }]);
    if (path === '/a/projects/team/gerrit/HEAD') return reply('refs/heads/main');
    if (path.endsWith('/related')) return reply({ changes: [7, 6].map(n => ({
      _change_number: n, _revision_number: 1, project: 'team/gerrit', status: 'NEW', commit: { subject: `Layer ${n}` },
    })) });
    if (path === '/a/changes/') return reply([change]);
    if (path === '/a/changes/team/gerrit~7') return reply(change);
    if (path.endsWith('/drafts') && req.method === 'GET') return reply({ file: [{ id: 'my-draft', message: 'mine', patch_set: 2 }] });
    if (path.endsWith('/comments')) return reply({});
    if (path.endsWith('/wip')) {
      assert(!draft);
      draft = true;
      server.kill('SIGKILL');
      return;
    }
    if (path.endsWith('/ready')) {
      draft = false;
      res.writeHead(204);
      return res.end();
    }
    if (path.endsWith(`/revisions/${sha}/review`)) {
      if (createOnly) return reply({ labels: (await record()).labels });
      writes++;
      const body = await posted(req);
      assert.equal(body.labels['Code-Review'], 2);
      assert.equal(body.drafts, 'PUBLISH_ALL_REVISIONS');
      if (body.message === 'interrupted') return res.destroy();
      return reply({ labels: body.labels });
    }
    if (path.endsWith('/submit')) { writes++; return reply({ ...change, status: 'MERGED' }); }
  }
  if (path === '/api/graphql') {
    assert.equal(auth, 'Bearer gitlab-fake');
    const body = await record();
    assert.match(body.query, /mergeRequestRequestChanges\s*\(\s*input:\s*\{\s*projectPath:\s*\$path,\s*iid:\s*\$iid/);
    delete body.query;
    const result = reviewFailure === 'verdict' ? { errors: ['Reviewer not found'] } : { mergeRequest: { iid: '7' }, errors: [] };
    return reply({ data: { mergeRequestRequestChanges: result } });
  }
  if (path.startsWith('/api/v4/')) {
    if (path === '/api/v4/user' && auth === 'Bearer gitlab-second-fake') return reply({ username: 'other', id: 20 });
    assert.equal(auth, 'Bearer gitlab-fake');
    if (path === '/api/v4/user') return reply({ username: 'eve', id: 10 });
    const project = `${instance}/team/gitlab`;
    if (path === '/api/v4/projects/team/gitlab') return reply({ id: 11, path_with_namespace: 'team/gitlab', web_url: project,
      ...(variants && { forked_from_project: { id: 31 } }) });
    const parent = `${instance}/upstream/gitlab-base`;
    if (path === '/api/v4/projects/31') return reply({ id: parentFixture.fault === 'id' ? 32 : 31,
      path_with_namespace: 'upstream/gitlab-base', web_url: parentFixture.fault === 'url' ? `${parent}-other` : parent });
    if (path.startsWith('/api/v4/projects/11/')) {
      const kind = path.split('/')[5];
      if (path.endsWith('/issues/7/notes')) return comment('gitlab');
      if (path.endsWith('/merge_requests/7/notes')) {
        await record();
        if (reviewFailure === 'note') res.statusCode = 422;
        return reply(reviewFailure === 'note' ? { message: 'Rejected' } : { id: 8 });
      }
      if (path.endsWith('/draft_notes')) return reply([]);
      if (path.endsWith('/approve')) {
        assert.equal((await posted(req)).sha, sha);
        reviewed.push('gitlab');
        return reply({ approved: true });
      }
      if (path.endsWith('/7') && req.method === 'PUT') draftTitles.set('gitlab', (await posted(req)).title);
      const title = draftTitles.get('gitlab') ?? 'gitlab';
      const item = { iid: 7, project_id: 11, title, web_url: `${project}/-/${kind}/7`, state: 'opened',
        labels: [], source_branch: 'topic', target_branch: 'main', source_project_id: 11, target_project_id: 11,
        draft: title.startsWith('Draft: '), sha: head };
      if (path.endsWith('/merge')) {
        assert.equal((await posted(req)).sha, sha);
        merged.push('gitlab');
        return reply({ ...item, state: 'merged' });
      }
      if (path.endsWith('/merge_requests') && req.method === 'POST') {
        const { title, target_project_id } = await record();
        return reply({ ...item, title, draft: title.startsWith('Draft: '), ...(target_project_id === '31' && {
          web_url: `${parent}/-/merge_requests/7`, project_id: 31, target_project_id: 31,
        }) });
      }
      return reply(path.endsWith('/7') ? item : [item]);
    }
  }
  if (path.startsWith('/api/v1/')) {
    if (path === '/api/v1/user' && auth === `token ${active}-second-fake`) return reply({ login: 'other', id: 17 });
    if (path === '/api/v1/version') return reply({ version: active === 'forgejo' ? '9.0+gitea-1.22.1' : '1.22.1' });
    const name = variants || path === '/api/v1/user' ? active : path.split('/')[5];
    assert.equal(auth, `token ${name}-fake`);
    if (path === '/api/v1/user') return reply({ login: 'ann', id: 7 });
    const fork = path.startsWith('/api/v1/repos/upstream/');
    const project = fork ? `${instance}/upstream/${name}-base` : `${instance}/team/${name}`;
    if (path === '/api/v1/repositories/31') return reply({ id: parentFixture.fault === 'id' ? 32 : 31,
      owner: { login: 'upstream' }, name: `${name}-base`, full_name: `upstream/${name}-base`,
      html_url: `${instance}/upstream/${name}-base${parentFixture.fault === 'url' ? '-other' : ''}` });
    if (path.endsWith('/issues/7/comments')) return comment(name);
    if (path === `/api/v1/repos/team/${name}`) return reply({
      id: 13, owner: { login: 'team' }, name, full_name: `team/${name}`, html_url: project,
      ...(variants && { parent: { id: 31 } }),
    });
    if (path.endsWith('/reviews')) {
      if (req.method === 'GET') return reply([]);
      if (createOnly) {
        await record();
        return reply({ id: 21 });
      }
      const review = await posted(req);
      assert.equal(review.event, 'APPROVED');
      assert.equal(review.commit_id, sha);
      reviewed.push(name);
      return reply({ id: 21 });
    }
    const kind = path.split('/')[6];
    if (path.endsWith('/merge')) {
      assert.equal((await posted(req)).head_commit_id, sha);
      merged.push(name);
      res.writeHead(204);
      return res.end();
    }
    if (path.endsWith('/7') && req.method === 'PATCH') draftTitles.set(name, (await posted(req)).title);
    const item = { number: 7, title: draftTitles.get(name) ?? name, state: 'open', html_url: `${project}/${kind}/7`,
      merged: merged.includes(name),
      head: { ref: 'topic', sha: head, repo: { id: 13 } }, base: { ref: 'main', repo: { id: fork ? 31 : 13 } } };
    if (path.endsWith('/pulls') && req.method === 'POST') return reply({ ...item, title: (await record()).title });
    return reply(path.endsWith('/7') ? item : [item]);
  }
  res.writeHead(404);
  res.end('{}');
}
const fixture = createServer(handle);
const github = tls && httpsServer({
  cert: readFileSync('/tmp/opencode/fixture.pem'), key: readFileSync('/tmp/opencode/fixture.key'),
}, handle);
process.on('exit', () => { if (server?.exitCode === null) server.kill('SIGTERM'); });

async function start() {
  server = spawn(process.argv[2], [], { env });
  exit = once(server, 'exit');
  const line = await createInterface({ input: server.stderr })[Symbol.asyncIterator]().next();
  origin = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(line.value)?.[1];
  assert(origin);
}
async function stop() {
  if (server && server.exitCode === null) { server.kill('SIGTERM'); await exit; }
}
async function ask(route, body, expected = 200) {
  const response = await fetch(`${origin}/api/source-control/${route}`, {
    method: body ? 'POST' : 'GET', body: JSON.stringify(body),
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  });
  const data = await response.json();
  assert(!JSON.stringify(data).includes('-fake'));
  console.log(route.split('?')[0], response.status, data.code ?? '');
  assert.equal(response.status, expected);
  return data;
}

async function exerciseCreate(provider, context, otherAccount) {
  const project = { owner: 'team', name: provider };
  const target = { project, head: 'topic', base: 'main' };
  const mutate = async (action, input, expected, status = 200) => {
    const path = `${provider}/pr/${action}?instance=${encodeURIComponent(context.instance)}`;
    const request = { ...context, provider, idempotencyKey: randomUUID(), ...input };
    const start = records.length;
    const data = await ask(path, request, status);
    const replay = await ask(path, request, status);
    assert.deepEqual(records.slice(start), expected);
    if (status !== 200) {
      assert.equal(data.code, 'SOURCE_CONTROL_MUTATION_FAILED');
      assert.equal(replay.code, data.code);
      return;
    }
    assert.equal(data.replayed, false);
    assert.equal(replay.replayed, true);
    assert.deepEqual(replay.result, data.result);
    assert.deepEqual(replay.target, data.target);
    assert.equal(data.target.number, action === 'create' && provider === 'gitlab' ? undefined : 7);
    assert.equal(data.actor.provider, provider);
    assert.equal(data.target.primaryRemote, provider);
    return data.result;
  };
  if (provider === 'gerrit') {
    for (const votes of [{ 'Code-Review': -2 }, { 'Code-Review': -1 }, { 'Code-Review': 0 }, { 'Code-Review': 1 }, {}]) {
      const body = `Review ${votes['Code-Review'] ?? 'comment'}`;
      const result = await mutate('review', { target: { project, number: 7, headSha: sha }, body, votes }, [{
        path: `/a/changes/team/gerrit~7/revisions/${sha}/review`,
        body: { message: body, labels: votes, drafts: 'PUBLISH_ALL_REVISIONS' },
      }]);
      assert.equal(result.commented, true);
    }
    return;
  }
  const title = `Create ${provider}`;
  const description = 'First line\nSecond line';
  const create = { target, title, body: description, draft: true, headRemote: provider };
  const before = requests;
  await ask(`${provider}/pr/create?instance=${encodeURIComponent(context.instance)}`, {
    ...context, ...create, provider, idempotencyKey: randomUUID(), accountId: otherAccount,
  }, 401);
  assert.equal(requests, before);
  const github = provider === 'github';
  const gitlab = provider === 'gitlab';
  const pulls = gitlab ? '/api/v4/projects/11/merge_requests' : `${github ? '' : '/api/v1'}/repos/team/${provider}/pulls`;
  const created = await mutate('create', create, [{ path: pulls, body: gitlab ? {
    source_branch: 'topic', target_branch: 'main', title: `Draft: ${title}`, description, target_project_id: '11',
  } : {
    head: 'topic', base: 'main', body: description, title: github ? title : `WIP: ${title}`, ...(github && { draft: true }),
  } }]);
  assert.deepEqual(created, {});
  const review = { target: { ...target, number: 7, headSha: sha } };
  const graph = { path: '/api/graphql', body: {
    variables: { path: 'team/gitlab', iid: '7' },
  } };
  const note = body => ({ path: `${pulls}/7/notes`, body: { body } });
  for (const verdict of ['comment', 'request-changes']) {
    const body = `${provider} ${verdict}`;
    const event = verdict === 'comment' ? 'COMMENT' : 'REQUEST_CHANGES';
    const expected = gitlab ? [note(body)] : [{ path: `${pulls}/7/reviews`, body: { body, event, commit_id: sha } }];
    if (gitlab && verdict === 'request-changes') expected.unshift(graph);
    const result = await mutate('review', { ...review, body, verdict }, expected);
    assert.equal(result.commented, true);
  }
  if (gitlab) {
    const changes = { ...review, verdict: 'request-changes' };
    assert.equal((await mutate('review', changes, [graph])).commented, false);
    reviewFailure = 'verdict';
    await mutate('review', { ...changes, body: 'skip' }, [graph], 422);
    reviewFailure = 'note';
    assert.equal((await mutate('review', { ...changes, body: 'reject' }, [graph, note('reject')])).commented, false);
    reviewFailure = undefined;
  }
}

try {
  if (github) {
    github.listen(443, '11.0.0.1');
    await once(github, 'listening');
  }
  fixture.listen(0, '127.0.0.1');
  await once(fixture, 'listening');
  instance = `http://127.0.0.1:${fixture.address().port}`;
  const query = `?instance=${encodeURIComponent(instance)}`;
  writeFileSync(`${home}/.gitconfig`, '[user]\nname = Local\nemail = local@example.invalid\n');
  git('init', '-q', '-b', 'main');
  git('-c', 'user.name=Local', '-c', 'user.email=local@example.invalid', 'commit', '-q', '--allow-empty',
    '-m', 'Fixture', '-m', `Change-Id: ${changeId}`);
  localSha = git('rev-parse', 'HEAD').toString().trim();
  git('remote', 'add', 'origin', 'https://git.test/team/one.git');
  for (const name of providers) git('remote', 'add', name,
    name === 'github' ? 'https://github.com/team/github.git' : `${instance}/${name === 'gerrit' ? 'a/' : ''}team/${name}.git`);
  await start();
  const contexts = {};
  const second = {};
  let revision = 0;
  for (const provider of providers) {
    active = provider;
    const credentials = { token: `${provider}-fake` };
    if (provider === 'gerrit') credentials.username = 'bob';
    const host = provider === 'github' ? 'github.com' : instance;
    const authQuery = `?instance=${encodeURIComponent(host)}`;
    await ask(`${provider}/auth/token${authQuery}${provider === 'github' ? '' : '&allowInsecureHttp=1'}`, credentials);
    const { accounts: [{ credentialId: accountId }] } = await ask(`${provider}/auth/accounts${authQuery}`);
    contexts[provider] = { instance: host, accountId, primaryRemote: provider, directory };
    credentials.token = `${provider}-second-fake`;
    if (provider === 'gerrit') credentials.username = 'other';
    await ask(`${provider}/auth/token${authQuery}${provider === 'github' ? '' : '&allowInsecureHttp=1'}`, credentials);
    const { accounts } = await ask(`${provider}/auth/accounts${authQuery}`);
    assert.equal(accounts.length, 2);
    second[provider] = accounts.find(row => row.credentialId !== accountId).credentialId;
    assert(second[provider]);
  }
  await stop();
  await start();
  const { repositoryId } = await ask(`repository-context?directory=${directory}`);
  for (const provider of providers) {
    const selected = { provider, instance: contexts[provider].instance, accountId: contexts[provider].accountId, primaryRemote: provider };
    const binding = await ask('binding/provider', { directory, expectedRepositoryId: repositoryId, expectedRevision: revision,
      operation: 'add', provider: selected });
    revision = binding.revision;
    contexts[provider].repositoryId = repositoryId;
  }
  await stop();
  await start();
  const exercise = async provider => {
    active = provider;
    const context = { ...contexts[provider], bindingRevision: revision };
    if (variants) {
      if (provider !== 'gerrit') await createVariants(provider, context, second[provider], ask, records, parentFixture);
      return;
    }
    if (createOnly) return exerciseCreate(provider, context, second[provider]);
    const args = new URLSearchParams(context);
    args.set('accountId', second[provider]);
    const before = requests;
    await ask(`${provider}/pulls/list?${args}&page=1`, undefined, 401);
    assert.equal(requests, before);
    args.set('accountId', context.accountId);
    if (provider !== 'gerrit') {
      const issues = await ask(`${provider}/issues/list?${args}&page=1`);
      assert.equal(issues.items[0].title, provider);
      const target = { number: 7, project: { owner: 'team', name: provider } };
      const input = { ...context, provider, target, body: `hello ${provider}`, idempotencyKey: randomUUID() };
      const route = `${provider}/issues/comment?instance=${encodeURIComponent(context.instance)}`;
      assert.equal((await ask(route, input)).replayed, false);
      assert.equal((await ask(route, input)).replayed, true);
      await ask(route, { ...input, body: 'different' }, 409);
      assert.equal(comments.filter(name => name === provider).length, 1);
      const lost = { ...input, body: 'lost response', idempotencyKey: randomUUID() };
      assert.equal((await ask(route, lost, 409)).code, 'SOURCE_CONTROL_MUTATION_OUTCOME_UNKNOWN');
      assert(interruptedComments.has(provider));
      await stop();
      await start();
      assert.equal((await ask(route, lost, 409)).code, 'SOURCE_CONTROL_MUTATION_OUTCOME_UNKNOWN');
    }
    const list = await ask(`${provider}/pulls/list?${args}&page=1`);
    assert.equal(list.items[0].headSha, sha);
    assert.equal(list.items[0].project.remoteName, provider);
    if (provider !== 'gerrit') {
      const target = { number: 7, project: { owner: 'team', name: provider }, head: 'topic', base: 'main', headSha: sha };
      for (const action of ['draft', 'ready']) {
        const change = { ...context, provider, target, idempotencyKey: randomUUID() };
        const path = `${provider}/pr/${action}?instance=${encodeURIComponent(context.instance)}`;
        assert((await ask(path, change)).result[action]);
        if (provider === 'github') assert.equal(githubDraft, action === 'draft');
        else {
          const prefix = provider === 'gitlab' ? 'Draft: ' : 'WIP: ';
          assert.equal(draftTitles.get(provider), action === 'draft' ? prefix + provider : provider);
        }
      }
      const input = { ...context, provider, target, verdict: 'approve', idempotencyKey: randomUUID() };
      const review = `${provider}/pr/review?instance=${encodeURIComponent(context.instance)}`;
      head = 'c'.repeat(40);
      await ask(review, input, 409);
      assert(!reviewed.includes(provider));
      head = sha;
      input.idempotencyKey = randomUUID();
      assert.equal((await ask(review, input)).replayed, false);
      assert.equal((await ask(review, input)).replayed, true);
      assert.equal(reviewed.filter(name => name === provider).length, 1);
      const merge = { ...context, provider, target, method: 'merge', idempotencyKey: randomUUID() };
      const route = `${provider}/pr/merge?instance=${encodeURIComponent(context.instance)}`;
      assert((await ask(route, merge)).result.merged);
      assert((await ask(route, merge)).replayed);
      assert.equal(merged.filter(name => name === provider).length, 1);
    }
  };
  for (const provider of providers) {
    try { await exercise(provider); }
    catch (error) {
      console.error(provider, error.message, error.stack.split('\n').find(line => line.includes('at exercise')));
      process.exitCode = 1;
    } finally { head = sha; }
  }
  if (!createOnly && !variants) await exerciseGerrit();
  async function exerciseGerrit() {
  const context = { ...contexts.gerrit, bindingRevision: revision };
  assert.equal((await ask(`gerrit/repo/upstream?${new URLSearchParams(context)}`)).isFork, false);
  const status = await ask(`gerrit/pr/status?${new URLSearchParams(context)}&branch=main`);
  assert.equal(status.localRevision.uploadedAs, 1);
  assert.equal(status.changeRequest.number, 7);
  assert.deepEqual(status.stack.layers.map(layer => layer.number), [6, 7]);
  const args = new URLSearchParams({ ...context, owner: 'team', repo: 'gerrit' });
  assert.deepEqual((await ask(`gerrit/repo/branches?${args}`)).branches, ['main']);
  const state = await ask(`gerrit/pr/review/state?${args}&number=7`);
  assert.equal(state.draft.comments[0].id, 'my-draft');
  const target = { project: { owner: 'team', name: 'gerrit' }, number: 7, headSha: sha };
  const vote = { ...context, provider: 'gerrit', target, idempotencyKey: randomUUID(), votes: { 'Code-Review': 2 } };
  const review = `gerrit/pr/review${query}`;
  head = 'b'.repeat(40);
  assert.equal((await ask(review, vote, 409)).code, 'SOURCE_CONTROL_MUTATION_TARGET_MISMATCH');
  assert.equal(writes, 0);
  head = sha;
  vote.idempotencyKey = randomUUID();
  assert.equal((await ask(review, vote)).replayed, false);
  assert.equal((await ask(review, vote)).replayed, true);
  const interrupted = { ...vote, body: 'interrupted', idempotencyKey: randomUUID() };
  await ask(review, interrupted, 409);
  await stop();
  await start();
  assert.equal((await ask(review, interrupted, 409)).code, 'SOURCE_CONTROL_MUTATION_OUTCOME_UNKNOWN');
  assert.equal(writes, 2);
  const makeDraft = { ...context, provider: 'gerrit', target, idempotencyKey: randomUUID() };
  await assert.rejects(ask(`gerrit/pr/draft${query}`, makeDraft), /fetch failed/);
  await exit;
  assert(draft);
  await start();
  const recovered = await ask(`gerrit/pr/draft${query}`, makeDraft);
  assert(recovered.replayed && recovered.result.draft);
  await ask(`gerrit/pr/ready${query}`, { ...makeDraft, idempotencyKey: randomUUID() });
  assert(!draft);
  const submit = { ...context, provider: 'gerrit', target, idempotencyKey: randomUUID(), method: 'submit' };
  assert((await ask(`gerrit/pr/merge${query}`, submit)).result.merged);
  assert.equal(writes, 3);
  }
} finally {
  await stop();
  fixture.close();
  if (github) github.close();
  for (const path of [home, directory]) rmSync(path, { recursive: true, force: true });
}
