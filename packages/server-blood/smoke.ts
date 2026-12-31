import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { chmodSync, mkdirSync, mkdtempSync, renameSync, symlinkSync, rmSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fetchStartupDiagnostics } from '../ui/src/lib/startupDiagnostics';
import { parseServerSettingsPayload } from '../ui/src/lib/settings/setAsideSettingsFiles';
import { createWebFilesAPI } from '../ui/browser/src/api/files';
import { checkIsGitRepository, resolveGitTopLevel } from '../ui/src/lib/gitApiHttp';
import { readStatusEntries, readGitStatus } from '../ui/src/lib/git-status/batch';
import { version } from '../../package.json';

const binary = process.argv[2] ?? './openchamber-server';
const token = randomBytes(32).toString('hex');
const headers = { Authorization: `Bearer ${token}` };

async function linkedCheckout() {
  const fixture = realpathSync(mkdtempSync(join(tmpdir(), 'oc-linked-')));
  const profile = mkdtempSync('/tmp/opencode/oc-profile-');
  const root = join(fixture, 'linked');
  const repo = join(fixture, 'primary');
  const env = { HOME: fixture, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args: string[]) => {
    const result = spawnSync('git', args, { cwd: fixture, env });
    assert.equal(result.status, 0, result.stderr.toString());
  };
  let upstreamCalls = 0;
  const upstream = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch() {
    upstreamCalls++;
    return Response.json([]);
  } });
  try {
    git('init', '-q', repo);
    git('-C', repo, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixture', '--allow-empty');
    git('-C', repo, 'worktree', 'add', '-qb', 'feature', root);
    git('-C', repo, 'remote', 'add', 'origin', 'https://token:private@example.invalid/team/app.git');
    writeFileSync(join(root, 'untracked.txt'), 'new\n');
    const child = spawn(binary, [], { env: {
      PATH: '', HOME: fixture, OPENCHAMBER_LOCAL_DIRECTORY: root, OPENCHAMBER_LOCAL_PROFILE: profile,
      OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_OPENCODE_PORT: String(upstream.port),
      OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: 'Basic dGVzdDp0ZXN0',
    } });
    const exit = once(child, 'exit');
    const timer = setTimeout(() => child.kill('SIGKILL'), 90000);
    try {
      const { value } = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
      const base = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(value)?.[1];
      assert.ok(base, value);
      const url = `${base}/api/git/status?directory=${encodeURIComponent(root)}`;
      const branches = `${base}/api/git/branches?directory=${encodeURIComponent(root)}`;
      assert.equal((await fetch(branches)).status, 401);
      const list = await (await fetch(branches, { headers })).json();
      assert.equal(list.current, 'feature');
      assert.equal(list.branches.feature.current, true);
      const check = url.replace('/status?', '/check?');
      assert.deepEqual(await (await fetch(check, { headers })).json(), { isGitRepository: true });
      const readGit = async (name: string) => {
        const reply = await fetch(url.replace('/status?', `/${name}?`), { headers });
        assert.equal(reply.status, 200, name);
        const text = await reply.text();
        assert.ok(!text.includes('private'));
        return JSON.parse(text);
      };
      const worktrees = await readGit('worktrees');
      assert.deepEqual(worktrees.map((row: { path: string }) => row.path).sort(), [repo, root].sort());
      assert.equal((await readGit('primary-root')).root, repo);
      assert.equal((await readGit('remotes'))[0].name, 'origin');
      assert.equal((await readGit('remote-url')).url, 'https://example.invalid/team/app.git');
      for (const route of ['project-worktrees', 'projects']) {
        const response = await fetch(`${base}/api/git/${route}`, { method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ directories: [root, root, repo], fields: ['root', 'status'] }) });
        assert.equal(response.status, 200);
        const { projects } = await response.json();
        assert.equal(projects.length, 2);
        if (route === 'projects') {
          assert.equal(projects[0].root, repo);
          assert.equal(projects[0].status.current, 'feature');
          assert.equal(projects[1].error, 'Directory not authorized');
        } else {
          assert.deepEqual(projects[0].worktrees, worktrees);
          assert.equal(projects[1].worktrees, null);
        }
      }
      const batch = `${base}/api/git/status/batch`;
      assert.equal((await fetch(batch, { method: 'POST' })).status, 401);
      const send = (directories: string[]) => fetch(batch, { method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ directories }) });
      assert.equal((await send([])).status, 400);
      const mixed = await send([root, repo, root]);
      assert.match(mixed.headers.get('content-type') ?? '', /ndjson/);
      const entries = [];
      for await (const entry of readStatusEntries(mixed)) entries.push(entry);
      assert.equal(entries.length, 2);
      assert.ok('status' in entries[0] && entries[0].status.current === 'feature');
      assert.ok('error' in entries[1] && entries[1].directory === repo);
      const transport = globalThis.fetch;
      try {
        globalThis.fetch = Object.assign((input: RequestInfo | URL, init?: RequestInit) => {
          const target = new URL(String(input), base);
          assert.equal(target.origin, base);
          const fields = new Headers(init?.headers);
          fields.set('Authorization', headers.Authorization);
          return transport(target, { ...init, headers: fields });
        }, { preconnect: transport.preconnect });
        assert.equal(await checkIsGitRepository(root), true);
        assert.equal((await resolveGitTopLevel(root)).root, root);
        const single = async () => { throw Error('Unexpected single fallback'); };
        const [status, refused] = await Promise.allSettled([readGitStatus(root, 'light', single), readGitStatus(repo, 'light', single)]);
        assert.ok(status.status === 'fulfilled' && status.value.status.current === 'feature');
        assert.ok(refused.status === 'rejected' && refused.reason.message === 'Directory not authorized');
      } finally {
        globalThis.fetch = transport;
      }
      assert.equal((await fetch(url)).status, 401);
      assert.equal((await fetch(`${base}/api/git/status?directory=${encodeURIComponent(repo)}`, { headers })).status, 403);
      for (const suffix of ['', '&mode=light']) {
        const res = await fetch(url + suffix, { headers });
        assert.equal(res.status, 200);
        const status = await res.json();
        assert.equal(status.current, 'feature');
        assert.equal(status.isClean, false);
        assert.equal(status.files[0].path, 'untracked.txt');
      }
      assert.equal((await fetch(`${base}/api/session`, { headers })).status, 503);
      for (const suffix of ['', '/ses_test/prompt', '/ses_test/interrupt']) {
        const path = `${base}/api/session${suffix}`;
        const denied = await fetch(path, { method: 'POST' });
        const unavailable = await fetch(path, { method: 'POST', headers });
        const managedOnly = suffix.endsWith('/interrupt');
        assert.equal(denied.status, managedOnly ? 404 : 401, path);
        assert.equal(unavailable.status, managedOnly ? 404 : 503, path);
      }
      assert.equal(upstreamCalls, 0);
      assert.equal((await fetch(`${base}/api/config/settings`, { headers })).status, 200);
      const diff = url.replace('/status?', '/diff?');
      const file = url.replace('/status?', '/file-diff?');
      const diffs = url.replace('/status?', '/diffs?');
      const post = (paths: string[]) => fetch(diffs, { method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ paths }) });
      assert.equal((await fetch(`${file}&path=untracked.txt`)).status, 401);
      assert.equal((await fetch(`${diff}&path=untracked.txt`, { headers: { ...headers, Origin: 'https://other.invalid' } })).status, 403);
      assert.equal((await fetch(`${file}&directory=${encodeURIComponent(repo)}&path=untracked.txt`, { headers })).status, 403);
      assert.equal((await fetch(diff, { headers })).status, 400);
      assert.equal((await post([])).status, 400);
      const [patch, snapshot, group] = await Promise.all([
        fetch(`${diff}&path=untracked.txt`, { headers }), fetch(`${file}&path=untracked.txt`, { headers }),
        post(['untracked.txt', 'missing', 'untracked.txt']),
      ]);
      for (const response of [patch, snapshot, group]) {
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('cache-control'), 'no-store');
      }
      const text = (await patch.json()).diff;
      assert.match(text, /\+new\n/);
      assert.equal((await snapshot.json()).modified, 'new\n');
      const rows = (await group.json()).diffs;
      assert.equal(rows[0].diff, text);
      assert.equal(rows[1].code, 'path_not_found');
      assert.deepEqual(rows[0], rows[2]);
      const image = join(root, 'sample.png');
      const bytes = 50 * 1024 * 1024;
      writeFileSync(image, Buffer.alloc(bytes, 17));
      git('-C', root, 'add', 'sample.png');
      writeFileSync(image, Buffer.alloc(bytes, 29));
      const large = () => fetch(`${file}&path=sample.png`, { headers });
      const dropped = await large();
      assert.equal(dropped.status, 200);
      await dropped.body!.cancel();
      const [media, staged] = await Promise.all([large(), fetch(`${file}&path=sample.png&staged=true`, { headers })]);
      for (const response of [media, staged]) {
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        assert.equal(response.headers.get('transfer-encoding'), 'chunked');
      }
      const checkSide = (value: string, byte: number) => {
        const prefix = 'data:image/png;base64,';
        assert.ok(value.startsWith(prefix));
        assert.ok(Buffer.from(value.slice(prefix.length), 'base64').equals(Buffer.alloc(bytes, byte)));
      };
      const [both, added] = await Promise.all([media.json(), staged.json()]);
      checkSide(both.original, 17);
      checkSide(both.modified, 29);
      assert.equal(added.original, '');
      checkSide(added.modified, 17);
      assert.equal(upstreamCalls, 0);
      console.log('Git diff: batch order, refusals, cancelled stream and parallel 50 MiB media sides');
      const commit = (name: string) => git('-C', root, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', name);
      commit('first image');
      git('-C', root, 'add', 'sample.png', 'untracked.txt');
      commit('second image');
      const history = url.replace('/status?', '/log?');
      const log = await (await fetch(`${history}&maxCount=1`, { headers })).json();
      assert.equal(log.total, 1);
      assert.equal(log.latest.message, 'second image');
      const hash = log.latest.hash;
      assert.match(hash, /^[a-f0-9]{40}$/);
      const detail = (name: string) => `${url.replace('/status?', `/commit-${name}?`)}&hash=${hash}`;
      const files = detail('files');
      const delta = `${detail('diff')}&path=untracked.txt`;
      const content = `${detail('file-diff')}&path=sample.png&binary=true`;
      assert.equal((await fetch(content)).status, 401);
      assert.equal((await fetch(`${history}&directory=${encodeURIComponent(repo)}`, { headers })).status, 403);
      assert.equal((await fetch(`${history}&to=missing-revision`, { headers })).status, 404);
      assert.equal((await fetch(content.replace(hash, 'bad'), { headers })).status, 400);
      const [changes, change] = await Promise.all([files, delta].map(async target => (await fetch(target, { headers })).json()));
      assert.deepEqual(changes.files.map((item: { path: string }) => item.path).sort(), ['sample.png', 'untracked.txt']);
      assert.match(change.diff, /\+new\n/);
      for (const target of [history, files, delta, content]) {
        const head = await fetch(target, { method: 'HEAD', headers });
        assert.equal(head.status, 200);
        assert.equal(head.headers.get('cache-control'), 'no-store');
        assert.equal((await head.arrayBuffer()).byteLength, 0);
      }
      const abandoned = await fetch(content, { headers });
      assert.equal(abandoned.status, 200);
      await abandoned.body!.cancel();
      const revision = await fetch(content, { headers });
      assert.equal(revision.status, 200);
      assert.equal(revision.headers.get('transfer-encoding'), 'chunked');
      const sides = await revision.json();
      checkSide(sides.original, 17);
      checkSide(sides.modified, 29);
      assert.equal(upstreamCalls, 0);
      console.log('Git history: log, commit files and patch, all HEAD routes, cancelled stream and intact media');
      renameSync(root, `${root}.original`);
      symlinkSync(repo, root);
      assert.equal((await fetch(url, { headers })).status, 403);
      assert.equal((await fetch(`${file}&path=sample.png`, { headers })).status, 403);
      assert.equal((await fetch(history, { headers })).status, 403);
      console.log('Linked checkout, full/light without git in PATH, 401/403, proxy disabled before connect');
    } finally {
      child.kill('SIGTERM');
      await exit;
      clearTimeout(timer);
    }
  } finally {
    upstream.stop(true);
    rmSync(profile, { recursive: true, force: true });
    rmSync(fixture, { recursive: true, force: true });
  }
}

