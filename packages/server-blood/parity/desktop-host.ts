// Plays the same requests on the old server and on Blood while a stand-in
// desktop app answers the calls behind them: update check, install, restart
// the SSH port of a linked machine, and the server a window shows behind a proxy with headers of its own.
// PARTS=live plays one part. PARTS=open,visitors ask without the window's key: with no password
// anybody on this computer comes in, another site and another name of the host do not.
//   sudo unshare -n sh -c 'ip link set lo up; exec setpriv --reuid=1000 --regid=1000 --init-groups env HOME=$HOME /usr/bin/node parity/desktop-host.ts <old checkout> <unpacked Blood package>'
import { fork } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http, { request } from 'node:http';
import net, { type AddressInfo } from 'node:net';
import { homedir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Line = { step: string; value: Json };
type Part = 'target' | 'updates' | 'absent' | 'link' | 'forward' | 'live' | 'open' | 'visitors';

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
  let window: Json = null;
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
      getDesktopRuntimeConfig: () => window,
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
  // A server without a password answers people's own scripts and a browser tab, who have no key of the window.
  if (name === 'visitors') {
    const raw = (method: string, route: string, headers: { [key: string]: string }) => new Promise<Json>((resolve, reject) => {
      const sent = request(base + route, { method, headers, agent: false, timeout: 20_000 }, (reply) => {
        const chunks: Buffer[] = [];
        reply.on('data', (chunk: Buffer) => { chunks.push(chunk); if (reply.headers['content-type']?.startsWith('text/event-stream')) { resolve({ status: reply.statusCode ?? 0, body: 'stream' }); reply.destroy(); } });
        reply.on('end', () => {
          const text = Buffer.concat(chunks).toString();
          const error = (() => { try { return JSON.parse(text).error ?? null; } catch { return null; } })();
          const cookie = (reply.headers['set-cookie'] ?? []).map((value) => value.replace(/_\d+=[^;]+/, '=').replace(/Expires=[^;]+/, 'Expires=<date>')).sort();
          resolve({ status: reply.statusCode ?? 0, error, cookie });
        });
      });
      sent.on('upgrade', (reply, socket) => { resolve({ status: reply.statusCode ?? 0 }); socket.destroy(); });
      sent.on('timeout', () => { resolve({ status: 0 }); sent.destroy(); });
      sent.on('error', reject);
      sent.end();
    });
    const host = new URL(base).host;
    const visitors: [string, { [key: string]: string }][] = [
      ['curl', {}],
      ['browser tab', { origin: base, 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' }],
      ['window', { origin: 'openchamber-ui://app', authorization: `Bearer ${token}` }],
      ['old cookie', { origin: base, cookie: `oc_ui_session_${new URL(base).port}=left-over` }],
      ['other key', { authorization: 'Bearer something-else' }],
      ['dead window key', { authorization: `Bearer oc_client_desktop_${'x'.repeat(43)}` }],
      ['other site', { origin: 'https://other.example', 'sec-fetch-site': 'cross-site' }],
      ['other name', { host: `other.example:${new URL(base).port}` }],
    ];
    const asked: [string, string][] = [['GET', '/'], ['GET', '/health'], ['GET', '/auth/session'], ['GET', '/api/config/settings'], ['GET', '/api/system/info'],
      ['GET', `/api/fs/list?path=${encodeURIComponent(path.join(home, 'project'))}`], ['GET', '/api/fs/home'], ['GET', NODES], ['GET', '/api/client-auth/clients'],
      ['GET', '/api/notifications/stream'], ['GET', '/api/passkeys'], ['GET', '/api/guests'], ['GET', '/api/no-such-route'], ['POST', '/api/client-auth/pairing']];
    for (const [who, headers] of visitors) {
      for (const [method, route] of asked) {
        lines.push({ step: `${who}: ${method} ${route.split('?')[0]}`, value: await raw(method, route, { host, ...headers }) });
      }
      lines.push({ step: `${who}: terminal socket`, value: await raw('GET', '/api/terminal/ws', { host, ...headers, connection: 'Upgrade', upgrade: 'websocket',
        'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==' }) });
    }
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
  if (name === 'live' || name === 'open') await live(name === 'open', base, token, (next) => { window = next; }, (text, value) => { lines.push({ step: text, value }); });
  await Promise.race([handle.stop({ exitProcess: false }), delay(8000)]);
  process.send?.({ lines });
}

// A server behind a proxy that turns away whoever lacks its header, and what reaches it.
async function live(keyless: boolean, base: string, token: string, show: (config: Json) => void, note: (step: string, value: Json) => void) {
  const came: string[] = [];
  let id = 'server-far'; let open = true;
  const tell = (req: http.IncomingMessage) => {
    const kept = ['x-access', 'cookie', 'authorization', 'accept', 'last-event-id', 'origin', 'x-foreign', 'sec-websocket-protocol'].filter((key) => req.headers[key] !== undefined);
    came.push(`${req.method} ${req.url} ${kept.map((key) => `${key}=${String(req.headers[key]).replace(/127\.0\.0\.1:\d+/, '<far>')}`).join(' ')}`);
  };
  const far = http.createServer((req, res) => {
    tell(req);
    if (req.headers.host?.startsWith('localhost')) came.push(`asked as localhost ${req.url}`);
    if (req.url === '/health' && (open || req.headers['x-access'])) { res.setHeader('content-type', 'application/json').end(JSON.stringify({ serverId: id })); return; }
    if (req.headers['x-access'] !== 'pass') { res.writeHead(403).end('Access'); return; }
    if (req.url?.startsWith('/api/notifications/stream?away')) { res.writeHead(302, { location: `http://localhost:${at.split(':')[1]}/api/event` }).end(); return; }
    if (req.url?.startsWith('/api/notifications/stream')) { res.writeHead(302, { location: '/api/event' }).end(); return; }
    if (req.url?.startsWith('/api/openchamber/events')) { res.writeHead(503, { 'content-type': 'text/plain' }).end('later'); return; }
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-far': '1' });
    res.write('data: one\n\n'); setTimeout(() => res.end('data: two\n\n'), 200);
  });
  far.on('upgrade', (req, line) => {
    tell(req);
    if (req.headers['x-access'] !== 'pass' || req.url?.startsWith('/api/terminal')) { line.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n'); return; }
    const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    line.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    line.on('error', () => undefined);
    line.write(Buffer.from([0x81, 2, 104, 105]));
    line.once('data', (part: Buffer) => {
      const text = Buffer.from(part.subarray(6, 6 + ((part[1] ?? 0) & 127))).map((byte, at) => byte ^ (part[2 + at % 4] ?? 0));
      line.write(Buffer.concat([Buffer.from([0x81, text.length]), text]));
      line.end(Buffer.from([0x88, 5, 0x0f, 0xa1, 98, 121, 101]));
    });
  });
  await new Promise<void>((done) => { far.listen(0, '127.0.0.1', done); });
  const at = `127.0.0.1:${(far.address() as AddressInfo).port}`;
  const config = { apiBaseUrl: `http://${at}/`, requestHeaders: { 'X-Access': 'pass', Cookie: 'door=1', Authorization: 'Bearer saved', 'bad:name': 'x', empty: ' ' }, serverId: '' };
  const key = await fetch(`${base}/auth/url-token`, { method: 'POST', headers: { authorization: `Bearer ${token}`, origin: base, 'content-type': 'application/json' }, body: '{}' }).then((reply) => reply.json()) as { token?: string };
  const address = (kind: string, target: string, signed = key.token ?? '') => `${base}/api/openchamber/realtime-proxy/${kind}?url=${encodeURIComponent(target)}${signed && `&oc_url_token=${signed}`}`;
  const seen = (step: string) => { note(`${step}: at the far server`, came.splice(0)); };
  const stream = async (step: string, target: string, more: { [name: string]: string } = {}, signed?: string) => {
    const reply = await fetch(address('sse', target, signed), { headers: { origin: base, accept: 'text/event-stream', 'last-event-id': '7', 'x-foreign': '1', ...more }, redirect: 'manual' }).catch((error) => String(error));
    if (typeof reply === 'string') note(step, reply);
    else note(step, { status: reply.status, type: reply.headers.get('content-type'), cache: reply.headers.get('cache-control'), far: reply.headers.get('x-far'), policy: reply.headers.get('content-security-policy'), body: await reply.text() });
    seen(step);
  };
  const socket = async (step: string, target: string, origin = base, signed?: string) => {
    note(step, await new Promise<Json>((done) => {
      const url = new URL(address('ws', target, signed)); const parts: Buffer[] = [];
      const line = net.connect(Number(url.port), url.hostname, () => {
        line.write(`GET ${url.pathname}${url.search} HTTP/1.1\r\nHost: ${url.host}\r\nOrigin: ${origin}\r\nX-Foreign: 1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`);
        setTimeout(() => line.write(Buffer.from([0x81, 0x83, 0, 0, 0, 0, 97, 98, 99])), 500);
      });
      const end = () => { clearTimeout(timer); line.destroy(); const whole = Buffer.concat(parts); const cut = whole.indexOf('\r\n\r\n'); done({ head: whole.subarray(0, cut).toString().toLowerCase().split('\r\n').filter((row) => !row.startsWith('date') && row !== 'content-length: 0').sort(), frames: whole.subarray(cut + 4).toString('hex') }); };
      const timer = setTimeout(end, 5000);
      line.on('data', (part: Buffer) => { parts.push(part); if (/88(02|05|1f|20|27)[0-9a-f]*$/.test(Buffer.concat(parts).toString('hex'))) setTimeout(end, 200); });
      line.on('close', end); line.on('error', () => undefined);
    }));
    seen(step);
  };
  const both = async (step: string, config_: Json) => {
    show(config_);
    await stream(`stream, ${step}`, `http://${at}/api/event?directory=%2Fp&x=1`);
    await socket(`socket, ${step}`, `ws://${at}/api/event/ws?a=1`);
  };
  if (keyless) {
    show({ ...config, serverId: id });
    await stream('no key', `http://${at}/api/event`, {}, '');
    await socket('socket with no key', `ws://${at}/api/event/ws`, base, '');
    for (const way of ['', '?oc_url_token=oc_url_wrong']) {
      for (const plain of ['/api/openchamber/events', '/api/fs/home', '/api/openchamber/nodes']) {
        const abort = new AbortController();
        const reply = await fetch(`${base}${plain}${way}`, { headers: { origin: base }, signal: abort.signal }).catch((error) => String(error));
        note(`plain ${plain}${way}`, typeof reply === 'string' ? reply : reply.status);
        abort.abort();
      }
    }
    await stream('wrong key', `http://${at}/api/event`, {}, 'oc_url_wrong');
    await socket('socket with a wrong key', `ws://${at}/api/event/ws`, base, 'oc_url_wrong');
  } else {
    await both('no window yet', { apiBaseUrl: '', requestHeaders: {} });
    await both('no headers', { ...config, requestHeaders: {} });
    await both('no name known', config);
    await both('the right server', { ...config, serverId: id });
    open = false;
    await both('health behind the door', { ...config, serverId: id });
    id = 'server-other';
    await both('another server', { ...config, serverId: 'server-far' });
    id = 'server-far'; open = true;
    await both('wrong door key', { ...config, serverId: id, requestHeaders: { 'X-Access': 'old' } });
    await both('another address', { ...config, apiBaseUrl: 'http://127.0.0.1:9' });
    for (const serverId of ['', id]) {
      show({ ...config, apiBaseUrl: 'http://127.0.0.1:9', serverId });
      await stream(`nobody there ${serverId}`, 'http://127.0.0.1:9/api/event');
      await socket(`nobody there, socket ${serverId}`, 'ws://127.0.0.1:9/api/event/ws');
    }
    for (const serverId of ['', id]) {
      show({ ...config, serverId });
      await stream(`redirected ${serverId}`, `http://${at}/api/notifications/stream`);
      await stream(`redirected away ${serverId}`, `http://${at}/api/notifications/stream?away`);
      await stream(`refused ${serverId}`, `http://${at}/api/openchamber/events`);
    }
    for (const target of [`http://${at}/api/config/settings`, `http://${at}/api/event/`, `http://other.example/api/event`, `https://${at}/api/event`, `ws://${at}/api/event`, 'nonsense', '']) await stream(`target ${target.replace(at, '<far>')}`, target);
    for (const target of [`ws://${at}/api/terminal/ws`, `ws://${at}/api/spaces/0123456789ab/terminal/ws`, `ws://${at}/api/spaces/x/terminal/ws`, `ws://${at}/api/guests/demo/surface/ws`, `ws://${at}/api/dev-tunnel`, `wss://${at}/api/event/ws`, `http://${at}/api/event/ws`]) await socket(`target ${target.replace(at, '<far>')}`, target);
    await stream('another page', `http://${at}/api/event`, { origin: 'https://foreign.example' });
    await socket('socket of another page', `ws://${at}/api/event/ws`, 'https://foreign.example');
  }
  far.closeAllConnections(); far.close();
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
      for (const name of (['updates', 'absent', 'link', 'forward', 'live', 'open', 'visitors'] as const).filter((item) => (process.env.PARTS || 'updates,absent,link,forward,live,open,visitors').split(',').includes(item))) {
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
