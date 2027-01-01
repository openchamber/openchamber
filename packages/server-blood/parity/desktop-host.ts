// Plays the same requests on the old server and on Blood while a stand-in
// desktop app answers the calls behind them: update check, install, restart
// and the SSH port of a linked machine.
//   sudo unshare -n sh -c 'ip link set lo up; exec setpriv --reuid=1000 --regid=1000 --init-groups env HOME=$HOME /usr/bin/node parity/desktop-host.ts <old checkout> <unpacked Blood package>'
import { fork } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Line = { step: string; value: Json };
type Part = 'target' | 'updates' | 'absent' | 'link' | 'forward';

const NODES = '/api/openchamber/nodes';
const CHECK = '/api/openchamber/update-check?appType=web&currentVersion=1.0.0&reportUsage=false';
const INSTALL = '/api/openchamber/update-install';
const password = 'a-long-password-for-this-stand-only';
const update = { available: true, currentVersion: '1.0.0', version: '9.9.9', body: 'Notes' };
const [first = '', second = '', ...rest] = process.argv.slice(2);

async function part(name: Part, kind: string, old: string, blood: string, home: string, target: number) {
  const lines: Line[] = [];
  const calls: string[] = [];
  const token = `oc_client_desktop_${randomBytes(32).toString('base64url')}`;
  const app = {
    check: async (): Promise<object> => update,
    install: async (): Promise<object> => update,
    restart: async (): Promise<void> => {},
    forward: async (): Promise<number | null> => target,
  };
  const note = (text: string) => { calls.push(text); };
  const connected = name !== 'absent' && name !== 'target' && name !== 'link';
  const options = {
    port: 0, host: '127.0.0.1', uiPassword: name === 'target' ? password : '', attachSignals: false, exitOnShutdown: false,
    desktopClientToken: token, onDesktopNotification: () => {},
    ...(connected && {
      desktopUpdater: {
        check: () => { note('check'); return app.check(); },
        install: () => { note('install'); return app.install(); },
        restart: () => { note('restart'); return app.restart(); },
      },
      desktopSshForward: (hostId: string) => { note(`forward ${hostId}`); return app.forward(); },
    }),
  };
  const data = path.join(home, 'data');
  let handle;
  if (kind === 'old') {
    Object.assign(process.env, { OPENCHAMBER_RUNTIME: 'desktop', OPENCHAMBER_DIST_DIR: path.join(home, 'dist') });
    const { startWebUiServer } = await import(path.join(old, 'packages/web/build/server/index.js'));
    handle = await startWebUiServer(options);
  } else {
    const { startDesktopBlood } = await import('../../electron/server-service/blood.mjs');
    handle = await startDesktopBlood({
      bloodRoot: blood, settingsPath: path.join(data, 'settings.json'), opencodeCwd: path.join(home, 'project'), userDataDir: home,
      appVersion: '1.0.0', packaged: false, resourcesPath: home,
    }, { ...options, lanActive: false });
  }
  const base = `http://127.0.0.1:${handle.getPort()}`;
  const ask = async (method: string, target_: string, body?: object, auth = `Bearer ${token}`) => {
    const reply = await fetch(base + target_, {
      method, body: body && JSON.stringify(body), signal: AbortSignal.timeout(90_000),
      headers: { origin: base, ...(auth && { authorization: auth }), ...(body && { 'content-type': 'application/json' }) },
    });
    const text = await reply.text();
    let value: Json = text;
    try { value = JSON.parse(text); } catch { /* text */ }
    return { status: reply.status, body: value, ticket: reply.headers.get('x-openchamber-embedded-restart') };
  };
  const step = async (text: string, method: string, target_: string, body?: object, auth?: string) => {
    lines.push({ step: text, value: await ask(method, target_, body, auth) });
  };
  const seen = (text: string) => { lines.push({ step: `${text}: asked of the app`, value: calls.splice(0) }); };
  const fail = (text: string) => async () => { throw new Error(text); };

  if (name === 'target') {
    process.send?.({ port: handle.getPort() });
    return;
  }
  if (name === 'absent') {
    await step('check', 'GET', CHECK);
    await step('install', 'POST', INSTALL);
    // The window is the owner here, not a paired machine.
    lines.push({ step: 'pages that wait for an answer', value: (await ask('GET', '/api/openchamber/render/later')).status });
  }
  if (name === 'updates') {
    await step('check', 'GET', CHECK);
    app.check = async () => ({ available: false, currentVersion: '1.0.0' });
    await step('nothing new', 'GET', CHECK);
    app.check = async () => ({ ...update, installBlocked: 'desktop-host' });
    await step('blocked check', 'GET', CHECK);
    app.check = fail('offline');
    await step('failed check', 'GET', CHECK);
    // Blood asks the desktop window for its token on every route, the old server on none of these.
    for (const [method, route] of [['GET', '/api/config/settings'], ['GET', CHECK], ['POST', INSTALL]] as const) {
      const { status } = await ask(method, route, undefined, '');
      console.error(`${kind}: ${method} ${route.split('?')[0]} without a login: ${status}`);
    }
    calls.splice(0);
    await ask('GET', CHECK);
    seen('checks');
    app.install = async () => ({ available: false });
    await step('nothing to install', 'POST', INSTALL);
    app.install = async () => ({ ...update, installBlocked: 'desktop-host' });
    await step('blocked install', 'POST', INSTALL);
    app.install = fail('disk full');
    await step('failed install', 'POST', INSTALL);
    await delay(1500);
    seen('no installs');
    app.check = async () => update;
    app.restart = fail('restart refused');
    app.install = async () => update;
    await step('install', 'POST', INSTALL);
    await delay(1500);
    seen('install');
    await step('status after a failed restart', 'GET', `${CHECK}&updateStatus=true`);
    await step('check after a failed restart', 'GET', CHECK);
    app.restart = async () => {};
    app.install = async () => { await delay(3000); return update; };
    const slow = ask('POST', INSTALL);
    await delay(300);
    const began = Date.now();
    await step('check during an install', 'GET', CHECK);
    lines.push({ step: 'the check waited for the install', value: Date.now() - began > 2000 });
    lines.push({ step: 'slow install', value: await slow });
    await delay(1500);
    await step('status after the restart', 'GET', `${CHECK}&updateStatus=true`);
    calls.sort();
    seen('slow install');
  }
  const machine = async () => {
    const { body } = await ask('GET', NODES);
    const node = (body as { nodes?: { [key: string]: Json }[] }).nodes?.[0] ?? {};
    return { state: node.state ?? node.status ?? null, route: node.route ?? null, error: node.error ?? null, reason: node.reason ?? null };
  };
  // Both servers look again on their own clocks, so the stand waits for the
  // state the app's answer leads to and compares only that.
  const settle = async (text: string, linked: boolean) => {
    const { body } = await ask('GET', NODES);
    const id = String((body as { nodes?: { id: string }[] }).nodes?.[0]?.id);
    calls.splice(0);
    for (let i = 0; i < 90; i += 1) {
      const now = await machine();
      if ((now.error === null) === linked && calls.length > 0) break;
      if (i % 10 === 0) await ask('POST', `${NODES}/${id}/retry`);
      await delay(1000);
    }
    lines.push({ step: `${text}: machine`, value: await machine() });
    lines.push({ step: `${text}: asked of the app`, value: [...new Set(calls.splice(0))] });
  };
  if (name === 'link') {
    const added = await ask('POST', NODES, { method: 'password', url: `http://127.0.0.1:${target}`, password });
    lines.push({ step: 'add', value: added.status });
    if (added.status >= 300) console.error(`${kind}: ${JSON.stringify(added)}`);
    await delay(1000);
  }
  if (name === 'forward') {
    await delay(2000);
    lines.push({ step: 'start: machine', value: await machine() });
    app.forward = async () => null;
    await settle('no window', false);
    app.forward = async () => target;
    await settle('window again', true);
    app.forward = fail('ssh broke');
    await settle('failed port', false);
    app.forward = async () => target;
    await settle('port again', true);
    app.forward = () => new Promise(() => {});
    await settle('silent app', false);
  }
  await Promise.race([handle.stop({ exitProcess: false }), delay(8000)]);
  process.send?.({ lines });
}