await linkedCheckout();

async function invalidProfiles() {
  const profile = mkdtempSync('/tmp/opencode/oc-profile-');
  const other = mkdtempSync('/tmp/opencode/oc-profile-');
  const link = join(profile, 'alias');
  const nested = join(profile, 'repo');
  mkdirSync(nested);
  symlinkSync(other, link);
  try {
    for (const [root, candidate] of [[profile, profile], [nested, profile], ['/tmp/opencode', profile], [nested, link]]) {
      const child = spawn(binary, [], { env: {
        HOME: other, OPENCHAMBER_LOCAL_DIRECTORY: root,
        OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_PROFILE: candidate,
      } });
      const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
      const exit = once(child, 'exit');
      try {
        const { value } = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
        const base = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(value)?.[1];
        if (candidate === link) {
          assert.equal(base, undefined);
          assert.deepEqual(await exit, [78, null]);
        } else {
          assert.ok(base, value);
          assert.equal((await fetch(`${base}/api/config/settings`, { headers })).status, 503);
        }
      } finally {
        child.kill('SIGTERM');
        await exit;
        clearTimeout(timer);
      }
    }
  } finally {
    rmSync(profile, { recursive: true, force: true });
    rmSync(other, { recursive: true, force: true });
  }
}

await invalidProfiles();

