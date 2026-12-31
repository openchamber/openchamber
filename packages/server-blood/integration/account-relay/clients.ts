import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import type { JsonObject } from '../../../account-core/src/json.ts';

export async function until(label: string, test: () => Promise<boolean>) {
  const end = Date.now() + 30000;
  while (!await test()) {
    if (Date.now() > end) throw Error(`Timeout: ${label}`);
    await Bun.sleep(200);
  }
}

export async function login(request: (path: string, input?: JsonObject) => Promise<Response>, account: string) {
  async function call(path: string, input?: JsonObject) {
    const response = await request(`/api/openchamber-account/${path}`, input);
    assert.ok(response.ok, `${path}: ${response.status}`);
    return response.json();
  }
  const flow = await call('sign-in', { installId: randomUUID() });
  assert.equal(flow.state, 'waiting');
  const url = new URL(flow.verificationUriComplete);
  assert.ok(url.origin === 'http://127.0.0.1:28705' && url.pathname === '/verify' && url.searchParams.get('code') === flow.userCode);
  const form = await fetch(url, { redirect: 'error' });
  assert.ok(form.ok && (await form.text()).includes(`<output>${flow.userCode}</output>`));
  const accepted = await fetch(url, { method: 'POST', headers: { origin: url.origin }, redirect: 'error' });
  assert.ok(accepted.ok);
  await until('device login', async () => (await call('status')).accounts.some((a: { id: string }) => a.id === account));
  const keys = `accounts/${account}/keys`;
  const draft = await call(`${keys}/setup`, {});
  await call(`${keys}/draft/confirm`, { check: draft.kit.slice(-4) });
}

export async function profile(binary: string) {
  const cli = process.env.OCPROCESS_TEST_BINARY;
  assert.ok(cli && cli.startsWith('/') && binary.startsWith('/'));
  const home = await mkdtemp('/mnt/pages-');
  const data = `${home}/.config/openchamber`;
  const project = `${home}/project`;
  for (const dir of [data, project]) await mkdir(dir, { recursive: true, mode: 0o700 });
  let stop = async () => {};
  async function start(image = binary) {
    await stop();
    const token = randomUUID();
    const child = spawn(image, ['--port', '0'], { stdio: ['ignore', 'ignore', 'pipe'], env: {
      HOME: home, PATH: '/usr/bin:/bin', SHELL: '/bin/sh', LD_LIBRARY_PATH: resolve(image, '../../lib'),
      OPENCHAMBER_LOCAL_DIRECTORY: project, OPENCHAMBER_LOCAL_PROFILE: data, OPENCHAMBER_LOCAL_PERSISTENT: '1',
      OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_OPENCODE_BINARY: cli,
      OPENCHAMBER_LOCAL_DIST: process.env.OC_UI_DIST,
    } });
    const exit = once(child, 'exit');
    stop = async () => {
      if (child.exitCode === null && !child.signalCode) child.kill('SIGTERM');
      const timer = setTimeout(() => child.kill('SIGKILL'), 12000);
      try { assert.deepEqual(await exit, [0, null]); } finally { clearTimeout(timer); }
    };
    const lines = createInterface({ input: child.stderr });
    const [line] = await Promise.race([once(lines, 'line'), exit]);
    const base = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(line)?.[1];
    assert.ok(base, 'Expected a loopback listener');
    return async (path: string, input?: JsonObject) => {
      assert.ok(path.startsWith('/api/'));
      return fetch(base + path, { method: input ? 'POST' : 'GET', body: JSON.stringify(input), redirect: 'error',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } });
    };
  }
  return { start, project, async close() { await stop(); await rm(home, { recursive: true, force: true }); } };
}
