import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { createInterface } from 'node:readline';

assert.ok(Object.values(networkInterfaces()).flat().every(link => link.internal));
const base = mkdtempSync('/tmp/opencode/oc-tree-');
const profile = mkdtempSync('/tmp/opencode/oc-profile-');
const foreign = mkdtempSync('/tmp/opencode/oc-profile-');
const main = `${base}/main`, home = `${base}/home`;
const git = (root, ...args) => execFileSync('/usr/bin/git', args, { cwd: root, encoding: 'utf8',
  env: { HOME: home, GIT_CONFIG_NOSYSTEM: '1', PATH: '/usr/bin:/bin' } }).trim();
const read = path => readFileSync(path, 'utf8');
const digest = createHash('sha256').update(`${main}/.git`).digest('hex');
const root = `${profile}/worktrees/${digest}`, book = `${profile}/worktrees-${digest}.json`;
const token = randomUUID();
const seen = new Set();
let origin, child, exit;
async function stop() {
  if (!child) return;
  child.kill('SIGTERM');
  assert.equal((await exit)[0], 0);
  child = undefined;
}
async function launch(owner = profile, empty = true, fault = false, core = null, bound = false) {
  await stop();
  const env = {
    HOME: home, PATH: '', OPENCHAMBER_LOCAL_DIRECTORY: main, OPENCHAMBER_LOCAL_PROFILE: owner,
    OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_GIT_WRITES: '1',
    OPENCHAMBER_LOCAL_GIT_EMPTY_SESSIONS: empty ? '1' : '',
    LD_PRELOAD: fault ? process.argv[3] : undefined,
  };
  if (bound) Object.assign(env, {
    HOME: owner, XDG_CONFIG_HOME: owner, GIT_CONFIG_NOSYSTEM: '1',
    OPENCHAMBER_DATA_DIR: owner,
  });
  if (core) Object.assign(env, {
    OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '1',
    OPENCHAMBER_LOCAL_OPENCODE_PORT: String(core.address().port),
    OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: 'Basic Zml4dHVyZTpsb2NhbA==',
  });
  child = spawn(process.argv[2], [], { env });
  exit = once(child, 'exit');
  const line = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
  origin = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(line.value)?.[1];
  assert.ok(origin);
}
async function ask(op, body, directory = main, status = 200, folder = '') {
  const [method, route] = op.split(' ');
  const headers = { 'content-type': 'application/json' };
  if (folder) headers['x-opencode-directory'] = folder;
  if (status !== 401) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${origin}/api/git/worktrees${route ? `/${route}` : ''}?directory=${encodeURIComponent(directory)}`,
    { method, headers, body: JSON.stringify(body) });
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const data = await res.json();
  assert.equal(res.status, status, `${op}: ${res.status} ${data.error ?? ''}`);
  seen.add(op);
  return data;
}
try {
  mkdirSync(home);
  writeFileSync(`${home}/.gitconfig`, '[user]\nname = Fixture\nemail = fixture@example.invalid\n');
  git(base, 'init', '-q', '-b', 'main', main);
  writeFileSync(`${main}/f`, 'original\n');
  writeFileSync(`${main}/.gitignore`, 'ignored\n');
  git(main, 'add', '.');
  git(main, 'commit', '-qm', 'initial');
  const original = git(main, 'rev-parse', 'HEAD');
  writeFileSync(`${main}/.git/hooks/post-checkout`, `#!/bin/sh\ntouch '${base}/hook'\n`, { mode: 0o700 });
  await launch();
  const request = { worktreeName: 'Topic one', branchName: 'topic' };
  const retry = { worktreeName: 'Topic one', mode: 'existing', existingBranch: 'topic' };
  await ask('POST', request, main, 401);
  assert.ok((await ask('POST validate', request)).ok);
  const preview = await ask('POST preview', request);
  assert.equal(preview.path, `${root}/Topic-one`);
  const sibling = (await ask('POST', { branchName: 'second', worktreeName: 'sibling' })).path;
  writeFileSync(`${sibling}/keep`, 'keep');
  const first = await ask('POST', { ...request, startCommand: `touch ${base}/forbidden` });
  const path = first.path, target = { directory: path };
  assert.equal(path, preview.path);
  assert.equal(first.bootstrapStatus.status, 'pending');
  await launch();
  const failed = await ask('GET bootstrap-status', undefined, path);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.errorCode, 'RUNTIME_UNSUPPORTED');
  assert.ok(!existsSync(`${base}/forbidden`) && !existsSync(`${base}/hook`));
  await ask('DELETE checked', target);
  assert.ok(!existsSync(path));
  assert.equal((await ask('POST', retry)).path, path);
  assert.equal((await ask('GET bootstrap-status', undefined, path)).status, 'ready');
  await ask('PUT title', { title: 'Review' }, path);
  await ask('PUT pin', { pinned: true, list: 'active' }, path);
  assert.match(git(main, 'config', 'branch.topic.openchamberPinned'), / active$/);
  await ask('GET checkout-trust', undefined, path, 409);
  await ask('POST checkout-trust', { decision: 'run', digest: 'fake' }, path, 409);
  await ask('GET submodule-work', undefined, path);
  await ask('POST teardown', target);
  await ask('POST teardown', { ...target, teardownCommand: `touch ${base}/forbidden` }, main, 500);
  const snapshot = await ask('POST snapshot', { ref: 'refs/openchamber/runs/r1/item' }, path);
  assert.equal(git(main, 'show', '-s', '--format=%ae', snapshot.commit), 'snapshot@openchamber.local');
  const archive = { id: 'keep', ...target };
  await launch(profile, false);
  await ask('DELETE checked', { ...target, release_allowed: true }, main, 409);
  await ask('POST archives', archive, main, 409);
  await launch(foreign);
  await ask('GET bootstrap-status', undefined, path, 403);
  await ask('DELETE', { ...target, discardChanges: true }, main, 403);
  assert.equal(read(`${path}/f`), 'original\n');
  await launch();
  await ask('GET bootstrap-status', undefined, path, 403, foreign);
  await ask('DELETE', { directory: main }, main, 403);
  for (const file of ['late', 'ignored']) {
    writeFileSync(`${path}/${file}`, 'keep');
    await ask('DELETE checked', target, main, 500);
    if (file === 'ignored') await ask('POST archives', archive, main, 500);
    assert.equal(read(`${path}/${file}`), 'keep');
    rmSync(`${path}/${file}`);
  }
  git(path, 'init', '-q', 'nested');
  await ask('POST archives', archive, main, 500);
  await ask('DELETE checked', target, main, 500);
  assert.ok(existsSync(`${path}/nested/.git`));
  rmSync(`${path}/nested`, { recursive: true });
  if (process.argv[3]) {
    await launch(profile, true, true);
    await ask('DELETE checked', target, main, 500);
    assert.equal(read(`${path}/ignored`), 'late');
    rmSync(`${path}/ignored`);
    const partial = (await ask('POST', { branchName: 'partial', worktreeName: 'partial' })).path;
    writeFileSync(`${partial}/f`, 'before move');
    const race = { directory: partial, id: 'interrupted' };
    const failure = await ask('POST archives', race, main, 500);
    assert.equal(failure.code, 'WORKTREE_ARCHIVE_PARTIAL');
    const ref = 'refs/openchamber/archive/interrupted';
    const saved = git(main, 'rev-parse', ref);
    assert.equal(git(main, 'show', `${ref}:f`), 'before move');
    await launch();
    await ask('POST archives', race, main, 500);
    assert.equal(git(main, 'rev-parse', ref), saved);
    assert.equal(read(`${partial}/f`), 'late');
    await ask('POST archives', { ...race, id: 'latest' });
    assert.equal(git(main, 'show', 'refs/openchamber/archive/latest:f'), 'late');
    await ask('DELETE archives', { id: 'interrupted' });
    await ask('DELETE archives', { id: 'latest' });
  }
  writeFileSync(`${path}/f`, 'index\n');
  git(path, 'add', 'f');
  writeFileSync(`${path}/f`, 'working\n');
  writeFileSync(`${path}/new`, 'untracked\n');
  await ask('POST archives', archive);
  assert.ok(!existsSync(path));
  await launch();
  assert.equal((await ask('GET archives')).archives[0].id, 'keep');
  await launch(foreign);
  await ask('DELETE archives', { id: 'keep' }, main, 403);
  await launch();
  await ask('POST', retry);
  const exclude = `${main}/.git/info/exclude`;
  const previous = read(exclude);
  writeFileSync(exclude, `${previous}\nnew\n`);
  writeFileSync(`${path}/new`, 'ignored collision');
  const kept = git(main, 'rev-parse', 'refs/openchamber/archive/keep');
  assert.equal((await ask('POST archives/restore', { id: 'keep' }, path, 409)).code, 'WORKTREE_ARCHIVE_NOT_APPLIED');
  assert.equal(read(`${path}/new`), 'ignored collision');
  assert.equal(git(main, 'rev-parse', 'refs/openchamber/archive/keep'), kept);
  rmSync(`${path}/new`);
  writeFileSync(exclude, previous);
  await ask('POST archives/restore', { id: 'keep' }, path);
  assert.equal(git(path, 'show', ':f'), 'index');
  assert.equal(read(`${path}/f`), 'working\n');
  assert.equal(read(`${path}/new`), 'untracked\n');
  await ask('POST archives', archive);
  await ask('DELETE archives', { id: 'keep' });
  assert.deepEqual((await ask('GET archives')).archives, []);
  await ask('POST', retry);
  await stop();
  const journal = JSON.parse(read(book));
  journal.entries.find(row => row.path === path).status = 'pending';
  writeFileSync(book, JSON.stringify(journal));
  await launch();
  const unknown = await ask('GET bootstrap-status', undefined, path);
  assert.equal(unknown.errorCode, 'OUTCOME_UNKNOWN');
  await launch();
  assert.deepEqual(await ask('GET bootstrap-status', undefined, path), unknown);
  await ask('DELETE', target);
  assert.ok(!existsSync(path) && !existsSync(`${base}/forbidden`) && !existsSync(`${base}/hook`));
  assert.equal(read(`${sibling}/keep`), 'keep');
  assert.equal(git(main, 'rev-parse', 'HEAD'), original);
  assert.equal(git(main, 'status', '--porcelain'), '');
  assert.equal(seen.size, 17);
  const external = mkdtempSync('/tmp/opencode/oc-profile-');
  let busy = 'active', checkout, evictions = 0;
  const core = createServer((req, res) => {
    assert.equal(req.headers.authorization, 'Basic Zml4dHVyZTpsb2NhbA==');
    const url = new URL(req.url, 'http://localhost');
    const row = { id: 'ses_child', location: { directory: `${checkout}/nested` } };
    const reply = data => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(data));
    };
    switch (url.pathname) {
      case '/api/session/active':
        return reply({ data: busy === 'active' ? { ses_child: {} } : {}, partial: busy === 'partial' });
      case '/api/session/ses_child': return reply({ data: row });
      case '/api/session': {
        const archived = url.searchParams.get('archived') === 'true';
        const second = url.searchParams.get('cursor') === 'second';
        const outside = { id: 'ses_parent', location: { directory: main } };
        return reply({ data: archived ? (second ? [row] : [outside]) : [],
          cursor: { next: archived && !second ? 'second' : null } });
      }
      case '/api/session/ses_child/inbox':
        return reply({ data: busy === 'input' ? [{ type: 'prompt' }] : [] });
      case '/api/session/ses_parent/inbox':
        return reply({ data: busy === 'move' ? [{ type: 'move', payload: row }] : [] });
      case '/api/debug/location':
        if (req.method === 'GET') return reply([row.location]);
        assert.equal(req.method, 'DELETE');
        evictions++;
        if (busy === 'late') busy = 'active';
        res.writeHead(204).end();
        return;
      case '/api/pty':
        return reply({ data: busy === 'terminal' && url.searchParams.get('location[directory]') === row.location.directory
          ? [{ status: 'running' }] : [] });
      default: res.writeHead(404).end();
    }
  });
  core.listen(0, '127.0.0.1');
  await once(core, 'listening');
  try {
    await launch(external, false, false, core);
    checkout = (await ask('POST', { branchName: 'external', worktreeName: 'external' })).path;
    for (busy of ['active', 'partial', 'input', 'move', 'terminal']) {
      await ask('DELETE checked', { directory: checkout }, main, 409);
      assert.equal(read(`${checkout}/f`), 'original\n');
      assert.equal(evictions, 0);
    }
    busy = 'late';
    await ask('DELETE checked', { directory: checkout }, main, 500);
    assert.equal(read(`${checkout}/f`), 'original\n');
    busy = '';
    await ask('DELETE checked', { directory: checkout });
    assert.equal(existsSync(checkout), false);
    assert.equal(evictions, 4);
    console.log('TREE: external Core active child, incomplete inventory, archived queue, move, terminal, late arrival and release');
  } finally {
    await stop();
    core.close();
    rmSync(external, { recursive: true, force: true });
  }
  const author = mkdtempSync('/tmp/opencode/oc-profile-');
  const hash = value => createHash('sha256').update(value).digest('base64url');
  const store = (file, value) => writeFileSync(`${author}/${file}`, JSON.stringify(value), { mode: 0o600 });
  const admin = `${main}/.git`;
  const { dev, ino, birthtimeNs } = statSync(admin, { bigint: true });
  const repositoryId = `repo_${hash(`${admin}\0${dev}\0${ino}`)}`;
  const destination = `${author}/worktrees/${digest}/review`;
  const seed = `${base}/fork`;
  git(base, 'init', '-q', '-b', 'topic', seed);
  writeFileSync(`${seed}/f`, 'private fork\n');
  git(seed, 'add', '.');
  git(seed, 'commit', '-qm', 'private');
  let head = git(seed, 'rev-parse', 'HEAD');
  assert.throws(() => execFileSync('/usr/bin/git', ['cat-file', '-e', head], {
    cwd: main, env: { HOME: home, GIT_CONFIG_NOSYSTEM: '1' }, stdio: 'ignore',
  }), { status: 1 });
  const secret = randomUUID();
  let interrupt = 'endpoint', uploads = 0;
  const serveFork = async (req, res) => {
    const github = context.provider === 'github';
    const host = context.instance;
    const originUrl = github ? `https://${host}` : host;
    if (req.url.startsWith('/author/app.git/')) {
      if (github) assert.equal(req.headers.host, host);
      const username = github ? 'x-access-token' : context.provider === 'gitlab' ? 'oauth2' : 'reader';
      assert.ok(req.headers.authorization === `Basic ${Buffer.from(`${username}:${secret}`).toString('base64')}`);
      const ad = req.method === 'GET' && req.url === '/author/app.git/info/refs?service=git-upload-pack';
      assert.ok(ad || (req.method === 'POST' && req.url === '/author/app.git/git-upload-pack'));
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      if (!ad) uploads++;
      const pack = execFileSync('/usr/bin/git', ['upload-pack', '--stateless-rpc', ...(ad ? ['--advertise-refs'] : []), '.'],
        { cwd: seed, env: { HOME: home, GIT_CONFIG_NOSYSTEM: '1', PATH: '/usr/bin:/bin' }, input: Buffer.concat(chunks) });
      res.setHeader('content-type', `application/x-git-upload-pack-${ad ? 'advertisement' : 'result'}`);
      return res.end(ad ? Buffer.concat([Buffer.from('001e# service=git-upload-pack\n0000'), pack]) : pack);
    }
    assert.equal(req.method, 'GET');
    res.setHeader('content-type', 'application/json');
    if (context.provider === 'gitlab') {
      assert.ok(req.headers.authorization === `Bearer ${secret}`);
      if (req.url === '/api/v4/projects/1/merge_requests/7') return res.end(JSON.stringify({
        iid: 7, target_project_id: 1, source_project_id: 2, sha: head, source_branch: 'topic',
      }));
      assert.ok(['/api/v4/projects/1', '/api/v4/projects/2'].includes(req.url));
      const id = Number(req.url.at(-1)), path = `${id === 1 ? 'team' : 'author'}/app`;
      return res.end(JSON.stringify({ id, path_with_namespace: path, web_url: `${instance}/${path}`,
        http_url_to_repo: `${instance}/${path}.git`, ssh_url_to_repo: `git@127.0.0.1:${path}.git` }));
    }
    assert.ok(req.headers.authorization === `${github ? 'Bearer' : 'token'} ${secret}`);
    const project = (id, login) => ({ id, name: 'app', owner: { login },
      html_url: `${originUrl}/${login}/app`, clone_url: `${originUrl}/${login}/app.git` });
    if (github) {
      const cloud = host === 'github.com';
      assert.equal(req.headers.host, cloud ? 'api.github.com' : host);
      const api = `${cloud ? '' : '/api/v3'}/repos/team/app`;
      if (req.url === api) return res.end(JSON.stringify(project(1, 'team')));
      assert.equal(req.url, `${api}/pulls/7`);
      return res.end(JSON.stringify({ number: 7, base: { repo: project(1, 'team') },
        head: { repo: project(2, 'author'), ref: 'topic', sha: head } }));
    }
    const pull = { number: 7, base: { repo_id: 1 }, head: {
      repo_id: 2, repo: project(2, 'author'), ref: 'topic', sha: head,
    } };
    if (interrupt === 'endpoint') pull.head.repo.clone_url = `${instance}/other/app.git`;
    if (interrupt === 'pending' && existsSync(destination)) {
      assert.ok(!existsSync(`${author}/git-contributor-provenance.json`));
      child.kill('SIGKILL');
      return;
    }
    if (interrupt === 'moved' && existsSync(destination)) pull.head.sha = '0'.repeat(40);
    if (req.url === '/api/v1/repos/team/app') res.end(JSON.stringify(project(1, 'team')));
    else if (req.url === '/api/v1/repos/team/app/pulls/7') res.end(JSON.stringify(pull));
    else res.writeHead(404).end();
  };
  const forge = createServer(serveFork);
  // The isolated HTTPS harness supplies a private CA and host mappings.
  const tls = process.argv[4];
  const secure = tls && createTlsServer({ cert: read(`${tls}/fixture.pem`), key: read(`${tls}/fixture.key`) }, serveFork);
  forge.listen(0, '127.0.0.1');
  await once(forge, 'listening');
  const instance = `http://127.0.0.1:${forge.address().port}`;
  const remote = `${instance}/author/app.git`;
  const displayUrl = `${instance}/team/app.git`;
  const accountId = 'occred:v1:forgejo:fixture';
  const context = { provider: 'forgejo', instance, accountId, primaryRemote: 'origin',
    repositoryId, directory: main, bindingRevision: 1 };
  const changeRequestSource = { context, project: { id: '1', owner: 'team', name: 'app' },
    number: 7, expectedHeadSha: head, requestedRemoteName: 'pr-author' };
  const fork = { mode: 'existing', branchName: 'review', worktreeName: 'review', changeRequestSource,
    existingBranch: 'remotes/pr-author/topic', startCommand: `touch ${base}/forbidden` };
  try {
    const config = read(`${admin}/config`).split('[branch ')[0];
    writeFileSync(`${admin}/config`, config);
    git(main, 'remote', 'add', 'origin', displayUrl);
    mkdirSync(`${author}/repository-identities`, { mode: 0o700 });
    store(`repository-identities/${hash(admin)}.json`, { version: 1, repositoryId, ino: String(ino),
      birthtimeMs: Number(birthtimeNs / 1000000000n) * 1000 + Number(birthtimeNs % 1000000000n) / 1000000 });
    const bind = ({ provider, accountId, instance }) => {
      const displayUrl = git(main, 'remote', 'get-url', 'origin'), fingerprint = hash(displayUrl);
      const auth = {
        activeCredentialId: accountId, credentials: [{ credentialId: accountId, providerUserId: `${instance}#3`,
          revision: 1, source: 'pat', status: 'valid', [provider === 'github' ? 'accessToken' : 'token']: secret,
          user: { id: 3, login: 'reader' } }],
      };
      if (instance === 'github.com') store('github-auth.json', { version: 2, ...auth });
      else store('source-control-auth.json', { version: 5, providers: { [provider]: { instances: { [instance]: auth } } } });
      const topology = JSON.stringify([{ name: 'origin', fetch: fingerprint, push: fingerprint }]);
      store('source-control-bindings.json', { version: 2, repositories: { [repositoryId]: { revision: 1,
        binding: { repositoryId, revision: 1, configRevision: hash(`repository-config-v2\0${repositoryId}\0${topology}`),
          state: 'bound', remotes: [], auxiliary: [], providers: [{ provider, instance,
            accountId, primaryRemote: 'origin', readiness: 'ready', endpoint: { displayUrl, fingerprint } }] } } } });
    };
    bind(context);
    const startAuthor = () => launch(author, true, false, null, true);
    await startAuthor();
    await ask('POST', { ...fork, changeRequestSource: { ...changeRequestSource,
      context: { ...context, bindingRevision: 2 } } }, main, 403);
    await ask('POST', fork, main, 409);
    assert.equal(uploads, 0);
    interrupt = 'pending';
    await assert.rejects(ask('POST', fork));
    assert.ok(child.killed, 'the provider was never rechecked after checkout');
    const [, signal] = await exit;
    child = undefined;
    assert.equal(signal, 'SIGKILL');
    assert.equal(uploads, 1);
    assert.equal(read(`${destination}/f`), 'private fork\n');
    interrupt = '';
    await startAuthor();
    await ask('POST', { ...fork, startCommand: 'true' }, main, 409);
    assert.ok(!existsSync(`${author}/git-contributor-provenance.json`));
    assert.equal((await ask('POST', fork)).provenance.trust, 'untrusted');
    assert.equal(git(main, 'remote', 'get-url', 'pr-author'), remote);
    await ask('DELETE checked', { directory: destination, deleteLocalBranch: true });
    assert.equal(existsSync(destination), false);
    assert.equal(uploads, 1);
    console.log('TREE: bound private fork, upload-pack, kill before provenance, exact re-entry and cleanup');
    await stop();
    git(main, 'config', '--remove-section', 'remote.pr-author');
    interrupt = 'moved';
    await startAuthor();
    const failed = await ask('POST', fork, main, 409);
    assert.equal(failed.code, 'CONTRIBUTOR_RECOVERY_REQUIRED');
    assert.equal(failed.recovery.path, destination);
    assert.equal(read(`${destination}/f`), 'private fork\n');
    interrupt = '';
    await startAuthor();
    assert.equal((await ask('GET bootstrap-status', undefined, destination)).status, 'failed');
    await ask('POST', { ...fork, startCommand: 'true' }, main, 409);
    const resumed = await ask('POST', fork);
    assert.equal(resumed.path, destination);
    assert.equal(resumed.provenance.trust, 'untrusted');
    assert.equal(resumed.bootstrapStatus.status, 'ready');
    const trust = await ask('GET checkout-trust', undefined, destination);
    assert.equal(trust.state, 'awaiting-trust');
    assert.ok(trust.actions.some(action => action.kind === 'setup-command'));
    assert.ok(!JSON.stringify(trust).includes(base));
    await ask('POST checkout-trust', { decision: 'run', digest: 'stale' }, destination, 409);
    assert.equal((await ask('POST checkout-trust', { decision: 'skip', digest: trust.digest }, destination)).state, 'skipped');
    assert.equal(existsSync(`${base}/forbidden`), false);
    await ask('DELETE checked', { directory: destination, deleteLocalBranch: true });
    assert.equal(existsSync(destination), false);
    assert.deepEqual(JSON.parse(read(`${author}/git-contributor-provenance.json`)).records, []);
    assert.equal(git(main, 'rev-parse', 'refs/remotes/pr-author/topic'), head);
    console.log('TREE: contributor interrupted after add, restart, changed setup rejected, untrusted resume, checked cleanup');
    const peers = ['gitea', 'gitlab'];
    if (secure) {
      secure.listen(443, '11.0.0.1');
      await once(secure, 'listening');
      peers.push('github.com', 'enterprise.test');
    }
    for (const peer of peers) {
      const provider = peer.includes('.') ? 'github' : peer;
      await stop();
      git(main, 'remote', 'remove', 'pr-author');
      if (provider === 'github') {
        context.instance = peer;
        git(main, 'remote', 'set-url', 'origin', `https://${peer}/team/app.git`);
      }
      writeFileSync(`${seed}/f`, peer);
      git(seed, 'commit', '-qam', peer);
      head = git(seed, 'rev-parse', 'HEAD');
      changeRequestSource.expectedHeadSha = head;
      context.provider = provider;
      context.accountId = `occred:v1:${provider}:fixture`;
      bind(context);
      const before = uploads;
      await startAuthor();
      assert.equal((await ask('POST', fork)).provenance.trust, 'untrusted');
      assert.equal(uploads, before + 1);
      assert.equal(read(`${destination}/f`), peer);
      assert.equal(git(main, 'rev-parse', 'refs/remotes/pr-author/topic'), head);
      await ask('DELETE checked', { directory: destination, deleteLocalBranch: true });
      assert.equal(existsSync(destination), false);
      console.log(`TREE: ${peer} verified binding, authenticated fresh head, checked cleanup`);
    }
  } finally {
    await stop();
    forge.close();
    if (secure) secure.close();
    rmSync(author, { recursive: true, force: true });
  }
  console.log('TREE: 17 routes, failed and interrupted setup, retry, pin, staged and working archive, owner, sibling, ignored and nested files');
} finally {
  await stop();
  for (const path of [base, profile, foreign]) rmSync(path, { recursive: true, force: true });
}