async function fileAndProfileReads(base: string, root: string, profile: string) {
  const file = join(root, 'hello world.txt');
  writeFileSync(file, 'Hello\n');
  const get = (path: string) => fetch(base + path, { headers });
  const raw = `/api/fs/raw?path=${encodeURIComponent(file)}`;
  assert.equal((await fetch(base + raw)).status, 401);
  const slice = await fetch(base + raw, { headers: { ...headers, Range: 'bytes=1-3' } });
  assert.equal(slice.status, 206);
  assert.equal(await slice.text(), 'ell');
  const download = await get(`${raw}&download=true`);
  assert.match(download.headers.get('content-disposition') ?? '', /hello%20world\.txt/);
  assert.equal((await fetch(base + raw, { headers: { ...headers, Range: 'bytes=6-' } })).status, 416);
  assert.equal((await fetch(base + raw, { headers: { ...headers, Range: 'bytes=x-y' } })).status, 200);
  const transport = globalThis.fetch;
  try {
    globalThis.fetch = Object.assign((input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), base);
      assert.equal(url.origin, base);
      const fields = new Headers(init?.headers);
      fields.set('Authorization', headers.Authorization);
      return transport(url, { ...init, headers: fields });
    }, { preconnect: transport.preconnect });
    const files = createWebFilesAPI({ getDirectory: () => root });
    assert.equal((await files.statFile!(file)).size, 6);
    assert.equal((await files.readFile(file)).content, 'Hello\n');
    assert.equal((await files.readFile(`${file}.missing`, { optional: true })).content, '');
    assert.ok((await files.listDirectory(root)).entries.some((entry) => entry.name === 'hello world.txt'));
  } finally {
    globalThis.fetch = transport;
  }
  for (const action of ['list', 'stat', 'read', 'raw']) {
    for (const path of [profile, join(root, 'outside', 'secret'), '../secret']) {
      const url = `/api/fs/${action}?path=${encodeURIComponent(path)}`;
      assert.equal((await fetch(base + url)).status, 401);
      assert.equal((await get(url)).status, 403);
    }
  }
  const path = '/api/config/settings?surface=web&client=smoke';
  assert.equal((await fetch(base + path)).status, 401);
  const settings = join(profile, 'settings.json');
  writeFileSync(settings, JSON.stringify({ themeId: 'night', namedTunnelToken: 'omit-this' }));
  const first = await get(path);
  assert.equal(first.status, 200);
  const data = await first.json();
  assert.equal(parseServerSettingsPayload(data)?.themeId, 'night');
  assert.ok(!JSON.stringify(data).includes('omit-this'));
  writeFileSync(settings, '{');
  assert.equal((await (await get(path)).json()).themeId, 'night');
  chmodSync(profile, 0o755);
  assert.equal((await get(path)).status, 503);
  chmodSync(profile, 0o700);
  rmSync(settings);
  symlinkSync(file, settings);
  assert.equal((await get(path)).status, 500);
  console.log('Web FilesAPI, byte range, outside-root refusals, settings parser, mode and symlink refusals');
}

