import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';

const [ours, reference, modules] = process.argv.slice(2).map(path => resolve(path));
const express = createRequire(join(modules, 'consumer.js'))('express');
process.env.OPENCHAMBER_ACCOUNT_API_URL = 'http://127.0.0.1:9';
const home = mkdtempSync(join(tmpdir(), 'oc-machine-home-'));
Object.assign(process.env, { HOME: home, XDG_DATA_HOME: join(home, 'data'), XDG_CONFIG_HOME: join(home, 'config') });
process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';
Object.assign(process.env, { GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@local.test', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@local.test',
  GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z' });
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const outcome = async run => {
  try { return { value: await run() ?? null }; } catch (error) {
    return { name: error.constructor.name, code: error.code, status: error.status, message: error.message };
  }
};
const quiet = { info() {}, warn() {} };

async function surface(load) {
  const result = {};
  for (const name of ['account-consent', 'account-machines', 'enrolment-claim', 'extension', 'intake', 'machine-access', 'move-coordinator', 'move-durability', 'move-participant',
    'move-security', 'move-session', 'moved-sessions', 'node-call', 'opencode-move', 'provision', 'provision-jobs', 'secret-answer', 'send-project', 'server', 'signed-envelope']) {
    const module = await load(name);
    result[name] = Object.keys(module).sort().map(key => {
      const value = module[key];
      const isFunction = value instanceof Function;
      const isClass = isFunction && Function.prototype.toString.call(value).startsWith('class ');
      const literal = Object(value) === value ? null : value;
      return [key, Object.prototype.toString.call(value), isFunction ? value.length : null, literal, isClass ? Object.getPrototypeOf(value).name : null];
    });
  }
  return result;
}
async function pure(load) {
  const { newSessionId, rewriteSessionPaths, inlineOutsideSources, rewriteExport } = await load('move-session');
  const { cloneRequestFor, withoutCredentials } = await load('send-project');
  const { insideRoot } = await load('intake');
  const { hubConsented } = await load('account-consent');
  const { movePeerSchema } = await load('move-participant');
  const moves = [['/a', '/x'], ['/a/b', '/deep "q"\\z'], ['/ї', '/є ж'], ['/same', '/same'], ['/long/path', '']];
  const odd = {
    plain: '/a/one', deep: '/a/b/two', exact: '/a/b', near: '/ab', uni: '/ї/😀', quote: '/a/"x"\\y\n', key: { '/a/key': '/a/v' }, __proto__: null,
    list: ['/a', 1.5, -0, 1e21, 1e-7, null, true, '', '/', 'file:///a/b/c%20d?x=/a#/a', 'file:///a/%E2%82%AC', 'file:///a/%zz/q', 'file:///other', 'file:///same/x', 'file://'],
    lone: '/a/\ud83d', loneKey: { '\udc00': '/a/\udc00' }, numeric: { 2: '/a', 1: '/a/b' }, colon: '/a:', long: '/long/path/z', nested: [[['/a/b/c']]],
  };
  const same = { text: 'nothing to move' };
  const bare = Object.assign(Object.create(null), { source: { type: 'uri', uri: 'file:///out/bare' } });
  const messages = [same, { files: 'no' }, { files: [
    { source: { type: 'uri', uri: 'file:///a/in' }, n: 1 }, { source: { type: 'uri', uri: 'file:///out/x' }, n: 2 }, { source: { type: 'uri', uri: 'file:///a%2Fb' } },
    { source: { type: 'inline' } }, { source: { type: 'uri', uri: 'https://a/b' } }, null, 'file:///out', [1], { source: { type: 'uri', uri: 'file:///%zz' } }, bare ] }];
  const inlined = inlineOutsideSources(messages, ['/a']);
  const exported = { info: { id: 'ses_1', title: '/a/title', location: { directory: '/a/b' }, time: { idle: 5, busy: 9 },
    metadata: { other: '/a', openchamber: { movedTo: { x: 1 }, turnSigns: { waiting: { at: 3 } }, keep: '/a/k' } } }, messages: [{ files: messages[2].files, path: '/a/m' }] };
  const profiles = [
    { id: 'p1', transport: 'account', account: { provider: 'github', instance: 'https://GitHub.com', accountId: '1' }, extra: 1 },
    { id: 'p2', transport: 'ssh', sshCredentialId: 'key' }, { id: 'p3', transport: 'anonymous' }, { id: 'p4' }, { id: 'p5', account: null, transport: 'ssh' }];
  const clones = [];
  for (const url of ['git@github.com:o/r.git', 'https://github.com/o/r', 'ssh://git@host/o/r', 'HTTPS://x/y', 'c:/x']) {
    for (const defaultIdentityId of [null, 'p1', 'p2', 'p3', 'p4', 'p5', 'gone']) for (const identity of ['github.com/o/r', 'host:22/o/r', '']) {
      clones.push(cloneRequestFor({ url, identity, profiles, defaultIdentityId, destinationPath: '/p' }));
    }
  }
  const twin = cloneRequestFor({ url: 'https://github.com/o/r', identity: 'github.com/o/r', profiles, defaultIdentityId: null, destinationPath: '/p' });
  const ids = [1000, 1000, 1001, 0].map(at => newSessionId(at));
  const actions = ['plan', 'projects', 'capture', 'stage', 'nothing'].map(action => movePeerSchema.safeParse({ action, sessionId: 'ses_12345678' }).error?.issues.map(({ code, path }) => ({ code, path })));
  return {
    rewritten: rewriteSessionPaths(odd, moves), order: Object.keys(rewriteSessionPaths(odd, moves)), empty: [undefined, null, '/a', 3].map(value => rewriteSessionPaths(value, moves)),
    none: rewriteSessionPaths(odd, []), inlined, identity: [inlined[0] === same, inlined[1] === messages[1], inlined[2].files[0] === messages[2].files[0], inlined[2] === messages[2]],
    exported: rewriteExport(exported, moves, 'ses_2', { from: '/a' }), bare: rewriteExport({ info: { id: 'a' }, messages: [] }, moves, 'b', null),
    clones, shared: [twin.credentialAccount === profiles[0].account, twin.providerAccount === profiles[0].account],
    urls: ['https://u:p@h/x?q#f', 'http://h', 'git@h:x', 'https://', 'HTTPS://U@H/x'].map(withoutCredentials),
    ids: ids.map(id => id.slice(0, 16)), wellFormed: ids.every(id => /^ses_[0-9a-f]{12}[0-9A-Za-z]{14}$/.test(id)), fraction: await outcome(() => newSessionId(1.5)),
    paths: await Promise.all(['a/b', '../x', '/abs', 'C:\\x', 'a\\..\\..\\b', '.', '.git/x', 'a/.git', 'a/../b', ''].map(path => outcome(() => insideRoot('/root/p', path)))),
    consent: [null, 'pairing', 'password', 'passkey', 'desktop', 'account-grant', 'other'].map(authMethod => hubConsented({ authMethod })), actions,
  };
}

function* names(root, prefix = '') {
  for (const entry of readdirSync(join(root, prefix), { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)) {
    if (entry.name === '.git') continue;
    const name = join(prefix, entry.name);
    if (entry.isDirectory()) yield* names(root, name);
    else yield [name, (lstatSync(join(root, name)).mode & 0o777).toString(8), entry.isFile() ? readFileSync(join(root, name), 'base64') : 'link'];
  }
}
function repositories(root) {
  git(root, 'init', '-q', '--bare', '-b', 'main', 'origin.git');
  const seed = join(root, 'seed');
  git(root, 'clone', '-q', join(root, 'origin.git'), 'seed');
  git(seed, 'checkout', '-q', '-b', 'main');
  for (const [name, text] of [['a.txt', 'one\n'], ['b.txt', 'b\n'], ['dir/c.txt', 'c\n'], ['.gitignore', '.env*\nnode_modules\n*.log\n']]) {
    mkdirSync(dirname(join(seed, name)), { recursive: true });
    writeFileSync(join(seed, name), text);
  }
  git(seed, 'add', '-A'); git(seed, 'commit', '-qm', 'one'); git(seed, 'push', '-q', 'origin', 'main');
  const first = git(seed, 'rev-parse', 'HEAD');
  git(seed, 'checkout', '-q', '-b', 'feature/x');
  writeFileSync(join(seed, 'a.txt'), 'two\n');
  git(seed, 'commit', '-qam', 'two'); git(seed, 'push', '-q', 'origin', 'feature/x');
  return { seed, first, second: git(seed, 'rev-parse', 'HEAD') };
}
async function checkouts(load) {
  const { prepareCheckout, restoreMoveCheckout, inspectMoveCheckout, registerMachineIntakeRoutes } = await load('intake');
  const { readCheckoutState } = await load('move-session');
  const { listCarryCandidates, readCarriedFiles, originOf } = await load('send-project');
  const { createProjectIdFromPath: createProjectId } = await load('../projects/project-id');
  const result = {};
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'oc-machine-work-')));
  process.env.OPENCHAMBER_DATA_DIR = join(base, 'data');
  const plain = value => JSON.parse(JSON.stringify(value ?? null).replaceAll(base, '/base').replace(/\/base\/(case-\d+)-\w+/g, '/base/$1'));
  let count = 0;
  async function scenario(name, prepare, input, after) {
    const root = join(base, `case-${++count}`);
    mkdirSync(root);
    const { seed, first, second } = repositories(root);
    const project = join(root, 'there');
    git(root, 'clone', '-q', join(root, 'origin.git'), 'there');
    const facts = { root, seed, project, first, second };
    prepare?.(facts);
    const seen = [];
    const request = { directory: project, branch: 'feature/x', commit: second, patch: null, untracked: [], ...input?.(facts) };
    const answer = await outcome(() => prepareCheckout(request, rollback => { seen.push(structuredClone(rollback)); after?.(facts, rollback); }, request.platform));
    const state = () => ({ branches: git(project, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads').split('\n'),
      trees: git(project, 'worktree', 'list', '--porcelain').split('\n').filter(line => /^(worktree|branch|HEAD)/.test(line)),
      status: git(project, 'status', '--porcelain'), files: [...names(project)], config: git(project, 'config', '--local', '--list').split('\n').filter(line => line.startsWith('branch.')) });
    const row = { answer, seen, state: state() };
    if (answer.value) {
      const target = answer.value.directory;
      row.target = { status: git(target, 'status', '--porcelain'), head: git(target, 'rev-parse', 'HEAD'), files: [...names(target)] };
      row.read = await outcome(() => readCheckoutState(target));
      row.again = (await outcome(() => prepareCheckout({ ...request, destination: 'existing', branch: git(target, 'branch', '--show-current') }))).code ?? 'same';
      const last = seen.findLast(Boolean);
      if (last) {
        row.restored = await outcome(() => restoreMoveCheckout(last));
        row.after = state();
        row.gone = existsSync(target);
      }
    }
    row.inspected = await outcome(() => inspectMoveCheckout(project, request.branch, request.commit));
    result[name] = plain(row);
  }
  const base64 = text => Buffer.from(text).toString('base64');
  const change = ({ root, second }) => {
    const work = join(root, 'seed');
    git(work, 'checkout', '-q', second);
    writeFileSync(join(work, 'a.txt'), 'changed\n');
    writeFileSync(join(work, 'bin'), Buffer.from([0, 1, 255, 0]));
    git(work, 'rm', '-q', 'b.txt'); git(work, 'mv', 'dir/c.txt', 'moved.txt'); git(work, 'add', 'bin');
    return { patch: Buffer.from(execFileSync('git', ['-C', work, 'diff', '--binary', '-M', 'HEAD'])).toString('base64'),
      untracked: [{ path: 'new/deep/file', content: base64('new'), mode: 0o755 }, { path: 'plain', content: base64('plain') }] };
  };
  const held = ({ project, first }) => { git(project, 'checkout', '-q', '-b', 'feature/x', first); };
  await scenario('new branch', null, null);
  await scenario('new branch with changes', null, change);
  await scenario('derived worktree', null, facts => ({ ...change(facts), destination: 'worktree' }));
  await scenario('derived names', ({ project }) => { git(project, 'branch', 'feature/x-moved-taken'); git(project, 'checkout', '-q', '-b', 'feature/x', 'origin/feature/x'); }, () => ({ destination: 'worktree' }));
  await scenario('no branch', null, () => ({ branch: null }));
  await scenario('existing local branch', ({ project, first }) => git(project, 'branch', 'feature/x', first), change);
  await scenario('held branch', held, change);
  await scenario('held branch unchanged', held, null);
  await scenario('dirty', facts => { held(facts); writeFileSync(join(facts.project, 'a.txt'), 'own\n'); }, null);
  await scenario('dirty at commit', facts => { git(facts.project, 'checkout', '-q', 'feature/x'); writeFileSync(join(facts.project, 'a.txt'), 'own\n'); }, change);
  await scenario('diverged', facts => { held(facts); writeFileSync(join(facts.project, 'z'), 'z'); git(facts.project, 'add', '-A'); git(facts.project, 'commit', '-qm', 'z'); }, null);
  await scenario('diverged branch', ({ project, first }) => { git(project, 'checkout', '-q', '-b', 'feature/x', first); writeFileSync(join(project, 'z'), 'z'); git(project, 'add', '-A'); git(project, 'commit', '-qm', 'z'); git(project, 'checkout', '-q', 'main'); }, null);
  await scenario('name clash', ({ project }) => git(project, 'branch', 'feature'), null);
  await scenario('missing commit', null, () => ({ commit: 'a'.repeat(40) }));
  await scenario('unreachable', ({ project, root }) => git(project, 'remote', 'set-url', 'origin', join(root, 'gone.git')), () => ({ commit: 'b'.repeat(40) }));
  await scenario('not a root', null, ({ project }) => ({ directory: join(project, 'dir') }));
  await scenario('large file', null, () => ({ untracked: [{ path: 'big', content: base64('x'.repeat(1048577)) }] }));
  await scenario('large total', null, () => ({ untracked: Array.from({ length: 9 }, (_, index) => ({ path: `f${index}`, content: base64('x'.repeat(1000000)) })) }));
  await scenario('windows', null, () => ({ untracked: [{ path: 'x', content: '' }], platform: 'win32' }));
  await scenario('escape', null, () => ({ untracked: [{ path: '../x', content: '' }] }));
  await scenario('through link', ({ root, second }) => { const seed = join(root, 'seed'); git(seed, 'checkout', '-q', 'feature/x'); execFileSync('ln', ['-s', '..', join(seed, 'out')]); git(seed, 'add', '-A'); git(seed, 'commit', '-qm', second.slice(0, 4)); git(seed, 'push', '-q', 'origin', 'feature/x'); },
    ({ seed }) => ({ commit: git(seed, 'rev-parse', 'HEAD'), untracked: [{ path: 'out/x', content: '' }] }));
  await scenario('file exists', held, () => ({ untracked: [{ path: 'a.txt', content: '' }] }));
  await scenario('bad patch', held, () => ({ patch: base64('not a patch') }));
  await scenario('patch for another base', held, () => ({ patch: base64('diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-nope\n+yes\n') }));
  let failures = 0;
  await scenario('refused rollback', held, change, () => { if (++failures === 2) throw Object.assign(new Error('journal'), { code: 'journal' }); });

  const root = join(base, 'files');
  mkdirSync(root);
  const { seed } = repositories(root);
  for (const [name, text] of [['.env', 'A'], ['.env.example', 'B'], ['dir/.env.local', 'C'], ['b.log', 'D'], ['A.log', 'E'], ['node_modules/x', 'F'], ['.envrc', 'G'], ['big.log', 'x'.repeat(1048577)]]) {
    mkdirSync(dirname(join(seed, name)), { recursive: true });
    writeFileSync(join(seed, name), text);
  }
  chmodSync(join(seed, '.env'), 0o600);
  execFileSync('ln', ['-s', '/etc/hostname', join(seed, 'link.log')]);
  result.candidates = await outcome(() => listCarryCandidates(seed));
  result.candidatesOutside = await outcome(() => listCarryCandidates(root));
  for (const pick of [[], ['.env', 'dir/.env.local'], ['a.txt'], ['../x'], ['link.log'], ['big.log'], ['gone.log'], Array(101).fill('.env')]) {
    result[`carried ${pick.length} ${pick[0]}`] = await outcome(() => readCarriedFiles(seed, pick));
  }
  git(seed, 'remote', 'set-url', 'origin', 'https://user:secret@github.com/Owner/Repo.git?x=1');
  result.origin = await outcome(() => originOf(seed));
  git(seed, 'remote', 'add', 'other', 'https://example.org/a/b'); git(seed, 'remote', 'remove', 'origin');
  result.single = await outcome(() => originOf(seed));
  git(seed, 'remote', 'remove', 'other');
  result.unnamed = await outcome(() => originOf(seed));
  result.outside = await outcome(() => originOf(root));

  const app = express();
  const projects = [];
  registerMachineIntakeRoutes(app, { express, async registerProject(find) { const item = await find(projects); if (!projects.includes(item)) projects.push(item); return item; } });
  await serving(app, async call => {
    const path = '/api/openchamber/node/projects/register';
    result.registered = plain([await call('POST', path, { directory: seed, label: ' L ' }), await call('POST', path, { directory: `${seed}/` }), await call('POST', path, { directory: root }),
      await call('POST', path, {}), projects.map(({ id, addedAt, lastOpenedAt, ...item }) => ({ ...item, same: addedAt === lastOpenedAt, id: id === createProjectId(item.path) }))].map(row => row.body?.project ? { ...row, body: { project: { path: row.body.project.path, id: row.body.project.id === createProjectId(seed) } } } : row));
  });
  rmSync(base, { recursive: true, force: true });
  return result;
}
async function serving(app, run) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise(done => server.once('listening', done));
  try {
    await run(async (method, path, body, headers = {}) => {
      const answer = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method, headers: { ...body !== undefined && { 'content-type': 'application/json' }, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: answer.status, cache: answer.headers.get('cache-control'), body: await answer.json().catch(() => null) };
    });
  } finally {
    server.closeAllConnections();
    await new Promise(done => server.close(done));
  }
}

