import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { connectSharedOpenCodeService } from './sharedOpenCodeService';

const previousState = process.env.XDG_STATE_HOME;
let state: string;
let registration: string;
beforeEach(async () => {
  state = await mkdtemp(path.join(tmpdir(), 'oc-vscode-service-'));
  registration = path.join(state, 'opencode', 'service.json');
  process.env.XDG_STATE_HOME = state;
  await mkdir(path.dirname(registration));
});
afterEach(async () => {
  if (previousState === undefined) delete process.env.XDG_STATE_HOME;
  else process.env.XDG_STATE_HOME = previousState;
  await rm(state, { recursive: true, force: true });
});

test('discovers each shared endpoint with its own credentials', async () => {
  const signal = new AbortController().signal;
  const servers = [];
  try {
    assert.equal(await connectSharedOpenCodeService(signal), null);
    for (const password of ['fixture-first', 'fixture-replacement']) {
      const Authorization = `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`;
      const version = '2.4.6';
      const server = createServer((request, response) => {
        if (request.headers.authorization !== Authorization) {
          response.writeHead(401).end();
          return;
        }
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ version, pid: process.pid }));
      });
      servers.push(server);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      assert.ok(address && typeof address !== 'string');
      const url = `http://127.0.0.1:${address.port}`;
      await writeFile(registration, JSON.stringify({ url, version, pid: process.pid, password }));
      assert.deepEqual(await connectSharedOpenCodeService(signal), { url, authHeaders: { Authorization }, version });
    }
  } finally {
    await Promise.all(servers.map((server) => new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    })));
  }
});

test('rejects a non-loopback registration before using its password', async (testContext) => {
  await writeFile(registration, JSON.stringify({ url: 'http://192.0.2.1:4096', pid: process.pid, password: 'fixture' }));
  const fetch = testContext.mock.method(globalThis, 'fetch', () => assert.fail('Non-loopback requests must not reach fetch'));
  await assert.rejects(connectSharedOpenCodeService(new AbortController().signal), /not on loopback/);
  assert.equal(fetch.mock.callCount(), 0);
});

test('discovers an IPv4-mapped loopback registration', async (testContext) => {
  await writeFile(registration, JSON.stringify({ url: 'http://[::ffff:127.0.0.1]:4096', pid: process.pid }));
  testContext.mock.method(globalThis, 'fetch', async () => Response.json({ version: '2.4.6', pid: process.pid }));
  const connection = await connectSharedOpenCodeService(new AbortController().signal);
  assert.equal(connection?.url, 'http://[::ffff:7f00:1]:4096');
});

test('waits on a live unready registration without resolving another CLI', async (testContext) => {
  const controller = new AbortController();
  await writeFile(registration, JSON.stringify({ url: 'http://127.0.0.1:4096', pid: process.pid }));
  let requests = 0;
  testContext.mock.method(globalThis, 'fetch', async () => {
    requests += 1;
    if (requests === 2) controller.abort();
    return Response.json({ version: '2.4.6', pid: process.pid }, { status: 503 });
  });
  await assert.rejects(connectSharedOpenCodeService(
    controller.signal,
    () => assert.fail('Must keep the existing service'),
    { unverifiedGraceMs: 0 },
  ), {
    name: 'AbortError',
  });
  assert.equal(requests, 2);
});

test('can start once an unready service releases its registration', async (testContext) => {
  await writeFile(registration, JSON.stringify({ url: 'http://127.0.0.1:4096', pid: process.pid }));
  testContext.mock.method(globalThis, 'fetch', async () => {
    await rm(registration);
    return Response.json({}, { status: 503 });
  });
  await assert.rejects(connectSharedOpenCodeService(
    new AbortController().signal,
    () => { throw new Error('CLI resolution reached'); },
  ), /CLI resolution reached/);
});

test('connects to a service that proves its registered PID without launching', async (testContext) => {
  await writeFile(registration, JSON.stringify({ url: 'http://127.0.0.1:4096', pid: process.pid }));
  testContext.mock.method(globalThis, 'fetch', async () => Response.json({ version: '2.4.6', pid: process.pid }));
  const connection = await connectSharedOpenCodeService(
    new AbortController().signal,
    () => assert.fail('Must reuse the existing service'),
    { unverifiedGraceMs: 0 },
  );
  assert.equal(connection?.version, '2.4.6');
});

test('launches at once when another process answers a live registered PID', async (testContext) => {
  await writeFile(registration, JSON.stringify({ url: 'http://127.0.0.1:4096', pid: process.pid }));
  testContext.mock.method(globalThis, 'fetch', async () => Response.json({ version: '2.4.6', pid: process.pid + 1 }));
  const started = Date.now();
  await assert.rejects(connectSharedOpenCodeService(
    new AbortController().signal,
    () => { throw new Error('CLI resolution reached'); },
    { unverifiedGraceMs: 60_000 },
  ), /CLI resolution reached/);
  assert.ok(Date.now() - started < 5000);
});

test('launches after the grace period when a live registered PID never answers', async (testContext) => {
  await writeFile(registration, JSON.stringify({ url: 'http://127.0.0.1:4096', pid: process.pid }));
  testContext.mock.method(globalThis, 'fetch', async () => { throw new TypeError('fetch failed'); });
  const started = Date.now();
  await assert.rejects(connectSharedOpenCodeService(
    new AbortController().signal,
    () => { throw new Error('CLI resolution reached'); },
    { unverifiedGraceMs: 500 },
  ), /CLI resolution reached/);
  assert.ok(Date.now() - started >= 500);
});

test('refuses to start a daemon configured to listen on the network', async () => {
  const cli = path.join(state, 'fake-opencode.cjs');
  await writeFile(cli, `
    if (process.argv.includes('--version')) console.log('2.4.6');
    else if (process.argv.includes('hostname')) console.log('0.0.0.0');
    else process.exit(1);
  `);
  await assert.rejects(connectSharedOpenCodeService(
    new AbortController().signal,
    () => ({ binary: process.execPath, args: [cli] }),
  ), /configured to listen outside loopback/);
});

test('tries a new contender after a clean exit leaves no registered process', async () => {
  const cli = path.join(state, 'fake-opencode.cjs');
  const started = path.join(state, 'started');
  await writeFile(cli, `
    const fs = require('node:fs');
    if (process.argv.includes('--version')) console.log('2.4.6');
    else if (process.argv.includes('hostname')) console.log('127.0.0.1');
    else {
      const marker = ${JSON.stringify(started)};
      if (fs.existsSync(marker)) process.exit(5);
      fs.writeFileSync(marker, '');
    }
  `);
  await assert.rejects(connectSharedOpenCodeService(
    AbortSignal.timeout(5000),
    () => ({ binary: process.execPath, args: [cli] }),
  ), /exited with code 5/);
});

test('enterprise policy refuses shared service startup before resolving the CLI', async () => {
  const previous = process.env.OPENCHAMBER_ENTERPRISE_MODE;
  process.env.OPENCHAMBER_ENTERPRISE_MODE = '1';
  try {
    await assert.rejects(connectSharedOpenCodeService(
      new AbortController().signal,
      () => assert.fail('Enterprise mode must not launch a daemon'),
    ), /Enterprise mode can only connect/);
  } finally {
    if (previous === undefined) delete process.env.OPENCHAMBER_ENTERPRISE_MODE;
    else process.env.OPENCHAMBER_ENTERPRISE_MODE = previous;
  }
});
