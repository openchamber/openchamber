import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { createInterface } from 'node:readline';

assert.ok(Object.values(networkInterfaces()).flat().every(link => link.internal));
const base = mkdtempSync('/tmp/opencode/oc-repo-');
const profile = mkdtempSync('/tmp/opencode/oc-profile-');
const peerProfile = mkdtempSync('/tmp/opencode/oc-profile-');
const main = `${base}/main`, linked = `${base}/linked`;
const global = `${process.env.HOME}/.gitconfig`;
const user = `${profile}/opencode/config/opencode`, custom = `${profile}/custom.jsonc`;
const git = (...args) => execFileSync('/usr/bin/git', args, { cwd: base, encoding: 'utf8', stdio: 'pipe' }).trim();
const children = [];
async function serve(root, ownerProfile) {
  const token = randomUUID();
  // unshare -Ur grants namespace root permission to read even the mode-000 fixture.
  const [command, ...args] = process.platform === 'linux' && process.geteuid() === 0
    ? ['/usr/bin/setpriv', '--bounding-set=-dac_override,-dac_read_search', process.argv[2]]
    : [process.argv[2]];
  const child = spawn(command, args, { env: {
    HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, GIT_CONFIG_NOSYSTEM: '1', PATH: '',
    OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_DIRECTORY: root, OPENCHAMBER_LOCAL_PROFILE: ownerProfile,
    OPENCHAMBER_LOCAL_OPENCODE_HOME: `${ownerProfile}/opencode`, OPENCHAMBER_LOCAL_OPENCODE_XDG_CONFIG_HOME: `${ownerProfile}/opencode/config`,
    OPENCHAMBER_LOCAL_OPENCODE_CONFIG: `${ownerProfile}/custom.jsonc`,
  } });
  children.push([child, once(child, 'exit')]);
  const line = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
  const origin = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(line.value)?.[1];
  assert.ok(origin);
  return async (route, status = 200, method = 'GET', body, auth = true) => {
    const headers = { 'content-type': 'application/json' };
    if (auth) headers.authorization = `Bearer ${token}`;
    const res = await fetch(`${origin}/api/git/${route}`, { method, headers, body: JSON.stringify(body) });
    assert.equal(res.status, status, `${method} ${route.split('?')[0]} returned ${res.status}`);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    return res.json();
  };
}
try {
  const original = '[user]\n\tname = Global\n\temail = global@example.invalid\n';
  writeFileSync(global, original, { flag: 'wx' });
  git('init', '-q', '-b', 'main', main);
  git('-C', main, 'commit', '-q', '--allow-empty', '-m', 'fixture');
  git('-C', main, 'worktree', 'add', '-q', '-b', 'copy', linked);
  for (const dir of [profile, peerProfile]) {
    mkdirSync(`${dir}/opencode/config/opencode`, { recursive: true });
    writeFileSync(`${dir}/custom.jsonc`, '{}');
  }
  writeFileSync(`${main}/.git/opencode`, 'project_fixture\n');
  const initial = await serve(main, profile);
  const query = root => `?directory=${encodeURIComponent(root)}`;
  const dev = { id: 'dev', name: 'Development', userName: 'Local', userEmail: 'dev@example.invalid' };
  const set = (client, root, profileId, status) => client(`set-identity${query(root)}`, status, 'POST', { profileId });
  await initial('identities', 401, 'POST', dev, false);
  assert.deepEqual(await initial('identities'), []);
  await initial('identities', 400, 'POST', { ...dev, sshKey: 'forbidden' });
  assert.equal((await initial('identities', 200, 'POST', dev)).id, dev.id);
  assert.equal(statSync(`${profile}/git-identities.json`).mode & 0o777, 0o600);
  // Hand off the profile after exit. Concurrent worktrees share only Git state.
  const [child, exit] = children.pop();
  child.kill('SIGTERM');
  assert.deepEqual(await exit, [0, null]);
  const b = await serve(linked, profile);
  const a = await serve(main, peerProfile);
  assert.equal((await b('identities'))[0].name, dev.name);
  assert.equal((await b('identities/dev', 200, 'PUT', { ...dev, name: 'Other' })).name, 'Other');
  assert.equal((await b('identities'))[0].name, 'Other');
  assert.deepEqual(await a('identities'), []);
  assert.equal((await b('global-identity')).userName, 'Global');
  await set(b, main, dev.id, 403);
  await set(b, linked, 'absent', 404);
  const local = () => a(`has-local-identity${query(main)}`);
  assert.equal((await local()).hasLocalIdentity, false);
  await set(b, linked, dev.id);
  assert.equal((await local()).hasLocalIdentity, true);
  assert.equal((await a(`current-identity${query(main)}`)).userName, 'Local');
  assert.equal(git('-C', main, 'config', '--local', 'user.email'), dev.userEmail);
  const valid = await b('validate-directory', 200, 'POST', { directory: linked, worktreeRoot: base });
  assert.ok(valid.valid && valid.insideWorktreeRoot);
  const canonical = (status = 200) => b('canonicalize-worktree-state', status, 'POST', { directory: linked });
  const result = await canonical();
  assert.equal(result.branch, 'copy');
  assert.equal(result.worktreeRoot, `${profile}/opencode/data/opencode/worktree/project_fixture`);
  const cache = `${main}/.git/opencode`;
  unlinkSync(cache);
  git('-C', main, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/missing');
  const first = git('-C', main, 'rev-parse', 'HEAD');
  const derived = `${profile}/opencode/data/opencode/worktree/${first}`;
  assert.equal((await canonical()).worktreeRoot, derived);
  assert.equal((await a('canonicalize-worktree-state', 200, 'POST', { directory: main })).worktreeRoot,
    `${peerProfile}/opencode/data/opencode/worktree/${first}`);
  assert.ok(!existsSync(cache));
  symlinkSync(global, cache);
  await canonical(500);
  unlinkSync(cache);
  const setting = directory => JSON.stringify({ worktree: { directory } });
  writeFileSync(`${user}/opencode.json`, setting('first'));
  writeFileSync(`${user}/opencode.jsonc`, `// user\n${setting('\ufeff ~/slots\u00a0')}`);
  assert.equal((await canonical()).worktreeRoot, `${process.env.HOME}/slots`);
  writeFileSync(custom, setting('/outside/slots'));
  assert.equal((await canonical()).worktreeRoot, '/outside/slots');
  await b('canonicalize-worktree-state', 403, 'POST', { directory: '/outside/slots' });
  writeFileSync(`${main}/opencode.json`, '{"worktree":{"directory":"../copies"}}');
  assert.equal((await canonical()).worktreeRoot, `${base}/copies`);
  mkdirSync(`${main}/.opencode`);
  writeFileSync(`${main}/.opencode/opencode.jsonc`, `// project\n${setting('trees/../local')}`);
  assert.equal((await canonical()).worktreeRoot, `${main}/local`);
  writeFileSync(`${user}/opencode.json`, '{');
  await canonical(403);
  writeFileSync(`${user}/opencode.json`, '{}');
  writeFileSync(`${main}/opencode.json`, '{');
  await canonical(500);
  writeFileSync(`${main}/opencode.json`, '{}');
  chmodSync(`${main}/.opencode/opencode.jsonc`, 0o000);
  await canonical(500);
  chmodSync(`${main}/.opencode/opencode.jsonc`, 0o600);
  assert.equal((await canonical()).worktreeRoot, `${main}/local`);
  assert.ok(!existsSync(cache));
  console.log('REPO: main/linked derived ID without cache writes, dangling remote HEAD, strict layers, denied access');
  await Promise.all([set(a, main, 'global'), set(b, linked, dev.id)]);
  await set(a, main, 'global');
  assert.equal((await local()).hasLocalIdentity, false);
  assert.equal(readFileSync(global, 'utf8'), original);
  const config = `${main}/.git/config`;
  const saved = readFileSync(config);
  unlinkSync(config);
  symlinkSync(global, config);
  await set(b, linked, dev.id, 409);
  assert.equal(readFileSync(global, 'utf8'), original);
  unlinkSync(config);
  writeFileSync(config, saved);
  await b('identities/dev', 200, 'DELETE');
  assert.deepEqual(await b('identities'), []);
  console.log('REPO: 10 routes, owner, linked checkout, common config, profile isolation, symlink refusal');
} finally {
  for (const [child, exit] of children) {
    child.kill('SIGTERM');
    await exit;
  }
  for (const path of [base, profile, peerProfile]) rmSync(path, { recursive: true, force: true });
}