async function setup(load) {
  const { provisionWithAccount, ProvisionError } = await load('provision');
  const { createProvisionJobs } = await load('provision-jobs');
  const consent = '/api/openchamber/node/account-consent/request';
  const account = '/api/openchamber-account';
  const signIn = state => ({ available: true, reachable: true, accounts: [], signIn: state && { userCode: 'AB', verificationUri: 'u', verificationUriComplete: null, expiresAt: 5, state } });
  const signedIn = { available: true, reachable: true, accounts: [{ id: 'acc/1', email: 'a@local.test' }], signIn: null };
  const keys = (state, extra = {}) => ({ accounts: [{ accountId: 'acc/1', keys: state, syncs: true, enrolment: null, enrolmentEnded: null, error: null, ...extra }] });
  const enrolment = (match, matchConfirmed = false) => ({ enrolment: { code: 'C', expiresAt: 9, link: 'l', check: 7, match, matchConfirmed } });
  const space = (state, lastSyncedAt = 1, extra = {}) => ({ state, lastSyncedAt, deferred: [1, 2], skipped: [], ...extra });
  const sync = (namespaces, kinds = {}, extra = {}) => ({ configured: true, policy: { accountSync: true, accountSyncSecrets: true }, kinds, status: { namespaces }, ...extra });
  const ok = body => ({ status: 200, body });
  const done = { [`GET ${account}/status`]: [ok(signedIn)], [`GET ${account}/keys`]: [ok(keys('ready'))], [`GET ${account}/sync/status`]: [ok(sync({ a: space('idle'), 10: space('retired') }))],
    [`GET ${account}/sign-ins`]: [ok({ logins: [{ provider: 'p', account: 'a', label: 'l', instance: null, extra: 1 }] })] };
  const cases = {
    happy: {}, consent: { [`GET ${consent}`]: [ok({ consent: null }), ok({ consent: { state: 'pending', expiresAt: 1 } }), ok({ consent: { state: 'allowed', expiresAt: 1 } })], [`POST ${consent}`]: [ok({ consent: { state: 'pending', expiresAt: 1 } })] },
    consentNotNeeded: { [`GET ${consent}`]: [ok({ consent: { state: 'not-needed', expiresAt: null } })] }, consentOld: { [`GET ${consent}`]: [{ status: 404, body: null }] },
    ...Object.fromEntries(['declined', 'expired', null].map(state => [`consent ${state}`, { [`GET ${consent}`]: [ok({ consent: null }), ok({ consent: state && { state, expiresAt: 1 } })], [`POST ${consent}`]: [ok({ consent: { state: 'pending', expiresAt: 1 } })] }])),
    signIn: { [`GET ${account}/status`]: [ok(signIn(null)), ok(signIn('waiting')), ok(signIn('waiting')), ok(signedIn)] },
    ...Object.fromEntries(['denied', 'expired', 'failed'].map(state => [`sign-in ${state}`, { [`GET ${account}/status`]: [ok(signIn('failed')), ok(signIn('waiting')), ok(signIn(state))] }])),
    off: { [`GET ${account}/status`]: [ok({ available: false, reason: 'enterprise_mode' })] }, missing: { [`GET ${account}/status`]: [ok({ available: false, reason: 'x' })] },
    ...Object.fromEntries([[403, { code: 'enterprise_mode' }], [404, { code: 'not_launched' }], [404, {}], [502, { code: 'unreachable' }], [403, { code: 'consent_required' }], [500, { error: 'bad' }], [500, { error: 4, message: 'msg' }], [500, null], [200, { odd: 1 }], [500, ['x']]]
      .map(([status, body]) => [`answer ${status} ${JSON.stringify(body)}`, { [`GET ${account}/status`]: [{ status, body }] }])),
    ...Object.fromEntries(['keys-unreadable', 'revoked', 'fork-detected', 'incarnation-changed', 'unsupported-format'].map(state => [state, { [`GET ${account}/keys`]: [ok(keys(state))] }])),
    otherSyncs: { [`GET ${account}/keys`]: [ok(keys('ready', { syncs: false }))] },
    join: { [`GET ${account}/keys`]: [ok({ accounts: [] }), ok(keys('needs-setup')), ok(keys('needs-setup')), ok(keys('needs-enrolment')), ok(keys('needs-enrolment')), ok(keys('waiting-approval')), ok(keys('waiting-approval', enrolment(null))), ok(keys('waiting-approval', enrolment('77'))), ok(keys('waiting-approval', enrolment('77', true))), ok(keys('ready'))] },
    ...Object.fromEntries(['denied', 'expired'].map(ended => [`join ${ended}`, { [`GET ${account}/keys`]: [ok(keys('needs-enrolment')), ok(keys('needs-enrolment', { enrolmentEnded: ended }))] }])),
    syncOff: { [`GET ${account}/sync/status`]: [ok(sync({}, {}, { policy: { accountSync: false, accountSyncSecrets: false } }))] },
    syncSteps: { [`GET ${account}/sync/status`]: [ok(sync({}, {}, { configured: false })), ok(sync({}, {}, { status: null })), ok(sync({ b: space('needs-choice'), 5: space('idle') })), ok(sync({ b: space('syncing', null), off: space('error', null) }, { off: { enabled: false } })), ok(sync({ b: space('conflict'), c: space('idle', null) })), ok(sync({ b: space('conflict'), c: space('blocked-by-policy', null) }))] },
    syncFailed: { [`GET ${account}/sync/status`]: [ok(sync({ b: space('error'), c: space('error', null, { error: { message: 'why' } }) }))] },
  };
  const result = {};
  const answering = (table, log) => {
    const script = { ...done, ...table };
    const at = new Map();
    return async (method, path, body) => {
      const name = `${method} ${path}`;
      log.push([name, body ?? null]);
      const rows = script[name] ?? [ok({})];
      const index = at.get(name) ?? 0;
      at.set(name, index + 1);
      return rows[Math.min(index, rows.length - 1)];
    };
  };
  for (const [name, table] of Object.entries(cases)) {
    const log = [];
    const answer = await outcome(() => provisionWithAccount({ call: answering(table, log), onProgress: step => log.push(step), consent: { email: 'me' },
      invitationFor: async id => `code-${id}`, confirmMatch: async match => { log.push(['match', match]); }, sleep: async ms => { log.push(['sleep', ms]); } }));
    result[name] = { answer, log };
  }
  result.other = await outcome(() => provisionWithAccount({ call: answering({}, []), onProgress() {}, acceptAccount: () => false }));
  result.aborted = await outcome(() => provisionWithAccount({ call: answering({}, []), onProgress() {}, signal: AbortSignal.abort() }));
  result.error = [new ProvisionError('cancelled', 'm') instanceof Error, Object.keys(new ProvisionError('cancelled', 'm'))];
  let now = 1000;
  const calls = [];
  const tables = { ok: {}, wait: { [`GET ${account}/keys`]: [ok(keys('waiting-approval', enrolment('77')))] }, ask: { [`GET ${consent}`]: [ok({ consent: { state: 'pending', expiresAt: 1 } })] }, bad: { [`GET ${account}/status`]: [{ status: 500, body: {} }] } };
  const jobs = createProvisionJobs({ callNode: id => answering(tables[id], calls), invitationFor: async () => { throw new Error('no'); }, ownAccountIds: () => ['acc/1'], accountEmail: () => null, now: () => now, logger: quiet });
  const settle = () => new Promise(done => setTimeout(done, 60));
  const first = jobs.start('wait');
  result.sameJob = jobs.start('wait') === first && jobs.get('wait') === first;
  jobs.start('ok'); jobs.start('ask'); jobs.start('bad');
  await settle();
  result.jobs = structuredClone(['ok', 'wait', 'ask', 'bad', 'none'].map(id => jobs.get(id)));
  result.seen = structuredClone([jobs.matchSeen('wait'), jobs.matchSeen('none')]);
  result.cancelled = [jobs.cancel('wait') === first, jobs.cancel('none'), jobs.cancel('bad')?.state];
  jobs.cancel('ask');
  await settle();
  result.after = structuredClone([first, jobs.get('ask')]);
  now += 600001;
  const again = jobs.start('ok');
  result.pruned = [jobs.get('bad'), again === jobs.get('ok')];
  jobs.forget('ok'); jobs.close();
  result.forgotten = jobs.get('ok');
  result.calls = calls.filter(([name]) => name.startsWith('DELETE'));
  await settle();
  return result;
}