async function terminal(base: string, root: string) {
  const uri = `${base}/api/terminal`;
  type TerminalRequest = { cwd: string; directory?: string } | { rows: number; cols: number };
  const content = { 'Content-Type': 'application/json' };
  const post = (path: string, body: TerminalRequest, auth = true) => fetch(uri + path, {
    method: 'POST',
    headers: auth ? { ...content, ...headers } : content,
    body: JSON.stringify(body),
  });
  assert.equal((await post('/create', { cwd: root }, false)).status, 401);
  assert.equal((await post('/create', { cwd: join(root, 'outside') })).status, 403);
  assert.equal((await post('/create', { cwd: root, directory: '/tmp' })).status, 400);
  const create = await post('/create', { cwd: root });
  assert.equal(create.status, 200);
  const { sessionId } = await create.json();
  assert.ok(sessionId);
  const size = await post(`/${sessionId}/resize`, { rows: 31, cols: 97 });
  assert.equal(size.status, 200);
  const ws = new WebSocket(`${uri.replace('http:', 'ws:')}/ws`, { headers: { ...headers, Origin: base } });
  ws.binaryType = 'arraybuffer';
  const send = (t: string, d = '') => ws.send(Buffer.concat([Buffer.of(1), Buffer.from(JSON.stringify({ v: 3, t, s: sessionId, d }))]));
  let output = '';
  try {
    await new Promise<void>((resolve, reject) => {
      ws.onerror = () => reject(new Error('WebSocket handshake failed'));
      ws.onclose = () => reject(new Error('Closed before exit'));
      ws.onmessage = ({ data }) => {
        const packet = Buffer.from(data);
        assert.equal(packet[0], 1);
        const frame = JSON.parse(packet.subarray(1).toString());
        if (frame.t === 'hello') send('attach');
        if (frame.t === 'snapshot') send('write', "printf 'OC%s\\n' PTY; stty size; if env | grep -q '^OPENCHAMBER_'; then exit 8; fi; exit 7\r");
        if (frame.t === 'output') output += frame.d;
        if (frame.t === 'exit') {
          if (frame.exitCode !== 7) reject(new Error(`Unexpected PTY exit ${frame.exitCode}`));
          resolve();
        }
      };
    });
    assert.match(output, /OCPTY/);
    assert.match(output, /31 97/);
    send('detach');
  } finally {
    ws.close();
  }
  assert.equal((await fetch(`${uri}/${sessionId}`, { method: 'DELETE', headers })).status, 200);
  console.log('PTY v3: attached, resized, shell env clean, exit 7, deleted');
}
const invalid = spawnSync(binary, ['--port', '65536'], { timeout: 3000 });
assert.equal(invalid.status, 2);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'oc-server-')));
  const profile = mkdtempSync('/tmp/opencode/oc-profile-');
  const env = {
    PATH: process.env.PATH,
    HOME: tmpdir(),
    OPENCHAMBER_VERSION: version,
    OPENCHAMBER_LOCAL_DIRECTORY: root,
    OPENCHAMBER_LOCAL_PROFILE: profile,
    OPENCHAMBER_LOCAL_TOKEN: signal === 'SIGINT' ? token : '',
  };
  assert.equal(spawnSync('git', ['init', '-q', root], { env: { HOME: tmpdir(), PATH: process.env.PATH } }).status, 0);
  symlinkSync(tmpdir(), join(root, 'outside'));
  const child = spawn(binary, ['--port', '0'], { env });
  const exit = once(child, 'exit');
  const timeout = setTimeout(() => child.kill('SIGKILL'), 15000);
  try {
    const lines = createInterface({ input: child.stderr });
    const { value } = await lines[Symbol.asyncIterator]().next();
    const port = /^Listening on http:\/\/127\.0\.0\.1:(\d+)$/.exec(value)?.[1];
    assert.ok(port && Number(port) > 0, value);
    const base = `http://127.0.0.1:${port}`;
    const health = await fetch(`${base}/health`);
    assert.equal(health.status, 200);
    const payload = await health.json();
    assert.equal(payload.status, 'ok');
    assert.equal(payload.openchamberVersion, version);
    assert.ok(Number.isFinite(Date.parse(payload.timestamp)));
    const diagnostics = await fetchStartupDiagnostics(AbortSignal.timeout(2000), (path, init) => fetch(base + path, init));
    assert.deepEqual(diagnostics, { error: null, binary: null });
    const missing = await fetch(`${base}/missing`);
    assert.equal(missing.status, 404);
    const request = (path: string, extra = {}) => fetch(base + path, { headers: { ...headers, ...extra } });
    const git = `/api/git/status?directory=${encodeURIComponent(root)}&mode=light`;
    assert.equal((await fetch(base + git)).status, 401);
    assert.equal((await request(git, { Authorization: 'Bearer wrong' })).status, 401);
    assert.equal((await request(git, { Origin: 'null' })).status, 403);
    assert.equal((await request(git, { Origin: 'https://other.invalid' })).status, 403);
    assert.equal((await request(git, { Host: 'other.invalid' })).status, 403);
    assert.equal((await request(git, { 'X-Forwarded-Host': 'localhost' })).status, 403);
    assert.equal((await request(git, { 'X-OpenCode-Directory': '/tmp' })).status, 403);
    assert.equal((await fetch(`${base}/api/session?oc_url_token=invalid`)).status, 401);
    assert.equal((await fetch(`${base}/api/terminal/ws`)).status, 401);
    const session = await request('/auth/session', { Origin: base });
    assert.equal(session.headers.get('cache-control'), 'no-store');
    if (env.OPENCHAMBER_LOCAL_TOKEN) {
      assert.deepEqual(await session.json(), { authenticated: true, disabled: true, scope: 'client' });
      assert.equal((await request('/api/git/status')).status, 400);
      assert.equal((await request(`${git}&directory=/tmp`)).status, 403);
      assert.equal((await request(`/api/git/status?directory=${encodeURIComponent(join(root, 'outside'))}`)).status, 403);
      assert.equal((await request('/api/session')).status, 503);
      const result = await request(git);
      assert.equal(result.status, 200);
      assert.equal((await result.json()).unborn, true);
      await fileAndProfileReads(base, root, profile);
      await terminal(base, root);
    } else {
      assert.equal(session.status, 401);
      assert.equal((await request(git)).status, 401);
    }
    const second = mkdtempSync('/tmp/opencode/oc-profile-');
    try {
      const conflict = spawnSync(binary, ['--port', port], {
        env: { ...env, OPENCHAMBER_LOCAL_PROFILE: second }, timeout: 5000,
      });
      assert.equal(conflict.status, 1);
      assert.match(conflict.stderr.toString(), new RegExp(`Server I/O failed on port ${port}`));
    } finally {
      rmSync(second, { recursive: true, force: true });
    }
    child.kill(signal);
    assert.deepEqual(await exit, [0, null]);
    console.log(base, { health: health.status, missing: missing.status, signal, exit: 0 });
  } finally {
    clearTimeout(timeout);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await exit;
    rmSync(root, { recursive: true, force: true });
    rmSync(profile, { recursive: true, force: true });
  }
}
