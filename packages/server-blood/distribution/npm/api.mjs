import { spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { once } from 'node:events';
import { lstat, mkdir, mkdtemp, realpath, rm, stat } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import net, { isIP } from 'node:net';
import { homedir } from 'node:os';
import { join, relative, sep, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { answerHostCalls, embeddedSocket, launchBloodChild, resolveUiPassword } from '../../host/controller.mjs';
import { platformComponent } from './select.mjs';
import { parseServeCliOptions } from './subpaths/lib/server-frame/cli-options.ts';
import { isNetworkAccessBlocked, NETWORK_ACCESS_BLOCKED_ERROR } from '../../../host-shared/lib/enterprise-mode.ts';
import { applyConnectAttemptTimeout } from '../../../host-shared/lib/network-defaults.ts';
import { createDesktopLocalClientToken, isDesktopLocalClientRequest, revokeDesktopLocalClient, trustDesktopLocalClientToken } from '../../../host-shared/lib/client-auth/desktop-local-token.ts';

applyConnectAttemptTimeout();
const loopback = '127.0.0.1';
const windows = process.platform === 'win32';
const signals = ['SIGINT', 'SIGTERM', 'SIGQUIT', 'SIGHUP', 'SIGUSR2'];
let current;

export function parseArgs(argv) {
  const input = argv === undefined ? process.argv.slice(2) : argv;
  const options = Array.isArray(input)
    ? { argv: input, env: process.env, defaultPort: 3000, cloudflareProvider: 'cloudflare', managedLocalMode: 'managed-local' }
    : input;
  return parseServeCliOptions({ defaultPort: 3000, ...options });
}

function headersFor(req, state) {
  const headers = { ...req.headers };
  delete headers['x-openchamber-embedded-file'];
  delete headers['x-openchamber-embedded-network'];
  if (!localAddress(req.socket.remoteAddress)) headers['x-openchamber-embedded-network'] = '1';
  delete headers['proxy-connection'];
  // The bridge is the edge. A caller cannot choose the address its attempts count under.
  for (const name of ['forwarded', 'x-real-ip', 'cf-connecting-ip', 'true-client-ip']) delete headers[name];
  const peer = req.socket.remoteAddress?.replace(/^::ffff:(?=\d+\.)/, '');
  if (peer) headers['x-forwarded-for'] = peer;
  else delete headers['x-forwarded-for'];
  const auth = headers.authorization;
  if (auth?.startsWith('Bearer ') && isDesktopLocalClientRequest(auth.slice(7), req)) {
    headers.authorization = `Bearer ${state.token}`;
  }
  if (req.method === 'GET' && req.url.startsWith('/api/fs/')) {
    const { pathname, searchParams } = new URL(req.url, 'http://localhost');
    const grant = state.files.get(searchParams.get('outsideFileGrant'));
    if (grant && grant.expiresAt > Date.now() && grant.routes.has(pathname) &&
        searchParams.get('allowOutsideWorkspace') === 'true' && searchParams.get('path') === grant.path) {
      const path = windows ? grant.path.replaceAll('\\', '/').replace(/^[a-z]:/, drive => drive.toUpperCase()) : grant.path;
      headers['x-openchamber-embedded-file'] = Buffer.from(path).toString('hex');
    }
  }
  return headers;
}

function localAddress(ip) {
  return ip === '::1' || (isIP(ip) === 4 && ip.startsWith('127.')) || ip?.startsWith('::ffff:127.');
}

// The page route of the old server answered any GET that was not an API or asset path.
const SPA_PAGE = /^(?!\/api|\/linear|.*\.(?:js|css|svg|png|jpg|jpeg|gif|ico|woff|woff2|ttf|eot|map)).*$/;
const BAD_PERCENT = /%(?![0-9a-fA-F]{2})/;

function oldMissingPage(res, method, path) {
  const escaped = path.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const body = `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>Error</title>\n</head>\n<body>\n<pre>Cannot ${method} ${escaped}</pre>\n</body>\n</html>\n`;
  res.writeHead(404, { 'content-type': 'text/html; charset=utf-8', 'content-length': Buffer.byteLength(body),
    'content-security-policy': "default-src 'none'", 'x-content-type-options': 'nosniff' });
  res.end(body);
}

function admitted(state, req) {
  const host = req.headers.host;
  const origin = req.headers.origin;
  if (!state?.ready || req.socket.localPort !== state.port || !host ||
      Object.values(req.headersDistinct).some(values => values.length > 1)) return false;
  const address = req.socket.localAddress?.replace(/^::ffff:(?=\d+\.)/, '');
  const local = localAddress(req.socket.remoteAddress);
  if (!local && (!state.network || req.headers.authorization || isNetworkAccessBlocked())) return false;
  const names = [isIP(address) === 6 ? `[${address}]` : address, state.hostname];
  if (local && localAddress(address)) names.push('localhost');
  if (!names.some(name => name && host === `${name}:${state.port}`)) return false;
  return !origin || origin === `http://${host}` || (local && origin === 'openchamber-ui://app');
}

function forward(state, req, res, head) {
  const fail = () => {
    if (!head && !res.headersSent) res.writeHead(502).end();
    else res.destroy();
  };
  if (!admitted(state, req) || !req.url.startsWith('/')) {
    if (head) res.destroy();
    else res.writeHead(400).end();
    return;
  }
  let target = req.url;
  if (BAD_PERCENT.test(target)) {
    const path = target.slice(0, target.includes('?') ? target.indexOf('?') : undefined);
    if (!(req.method === 'GET' || req.method === 'HEAD') || !SPA_PAGE.test(path)) {
      if (head) res.destroy();
      else oldMissingPage(res, req.method, path);
      return;
    }
    target = '/';
  }
  const upstream = request({ socketPath: state.socketPath, path: target, method: req.method,
    agent: false, headers: headersFor(req, state) });
  upstream.on('error', fail);
  res.on('close', () => upstream.destroy());
  upstream.on('response', reply => {
    reply.on('error', fail);
    if (head) {
      reply.resume();
      res.end(`HTTP/1.1 ${reply.statusCode} ${reply.statusMessage}\r\nConnection: close\r\n\r\n`);
      return;
    }
    const ticket = reply.headers['x-openchamber-embedded-restart'];
    if (ticket) {
      delete reply.headers['x-openchamber-embedded-restart'];
      if (ticket === state.ticket && reply.statusCode === 200) {
        state.ticket = undefined;
        res.once('finish', () => setImmediate(async () => {
          if (!state.ready) return;
          try { await state.updater.restart(); } catch (error) {
            state.restartError = error instanceof Error ? error.message : 'Failed to restart after desktop update';
          }
        }));
      }
    }
    res.writeHead(reply.statusCode, ticket ? reply.headers : reply.rawHeaders);
    res.flushHeaders();
    res.on('close', () => reply.destroy());
    reply.pipe(res);
  });
  if (!head) {
    req.on('error', () => upstream.destroy());
    req.pipe(upstream);
    return;
  }
  upstream.on('upgrade', (reply, peer, first) => {
    peer.on('error', () => res.destroy());
    peer.on('close', () => res.destroy());
    res.on('error', () => peer.destroy());
    res.on('close', () => peer.destroy());
    let handshake = 'HTTP/1.1 101 Switching Protocols\r\n';
    for (let i = 0; i < reply.rawHeaders.length; i += 2) {
      handshake += `${reply.rawHeaders[i]}: ${reply.rawHeaders[i + 1]}\r\n`;
    }
    res.write(`${handshake}\r\n`, 'latin1');
    if (first.length) res.write(first);
    if (head.length) peer.write(head);
    peer.pipe(res).pipe(peer);
  });
  upstream.end();
}

export function setupProxy(...[app]) {
  const state = current;
  app.use((req, res, next) => {
    if (req.url.startsWith('/api/')) forward(state, req, res);
    else next();
  });
}

async function reload(state) {
  if (!state?.ready) throw new Error('OpenChamber is not running');
  await new Promise((resolve, reject) => {
    const req = request({ method: 'POST', socketPath: state.socketPath, path: '/api/config/reload',
      headers: { host: `${loopback}:${state.port}`, authorization: `Bearer ${state.token}`, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(60000), agent: false }, res => {
      res.on('error', reject);
      res.on('end', () => res.statusCode === 200 ? resolve() : reject(new Error(`Core reload failed: ${res.statusCode}`)));
      res.resume();
    });
    req.on('error', reject);
    req.end('{}');
  });
  await state.child.refreshHealth();
}

export async function restartOpenCode() { await reload(current); }
export async function gracefulShutdown(options = {}) { await current?.stop(options); }

async function workspace(root) {
  const cwd = process.cwd();
  const home = await realpath(homedir());
  const installed = relative(cwd, root);
  if (relative(cwd, home) && (isAbsolute(installed) || installed === '..' || installed.startsWith(`..${sep}`))) return cwd;
  let directory = home;
  for (const part of ['.local', 'share', 'openchamber', 'chats']) {
    directory = join(directory, part);
    await mkdir(directory, { mode: 0o700 }).catch(error => {
      if (error.code !== 'EEXIST') throw error;
    });
    const info = await lstat(directory);
    if (!info.isDirectory()) throw new Error(`Expected ${JSON.stringify(directory)} to be a directory`);
  }
  return directory;
}

const launchName = /^(OPENCHAMBER_(LOCAL|EMBEDDED|SERVICE|DESKTOP|HANDOFF|UPDATE_OWNER|UI_PASSWORD|TERMINAL_PATH|RUNTIME|VERSION|INJECTED_ENV|DOCKER|FOREGROUND_BIND|HOST|API_ONLY)(_|$)|(ELECTRON_RUN_AS_NODE|NODE_CHANNEL_FD|ARGV0|HOME)$)/i;

async function environment(root, state, options) {
  const env = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (!launchName.test(name)) env[windows && name.toUpperCase() === 'PATH' ? 'PATH' : name] = value;
  }
  env.PATH ||= windows ? join(process.env.SystemRoot, 'System32') : '/usr/bin:/bin';
  Object.assign(env, {
    HOME: homedir(), OPENCHAMBER_LOCAL_PERSISTENT: '1',
    OPENCHAMBER_LOCAL_DIRECTORY: await workspace(root), OPENCHAMBER_LOCAL_TOKEN: state.token,
    OPENCHAMBER_LOCAL_UI_PASSWORD: await resolveUiPassword({
      uiPassword: options.uiPassword === undefined || options.uiPassword === null
        ? (process.env.OPENCHAMBER_UI_PASSWORD || process.env.OPENCODE_UI_PASSWORD)
        : options.uiPassword,
      uiPasswordFile: options.uiPasswordFile ?? process.env.OPENCHAMBER_UI_PASSWORD_FILE,
    }),
    OPENCHAMBER_LOCAL_CLI_UI: '1', OPENCHAMBER_LOCAL_DIST: join(root, 'dist'),
    OPENCHAMBER_LOCAL_DICTATION: 'native',
  });
  if (windows) {
    env.USERPROFILE = env.HOME;
    env.OPENCHAMBER_EMBEDDED_PIPE = randomBytes(32).toString('hex');
  }
  if (state.network) env.OPENCHAMBER_EMBEDDED_NETWORK = '1';
  if (options.apiOnly === true || /^(1|true)$/i.test(process.env.OPENCHAMBER_API_ONLY)) env.OPENCHAMBER_API_ONLY = 'true';
  if (options.desktopClientToken) env.OPENCHAMBER_LOCAL_DESKTOP_VOICE = 'embedded';
  if (state.updater) env.OPENCHAMBER_EMBEDDED_UPDATES = '1';
  if (state.forward) env.OPENCHAMBER_EMBEDDED_FORWARD = '1';
  if (options.builtInExtensionsDir) env.OPENCHAMBER_EMBEDDED_GUESTS = await realpath(options.builtInExtensionsDir);
  return env;
}

function bindHostChannel(state, stream) {
  const { updater } = state;
  answerHostCalls(stream, {
    forward: state.forward,
    updater: updater && {
      check: () => updater.check(),
      install: () => {
        state.restartError = null;
        return updater.install();
      },
    },
    restartError: () => state.restartError,
    installed: () => state.ticket = randomUUID(),
  });
}

export async function startWebUiServer(options = {}) {
  if (current) throw new Error('OpenChamber is already running');
  const { port = 3000, desktopClientToken, desktopUpdater } = options;
  const host = options.host?.trim() || process.env.OPENCHAMBER_HOST?.trim() || loopback;
  if (!Number.isInteger(port) || port < 0 || port > 65535 ||
      (!isIP(host) && !/^[a-z0-9._-]+$/i.test(host))) {
    throw new Error('Expected a host and a valid port');
  }
  const { root } = platformComponent();
  const app = express();
  app.disable('x-powered-by');
  const sockets = new Set();
  const state = { files: new Map(), ready: false, token: desktopClientToken ? createDesktopLocalClientToken() : randomBytes(32).toString('hex') };
  if (['check', 'install', 'restart'].every(key => typeof desktopUpdater?.[key] === 'function')) state.updater = desktopUpdater;
  if (typeof options.desktopSshForward === 'function') state.forward = options.desktopSshForward.bind(options);
  const server = createServer((req, res) => {
    if (!state.ready) return res.writeHead(503).end();
    if (!admitted(state, req)) return res.writeHead(403).end();
    if (req.headers.origin === 'openchamber-ui://app') return forward(state, req, res);
    app(req, res, error => error ? res.writeHead(500).end() : forward(state, req, res));
  });
  server.on('connection', socket => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  server.on('upgrade', (req, socket, head) => {
    if (req.headers.upgrade?.toLowerCase() !== 'websocket') return socket.destroy();
    forward(state, req, socket, head);
  });
  const abort = new AbortController();
  const shutdown = async () => {
    await state.stop();
    if (options.exitOnShutdown !== false) process.exit(0);
  };
  async function close({ exitProcess = false } = {}) {
    state.ready = false;
    abort.abort();
    const closed = new Promise(resolve => server.close(resolve));
    for (const socket of sockets) socket.destroy();
    await closed;
    const pending = await state.launch?.catch(() => null);
    await (state.child ?? pending)?.stop().catch(() => {});
    state.files.clear();
    revokeDesktopLocalClient();
    const dir = await state.directory?.catch(() => {});
    if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 5 });
    for (const signal of signals) process.off(signal, shutdown);
    if (current === state) current = undefined;
    if (exitProcess) process.exit(0);
  }
  state.stop = opts => state.stopping ??= close(opts);
  current = state;
  if (options.attachSignals !== false) for (const signal of signals) process.on(signal, shutdown);
  try {
    if (desktopClientToken) trustDesktopLocalClientToken(desktopClientToken);
    state.directory = realpath(windows ? homedir() : '/tmp').then(path => mkdtemp(join(path, 'oc-api-')));
    state.dir = await state.directory;
    abort.signal.throwIfAborted();
    const address = host === 'localhost' ? loopback : isIP(host) ? host : (await lookup(host)).address;
    state.hostname = !isIP(host) ? host : undefined;
    state.network = !localAddress(address);
    const env = await environment(root, state, options);
    state.socketPath = embeddedSocket(state.dir, env);
    abort.signal.throwIfAborted();
    if (state.network) {
      if (isNetworkAccessBlocked()) throw new Error(NETWORK_ACCESS_BLOCKED_ERROR);
      if (!env.OPENCHAMBER_LOCAL_UI_PASSWORD.trim()) throw new Error('Network access requires a UI password');
    }
    server.listen(port, address);
    await once(server, 'listening', { signal: abort.signal });
    state.port = server.address().port;
    const launchChild = () => launchBloodChild({
      binary: join(root, windows ? 'bin/openchamber-server.exe' : 'bin/openchamber-server'), directory: process.cwd(), embeddedDir: state.dir,
      windowChannel: state.updater || state.forward ? stream => bindHostChannel(state, stream) : undefined,
      ipc: {}, startTimeoutMs: 30000,
      onLine: line => { if (line.includes('blood trap:')) console.error(`[openchamber] ${line}`); },
    }, { port: state.port, signal: abort.signal }, () => env);
    const crashes = [];
    const watchChild = child => {
      child.closed.then(async event => {
        if (state.stopping || abort.signal.aborted || state.child !== child) return;
        if (event?.stopping || event?.code === 0 || event?.code === 2 || event?.code === 75 || event?.code === 78) {
          state.child = null;
          void state.stop();
          return;
        }
        const now = Date.now();
        while (crashes.length && now - crashes[0] > 60_000) crashes.shift();
        crashes.push(now);
        const how = event?.signal ? `signal ${event.signal}` : `exit code ${event?.code}`;
        if (crashes.length > 10) {
          console.error(`[openchamber] server crashed ${crashes.length} times in 60 seconds (${how}); stopping`);
          state.child = null;
          void state.stop();
          return;
        }
        console.error(`[openchamber] server crashed (${how}); restarting (${crashes.length} of 10 in 60 seconds)`);
        if (state.stopping || abort.signal.aborted) return;
        if (!windows) await rm(state.socketPath, { force: true }).catch(() => {});
        if (state.stopping || abort.signal.aborted) return;
        const launch = launchChild();
        state.launch = launch;
        let next;
        try {
          next = await launch;
        } catch (error) {
          console.error('[openchamber] server could not restart:', error?.message || error);
          state.child = null;
          void state.stop();
          return;
        }
        if (state.stopping || abort.signal.aborted) {
          state.child = next;
          await next.stop().catch(() => {});
          return;
        }
        state.child = next;
        watchChild(next);
      }).catch(() => {});
    };
    state.launch = launchChild();
    state.child = await state.launch;
    abort.signal.throwIfAborted();
    watchChild(state.child);
    server.once('close', () => state.stop());
    state.ready = true;
    return {
      expressApp: app, httpServer: server, getPort: () => server.address()?.port ?? null,
      getOpenCodePort: () => state.child?.getOpenCodePort() ?? null,
      isReady: () => state.ready && (state.child?.isReady() ?? false),
      getManagedOpenCodePreflight: async () => state.ready && (state.child?.isReady() ?? false),
      restartOpenCode: () => reload(state), stop: state.stop,
      trustDesktopClientToken(token) {
        if (!state.ready) throw new Error('OpenChamber is not running');
        trustDesktopLocalClientToken(token);
      },
      async mintOutsideFileGrant(filePath, scopes) {
        const path = await realpath(filePath);
        if (!(await stat(path)).isFile() || !state.ready) throw new Error('Expected a regular file and a running server');
        const routes = new Set(scopes.filter(scope => ['stat', 'read', 'raw'].includes(scope)).map(scope => `/api/fs/${scope}`));
        const now = Date.now();
        for (const [key, file] of state.files) if (file.expiresAt <= now) state.files.delete(key);
        const outsideFileGrant = randomUUID();
        const expiresAt = now + 600000;
        state.files.set(outsideFileGrant, { path, expiresAt, routes });
        return { path, outsideFileGrant, expiresAt };
      },
    };
  } catch (error) {
    await state.stop();
    throw error;
  }
}

function answers(net, port, host) {
  return new Promise(resolve => {
    const socket = net.connect({ port, host });
    let text = '';
    socket.setTimeout(2000, () => socket.destroy());
    socket.on('connect', () => socket.write(`GET /health HTTP/1.1\r\nHost: localhost:${port}\r\nConnection: close\r\n\r\n`));
    socket.on('data', chunk => { text += chunk; });
    socket.on('error', () => {});
    socket.on('close', () => resolve(text.startsWith('HTTP/1.1 200')));
  });
}

const announce = `
const answers = ${answers};
const [, pid, port, host, message] = process.argv;
(async () => {
  for (;;) {
    try { process.kill(Number(pid), 0); } catch { return; }
    if (await answers(require('node:net'), Number(port), host)) return require('node:fs').writeSync(3, message + '\\n');
    await new Promise(resolve => setTimeout(resolve, 100));
  }
})();`;

function alive(pid) {
  try {
    return process.kill(pid, 0);
  } catch (error) {
    return error.code === 'EPERM';
  }
}

async function freePort(host) {
  const probe = createServer().listen(0, host);
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  return port;
}

async function startCommand(options) {
  const { root } = platformComponent();
  const command = join(root, 'bin', windows ? 'openchamber.exe' : 'openchamber');
  const host = options.host?.trim() || process.env.OPENCHAMBER_HOST?.trim() || loopback;
  const port = options.port || await freePort(host);
  const env = { ...process.env, OPENCHAMBER_UI_PASSWORD: options.uiPassword || undefined, OPENCHAMBER_SERVER_ENTRY: '1' };
  for (const name of ['OPENCHAMBER_INJECTED_ENV', 'OPENCHAMBER_PORT', 'OPENCHAMBER_HOST', 'OPENCHAMBER_API_ONLY', 'OPENCHAMBER_RUNTIME']) delete env[name];
  if (env.OPENCHAMBER_UI_PASSWORD === undefined) delete env.OPENCHAMBER_UI_PASSWORD;
  const args = ['serve', '--foreground', '--port', String(port), '--host', host, ...options.apiOnly ? ['--api-only'] : []];
  const address = { '0.0.0.0': loopback, '::': '::1' }[host] ?? host;
  const open = Boolean(host !== 'localhost' && !localAddress(host) && !options.uiPassword && !env.OPENCHAMBER_UI_PASSWORD_FILE);
  const message = { type: 'openchamber:ready', port, unauthenticatedLan: open };
  if (process.send && !windows) {
    const older = spawnSync(command, ['--older-servers'], { env, encoding: 'utf8' }).stdout.split('\n').filter(Boolean).map(Number);
    if (older.length) {
      console.log(`Waiting for the older OpenChamber server to stop (PID: ${older.join(', ')})`);
      process.send(message);
      while (older.some(alive)) await new Promise(resolve => setTimeout(resolve, 100));
      env.OPENCHAMBER_SERVER_ENTRY = 'waited';
    }
  }
  if (!windows && typeof process.execve === 'function' && !process.versions.bun) {
    if (process.connected) {
      spawnSync('/bin/sh', ['-c', '"$0" "$@" &', process.execPath, '-e', announce, String(process.pid), String(port), address, JSON.stringify(message)],
        { stdio: ['ignore', 'ignore', 'ignore', process.channel.fd] });
    }
    process.execve(command, [command, ...args], env);
  }
  const child = spawn(command, args, { stdio: 'inherit', env });
  for (const signal of signals) process.on(signal, () => child.kill(signal));
  child.on('error', error => { throw error; });
  child.on('exit', (code, signal) => process.exit(signal ? 0 : code ?? 1));
  while (process.connected) {
    if (await answers(net, port, address)) {
      process.send(message);
      break;
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}

const currentFilename = fileURLToPath(import.meta.url);
if (process.argv[1] === currentFilename) {
  Promise.resolve(parseArgs()).then(startCommand).catch(error => {
    console.error('Failed to start server:', error);
    process.exit(1);
  });
}
