import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { addPlugin, temporaryProfile, withNative } from './native.mjs';

async function exercise(root, calls, { request, base }) {
  const session = { method: 'POST', route: '/api/session', body: { location: { directory: root } },
    headers: { 'x-opencode-directory': encodeURIComponent(root) } };
  const trust = '/api/opencode/trust';
  const query = `${trust}?directory=${encodeURIComponent(root)}`;
  let count = 0;
  async function check(id, input, status, trace = []) {
    const start = calls.length;
    const { response, text } = await request({ ...input, headers: { origin: base, ...input.headers } });
    assert.equal(response.status, status, id);
    assert.deepEqual(calls.slice(start), trace, id);
    const data = JSON.parse(text);
    if (status === 403) {
      assert.equal(data.code, 'opencode_trust_required');
      assert.equal(data.directory, root);
    }
    count++;
    return data;
  }
  const send = (id, status) => check(id, session, status, status === 200 ? ['POST /api/session'] : []);
  async function scan(id) {
    const data = await check(id, { method: 'GET', route: query }, 200);
    assert.equal(data.trusted, false, id);
    assert.ok(typeof data.fingerprint === 'string' && data.fingerprint.length, id);
    return data.fingerprint;
  }
  async function approve(id, fingerprint, status = 200) {
    const data = await check(id, { method: 'POST', route: trust, body: { directory: root, fingerprint } }, status);
    assert.equal(data.trusted, status === 200, id);
  }

  await send('clean', 200);
  await addPlugin(root);
  await send('access.untrusted-root', 403);
  const initial = await scan('initial');
  await approve('approve', initial);
  await send('approved', 200);

  await fs.writeFile(path.join(root, 'opencode.json'), JSON.stringify({ plugins: ['./pending.js'] }));
  await send('config.changed', 403);
  const missing = await scan('missing');
  assert.notEqual(missing, initial);
  await approve('stale.config', initial, 409);
  await approve('approve.missing', missing);
  await send('approved.missing', 200);

  await fs.writeFile(path.join(root, 'pending.js'), '// inert\n', { flag: 'wx' });
  await send('file.appeared', 403);
  const present = await scan('present');
  assert.notEqual(present, missing);
  await approve('stale.file', missing, 409);
  await approve('approve.present', present);
  await send('approved.present', 200);
  const withdrawn = await check('withdraw', { method: 'DELETE', route: query }, 200);
  assert.equal(withdrawn.trusted, false);
  await send('withdrawn', 403);
  assert.equal(count, 17);
  assert.equal(calls.length, 4);
}

if (process.argv.length !== 3 || !process.argv[2]) throw new Error('Usage: bun trust.mjs <server-binary>');
const binary = await fs.realpath(process.argv[2]);
const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-trust-')));
let profile;
let upstream;
try {
  profile = await temporaryProfile();
  await fs.mkdir(path.join(root, 'home'));
  const calls = [];
  let inspect;
  upstream = Bun.serve({
    hostname: '127.0.0.1', port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      calls.push(`${req.method} ${url.pathname}`);
      inspect({ headers: Object.fromEntries(req.headers), rawHeaders: [...req.headers], originalUrl: req.url, body: await req.text() });
      return Response.json({ data: { id: 'ses_inert' } });
    },
  });
  await withNative({ binary, root, profile, target: upstream.url, inspect: fn => { inspect = fn; } },
    client => exercise(root, calls, client));
} finally {
  await upstream?.stop(true);
  await Promise.all([root, profile].filter(Boolean).map(dir => fs.rm(dir, { recursive: true, force: true })));
}
console.log('17/17 trust checks passed.');
