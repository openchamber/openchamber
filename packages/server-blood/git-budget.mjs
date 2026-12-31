import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { networkInterfaces } from 'node:os';
import { createInterface } from 'node:readline';

assert.ok(Object.values(networkInterfaces()).flat().every(link => link.internal), 'Loopback only');
const root = `${process.env.HOME}/repo`;
mkdirSync(root);
const git = (...args) => execFileSync('/usr/bin/git', args, { cwd: root, env: {
  HOME: process.env.HOME, PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: 'file',
} });
git('init', '-q', '-b', 'main');
const size = 50 * 1048576;
const media = `${root}/image.png`;
writeFileSync(media, Buffer.alloc(size, 17));
git('add', 'image.png');
truncateSync(media, size + 1);
const profile = mkdtempSync('/tmp/opencode/oc-profile-');
const token = randomUUID();
const child = spawn(process.argv[2], [], { cwd: root, env: {
  HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, PATH: '', GIT_CONFIG_NOSYSTEM: '1',
  OPENCHAMBER_LOCAL_DIRECTORY: root, OPENCHAMBER_LOCAL_PROFILE: profile, OPENCHAMBER_LOCAL_TOKEN: token,
} });
const exit = once(child, 'exit');
try {
  const line = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
  const base = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(line.value)?.[1];
  assert.ok(base, 'Missing listener');
  const open = paths => new Promise((resolve, reject) => {
    const route = paths ? 'diffs' : 'file-diff';
    const query = `directory=${encodeURIComponent(root)}${paths ? '' : '&path=image.png'}`;
    const req = request(`${base}/api/git/${route}?${query}`, {
      agent: false, method: paths ? 'POST' : 'GET', signal: AbortSignal.timeout(120000),
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    }, resolve);
    req.on('error', reject);
    req.end(paths ? JSON.stringify({ paths }) : undefined);
  });
  const body = async (res, status) => {
    assert.equal(res.statusCode, status);
    assert.equal(res.headers['cache-control'], 'no-store');
    const chunks = [];
    for await (const chunk of res) chunks.push(chunk);
    assert.ok(res.complete);
    return JSON.parse(Buffer.concat(chunks).toString());
  };
  const refusal = { error: 'Git diff exceeds size limit', code: 'git_diff_too_large' };
  assert.deepEqual(await body(await open(), 413), refusal);
  writeFileSync(media, Buffer.alloc(size, 29));
  const pull = async () => {
    const res = await open();
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['transfer-encoding'], 'chunked');
    assert.equal(res.headers['cache-control'], 'no-store');
    return res;
  };
  const first = await pull();
  const second = await pull();
  assert.deepEqual(await body(await open(), 503), { error: 'Git response capacity exceeded' });
  first.destroy();
  await once(first, 'close');
  const retry = await pull();
  second.destroy();
  const pair = await body(retry, 200);
  const hash = data => createHash('sha256').update(data).digest('hex');
  for (const [field, byte] of [['original', 17], ['modified', 29]]) {
    const prefix = 'data:image/png;base64,';
    assert.ok(pair[field].startsWith(prefix));
    const decoded = Buffer.from(pair[field].slice(prefix.length), 'base64');
    assert.equal(decoded.length, size);
    assert.equal(hash(decoded), hash(Buffer.alloc(size, byte)));
    pair[field] = '';
  }
  console.log('HTTP file: 50 MiB + 1 → 413; Pull 200/200/503, cancel → 200; both 50 MiB SHA-256 match');
  writeFileSync(`${root}/quoted`, Buffer.alloc(10 * 1048576, 1));
  const paths = Array(3).fill('quoted');
  assert.deepEqual(await body(await open(paths), 413), refusal);
  writeFileSync(`${root}/quoted`, 'retry\n');
  const batch = await body(await open(paths), 200);
  assert.equal(batch.diffs.length, paths.length);
  assert.ok(batch.diffs.every(row => row.path === 'quoted' && row.diff.includes('+retry')));
  console.log('HTTP batch: escaped aggregate → 413, same request after shrinking input → 200');
} finally {
  child.kill('SIGTERM');
  const [code] = await exit;
  rmSync(profile, { recursive: true, force: true });
  assert.equal(code, 0);
}