function identityOf(relay) {
  const signing = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const encryption = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const { kty, crv, x, y } = signing.publicKey.export({ format: 'jwk' });
  const { kty: ekty, crv: ecrv, x: ex, y: ey } = encryption.publicKey.export({ format: 'jwk' });
  const signingPublicJwk = { kty, crv, x, y };
  return { serverId: relay.deriveServerId({ crypto }, signingPublicJwk), signingPublicJwk, hostEncPubJwk: { kty: ekty, crv: ecrv, x: ex, y: ey },
    sign: text => crypto.sign('sha256', Buffer.from(text), { key: signing.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url') };
}
async function routes(load) {
  const { machineWorkExtension, assertSessionMoveWriteAllowed, guardMoveWriteUrl } = await load('extension');
  const { createMovedSessions } = await load('moved-sessions');
  const relay = await load('../relay/signing-key');
  const data = realpathSync(mkdtempSync(join(tmpdir(), 'oc-machine-routes-')));
  const own = identityOf(relay);
  const node = 'a1b2c3d4e5f6';
  const moved = { nodeId: node, machine: 'M', sessionId: 'ses_12345678', directory: '/d', key: 'k', at: 1 };
  const operation = '11111111-1111-4111-8111-111111111111';
  const seeded = createMovedSessions(data);
  seeded.saveParticipant(operation, { sessionId: 'ses_moved0000', owner: 'local', phase: 'deleted' }, moved);
  seeded.saveParticipant('22222222-2222-4222-8222-222222222222', { sessionId: 'ses_locked000', owner: 'local', phase: 'source' });
  const result = { journal: JSON.parse(readFileSync(join(data, 'machine-work/session-moves.json'), 'utf8')), mode: lstatSync(join(data, 'machine-work/session-moves.json')).mode & 0o777 };
  const requests = [];
  const events = [];
  const answers = { '/api/openchamber/node/secret/fields?sessionId=s&callId=c': [200, { card: 1 }], '/api/openchamber/node/secret/forget-saved': [418, { error: 'tea' }], '/api/openchamber/node/secret/answer': [409, { error: 'late', code: 'gone' }] };
  let live = { reach: 'online', status: { capabilities: ['node.secret-answer.v1'] } };
  const record = { id: node, name: 'Island', serverId: 'S'.repeat(24), source: 'pairing', satellite: [] };
  const hub = {
    dataDir: data, isKnownNode: async id => id === node, knownNodes: async () => [record], liveOfNode: () => live, demandNodeStatus: async () => null, rereadNodeProjects() {},
    async requestNode(id, { method, path, body }) {
      requests.push([id, method, path, body && JSON.parse(body)]);
      const [status, value] = answers[path] ?? [404, { error: 'none' }];
      return { status, headers: {}, body: Readable.from([JSON.stringify(value)]) };
    },
    prepareMachineFileSeal: async () => async (value, purpose) => ({ sealed: JSON.stringify([value, purpose]) }), getRelayIdentity: async () => own,
    openMachineFilePayload: async (sealed, purpose) => { const [value, saved] = JSON.parse(sealed); if (saved !== purpose) throw new Error('purpose'); return value; },
    readSessionStates: () => ({}), getServerId: async () => own.serverId, readServerLabel: () => 'Here', readProjectPaths: async () => [], addNode: async () => { throw new Error('unused'); },
  };
  const secrets = { secretFields: ({ callId }) => { if (callId === 'c') return { fields: [] }; throw Object.assign(new Error('No card'), { statusCode: 404 }); }, isSecretWaiting: ({ callId }) => callId === 'w', answerSecret: async input => ({ input }), forgetSavedSecret: async input => ({ input }) };
  const clients = { oc_client_hub: { id: 'h', label: 'Hub', clientKind: 'hub', authMethod: null }, oc_client_window: { id: 'w', label: 'W', clientKind: 'window', authMethod: null } };
  const extension = machineWorkExtension({
    accountKeys: () => null, validateDirectory: async path => path === '/bad' ? null : path, registerProject: async () => { throw new Error('unused'); },
    sessions: { openCode: async () => ({ status: 200, body: null }), assertIdle: async () => {}, prepareImportDurability: async () => () => {} },
    accountRuntime: () => ({ lease: () => null, machines: async () => null, connectGrant: async () => null, wake: async () => {}, status: () => ({ available: false, reason: 'x' }) }),
    clientOfToken: async token => clients[token] ?? null, broadcast: event => events.push(event), personDevice: false, secrets,
    machineAccess: { registerRoutes: app => { app.get('/access', (_req, res) => res.json({ ok: true })); } },
  })(hub);
  result.members = [Object.keys(extension).sort(), extension.hiddenSources, extension.beforeRelayDial.length];
  await extension.beforeRelayDial({ serverId: 'x' });
  const app = express();
  app.use(extension.guard);
  extension.registerRoutes(app, express);
  app.use((req, res) => res.status(299).json({ passed: req.path }));
  const nodes = `/api/openchamber/nodes`;
  const consent = '/api/openchamber/node/account-consent';
  const hubToken = { authorization: 'Bearer oc_client_hub' };
  await serving(app, async call => {
    const show = async (...args) => { const answer = await call(...args); (result.http ??= []).push([args[0], args[1], answer]); return answer; };
    for (const [method, path, body, headers] of [
      ['GET', `${nodes}/session-moves/ses_moved0000`], ['GET', `${nodes}/session-moves/ses_none0000`], ['GET', `${nodes}/session-moves/bad`],
      ['GET', `${nodes}/carry-candidates`], ['GET', `${nodes}/carry-candidates?directory=/bad`], ['GET', `${nodes}/carry-candidates?directory=/`],
      ['GET', `${nodes}/ffffffffffff/projects/match`], ['GET', `${nodes}/${node}/projects/match`], ['GET', `${nodes}/${node}/projects/match?directory=/`], ['POST', `${nodes}/${node}/projects/send`, {}],
      ['GET', `${nodes}/${node}/account`], ['POST', `${nodes}/${node}/account/match-seen`], ['DELETE', `${nodes}/${node}/account`],
      ['GET', `${nodes}/${node}/sessions/bad/move`], ['GET', `${nodes}/${node}/sessions/ses_12345678/move?source=${node}`], ['GET', `${nodes}/${node}/sessions/ses_12345678/move?source=x`], ['GET', `${nodes}/ffffffffffff/sessions/ses_12345678/move`],
      ['POST', `${nodes}/${node}/sessions/ses_12345678/move`, {}], ['GET', `${nodes}/${node}/sessions/ses_moved0000/move`], ['POST', '/api/openchamber/node/session-move/v3', {}],
      ['GET', `${nodes}/account-machines`], ['POST', `${nodes}/account-machines/x/connect`], ['POST', `${nodes}/account-machines/${'x'.repeat(24)}/connect`], ['GET', '/access'],
      ['GET', `${nodes}/${node}/secret/fields?sessionId=s&callId=c`], ['GET', `${nodes}/${node}/secret/fields?sessionId=s:x&callId=c`], ['GET', `${nodes}/bad/secret/fields`],
      ['POST', `${nodes}/${node}/secret/answer`, { sessionId: 's', callId: 'c', value: 'v' }], ['POST', `${nodes}/${node}/secret/forget-saved`, { sessionId: 's', callId: 'c', env: 'E' }], ['POST', `${nodes}/${node}/secret/forget-saved`, { sessionId: 's' }],
      ['GET', '/api/openchamber/node/secret/fields'], ['POST', '/api/openchamber/node/projects/register', {}],
      ['POST', '/api/session/ses_moved0000/prompt', {}], ['GET', '/api/session/ses_moved0000/prompt'], ['POST', '/api/SESSION/ses_locked000/x', {}], ['POST', '/api/session/ses_locked000/view', {}], ['POST', '/api/message-queue/sessions/ses_locked000', {}], ['POST', '/api/session/ses_free00000', {}],
      ['POST', '/api/session/%zz', {}], ['POST', '/api/session/ses_moved0000/prompt?directory=/nodes/a1b2c3d4e5f6/x', {}],
      ['GET', consent], ['GET', `${consent}/request`], ['GET', `${consent}/request`, undefined, hubToken], ['GET', '/api/openchamber-account/status', undefined, hubToken], ['GET', '//api%2Fopenchamber-ACCOUNT\\status/?x', undefined, hubToken],
      ['POST', `${consent}/request`, { email: '' }, hubToken], ['GET', '/api/openchamber-account/status', undefined, { authorization: 'Bearer oc_client_window' }], ['GET', consent, undefined, hubToken],
    ]) await show(method, path, body, headers);
    const mask = answer => JSON.parse(JSON.stringify(answer).replace(/"expiresAt":\d+/g, '"expiresAt":1').replace(/"id":"[0-9a-f-]{36}"/g, '"id":"id"'));
    result.asked = mask(await call('POST', `${consent}/request`, { email: ' me ' }, hubToken));
    const waiting = await call('GET', consent);
    result.waiting = mask(waiting);
    const id = waiting.body.requests[0].id;
    result.decided = [await call('POST', `${consent}/${id}`, {}), await call('POST', `${consent}/none`, { allow: true }), await call('POST', `${consent}/${id}`, { allow: true }), await call('POST', `${consent}/${id}`, { allow: true }), await call('GET', '/api/openchamber-account/x', undefined, hubToken)];
    result.withdrawn = mask(await call('DELETE', `${consent}/request`, undefined, hubToken));
    live = { reach: 'offline', status: null };
    await show('GET', `${nodes}/${node}/secret/fields?sessionId=s&callId=c`);
    await show('GET', `${nodes}/${node}/sessions/ses_12345678/move`);
    live = { reach: 'needs_update', status: null };
    await show('GET', `${nodes}/${node}/secret/fields?sessionId=s&callId=c`);
  });
  result.requests = requests.filter(([, , path]) => !path.includes('session-move'));
  result.peers = requests.filter(([, , path]) => path.includes('session-move')).length;
  result.events = events;
  result.writes = await Promise.all([['/api/session/ses_moved0000/prompt'], ['/api/session/ses_moved0000/other'], ['/API/session/ses_moved0000/prompt'], ['/api/experimental/session/ses_locked000/shell/', undefined], ['/api/openchamber/sessions/ses_locked000', 'POST'], ['/api/openchamber/sessions/ses_locked000', 'GET']]
    .map(args => outcome(() => assertSessionMoveWriteAllowed(...args))));
  result.url = [await outcome(() => guardMoveWriteUrl((path, prefix) => [path, prefix])('/x', 'p')), await outcome(() => guardMoveWriteUrl(path => path)('/api/session/ses_moved0000/prompt'))];
  extension.close();
  result.closed = await outcome(() => assertSessionMoveWriteAllowed('/api/session/ses_moved0000/prompt'));
  writeFileSync(join(data, 'machine-work/session-moves.json'), '{');
  result.corrupt = JSON.parse(JSON.stringify(await outcome(() => createMovedSessions(data))).replaceAll(data, '/data'));
  rmSync(data, { recursive: true, force: true });
  return JSON.parse(JSON.stringify(result).replaceAll(own.serverId, 'OWN'));
}

async function managed(load) {
  const { createOpenCodeMoveAccess } = await load('opencode-move');
  const seen = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    seen.push([req.method, req.url, req.headers.accept, req.headers['content-type'] ?? null, req.headers['x-key'] ?? null, Buffer.concat(chunks).toString()]);
    const body = req.url.endsWith('/inbox') ? { data: state.inbox } : req.url.startsWith('/api/session/active') ? { data: state.active } : { data: [] };
    if (req.url === '/broken') return res.writeHead(500).end('<html>');
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  });
  server.listen(0, '127.0.0.1');
  await new Promise(done => server.once('listening', done));
  const state = { inbox: [], active: {}, items: [], sendingId: null, pending: false, shared: false, goal: 'done', owns: true, launch: null };
  const access = createOpenCodeMoveAccess({
    buildOpenCodeUrl: path => `http://127.0.0.1:${server.address().port}${path}`, getOpenCodeAuthHeaders: () => ({ 'x-key': 'k' }),
    queue: { load: async () => {}, sessionSnapshot: () => ({ items: state.items, sendingId: state.sendingId }) }, hasPendingRequests: () => state.pending,
    hasPendingSharedPage: async () => state.shared, readMetadata: async () => ({ openchamber: { goal: { status: state.goal } } }), ownsOpenCode: () => state.owns, getManagedLaunch: () => state.launch,
  });
  const result = { get: await access.openCode('GET', '/a?x=1&y=%20'), post: await access.openCode('POST', '/a', { z: 1 }), nothing: await access.openCode('DELETE', '/a', null), broken: await access.openCode('GET', '/broken') };
  result.seen = seen.splice(0);
  const idle = async change => {
    const before = { ...state };
    Object.assign(state, change);
    const answer = await outcome(() => access.assertIdle('ses_12345678'));
    Object.assign(state, before);
    return answer;
  };
  result.idle = await idle({});
  for (const [name, change] of Object.entries({ inbox: { inbox: [1] }, active: { active: { ses_12345678: { type: 'busy' } } }, other: { active: { ses_other0000: { type: 'busy' } } }, items: { items: [{}] }, sending: { sendingId: 'x' }, pending: { pending: true }, shared: { shared: true }, goal: { goal: 'active' }, unread: { inbox: null }, unowned: { owns: false } })) result[`idle ${name}`] = await idle(change);
  const root = mkdtempSync(join(tmpdir(), 'oc-managed-move-'));
  const database = join(root, 'db');
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(database);
  db.exec("PRAGMA journal_mode = WAL; CREATE TABLE session_v2 (id TEXT, metadata TEXT); INSERT INTO session_v2 VALUES ('ses_12345678', '{\"openchamber\":{\"movedFrom\":{\"operation\":\"op\",\"digest\":\"d\"}}}')");
  result.noLaunch = await outcome(() => access.prepareImportDurability());
  state.launch = { binary: '/bin/echo', args: [database], cwd: root, env: {} };
  result.badLaunch = await outcome(() => access.prepareImportDurability());
  writeFileSync(join(root, 'paths'), `#!/bin/sh\necho ${database}\n`, { mode: 0o755 });
  state.launch = { binary: join(root, 'paths'), args: [], cwd: root, env: {} };
  const persist = await access.prepareImportDurability();
  result.persisted = await outcome(() => persist('ses_12345678', 'op', 'd'));
  result.unknown = await outcome(() => persist('ses_12345678', 'op', 'other'));
  state.launch = { ...state.launch };
  result.replaced = await outcome(() => persist('ses_12345678', 'op', 'd'));
  state.owns = false;
  result.unowned = await outcome(() => access.prepareImportDurability());
  db.close();
  server.closeAllConnections();
  server.close();
  rmSync(root, { recursive: true, force: true });
  return result;
}

const families = { surface, pure, checkouts, setup, routes, managed };
const only = process.argv[5]?.split(',') ?? Object.keys(families);
let checked = 0;
for (const name of only) {
  const read = async server => {
    const load = module => import(pathToFileURL(join(server, 'lib/machine-work', `${module}.js`)));
    return JSON.parse(JSON.stringify(await families[name](load)));
  };
  const want = await read(reference);
  const got = await read(ours);
  for (const key of new Set([...Object.keys(want), ...Object.keys(got)])) {
    assert.deepEqual(got[key], want[key], `${name}: ${key}`);
    checked++;
  }
  console.log(`${name}: ${Object.keys(want).length} groups match`);
}
console.log(`Checked ${checked} machine-work groups against the cc3aa12a9 build`);
rmSync(home, { recursive: true, force: true });
process.exit(0);