if (first === '--part') {
  const [name, kind, old, blood, home, target] = [second, ...rest];
  await part(name as Part, kind, old, blood, home, Number(target));
  if (name !== 'target') process.exit(0);
} else {
  // A desktop profile may not sit in a temporary folder.
  const root = mkdtempSync(path.join(homedir(), '.oc-desktop-host-'));
  const start = (name: Part, kind: string, home: string, target = 0) => {
    // The server makes its own profile.
    for (const folder of ['', 'project', 'dist']) mkdirSync(path.join(home, folder), { recursive: true, mode: 0o700 });
    writeFileSync(path.join(home, 'dist/index.html'), '<!doctype html><title>stand</title>');
    const child = fork(import.meta.filename, ['--part', name, kind, first, second, home, String(target)], {
      execPath: '/usr/bin/node', stdio: ['ignore', 'ignore', process.env.VERBOSE ? 'inherit' : 'ignore', 'ipc'],
      env: { PATH: '/usr/bin:/bin', HOME: home, LANG: 'C.UTF-8', TMPDIR: root, OPENCHAMBER_DATA_DIR: path.join(home, 'data'),
        OPENCODE_SKIP_START: 'true', OPENCHAMBER_SKIP_ONBOARDING: '1' },
    });
    const message = new Promise<{ lines?: Line[]; port?: number }>((resolve, reject) => {
      // The old server reports its own start on this channel too.
      child.on('message', (value: { type?: string; lines?: Line[]; port?: number }) => { if (!value.type) resolve(value); });
      child.once('exit', (code) => reject(new Error(`${kind} ${name} ended with ${code}`)));
    });
    return { child, message };
  };
  const target = start('target', 'old', path.join(root, 'target'));
  let failed = 0;
  try {
    const { port = 0 } = await target.message;
    const play = async (kind: string) => {
      const found: Line[] = [];
      for (const name of ['updates', 'absent', 'link', 'forward'] as const) {
        const home = path.join(root, kind, name === 'forward' ? 'link' : name);
        if (name === 'forward') {
          const file = path.join(home, 'data/nodes/nodes.json');
          const saved = JSON.parse(readFileSync(file, 'utf8'));
          for (const node of saved.nodes) { node.route = { kind: 'forward', hostId: 'work-laptop' }; node.routes = [node.route]; }
          writeFileSync(file, JSON.stringify(saved, null, 2));
        }
        const { lines = [] } = await start(name, kind, home, port).message;
        found.push(...lines.map((line) => ({ ...line, step: `${name}: ${line.step}` })));
      }
      return found;
    };
    const [before, now] = await Promise.all([play('old'), play('blood')]);
    for (const [i, line] of before.entries()) {
      if (isDeepStrictEqual(line, now[i])) { console.log(`same  ${line.step}${process.env.VERBOSE ? ` ${JSON.stringify(line.value)}` : ''}`); continue; }
      failed += 1;
      console.log(`DIFF  ${line.step}\n  old   ${JSON.stringify(line.value)}\n  blood ${JSON.stringify(now[i]?.value)}`);
    }
    if (now.length !== before.length) failed += 1;
    console.log(`${before.length} steps, ${failed} differ`);
  } finally {
    target.child.kill('SIGKILL');
    rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  }
  process.exit(failed ? 1 : 0);
}
