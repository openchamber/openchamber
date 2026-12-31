import { randomBytes, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { once } from 'node:events';
import { lstat, mkdir, mkdtemp, realpath, rm, stat } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import { isIP } from 'node:net';
import { createInterface } from 'node:readline';
import { homedir } from 'node:os';
import { join, relative, sep, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { embeddedSocket, launchBloodChild, resolveUiPassword } from '../../host/controller.mjs';
import { platformComponent } from './select.mjs';
import { parseServeCliOptions } from './subpaths/lib/server-frame/cli-options.ts';
import { isNetworkAccessBlocked, NETWORK_ACCESS_BLOCKED_ERROR } from '../../../host-shared/lib/enterprise-mode.ts';
import { createDesktopLocalClientToken, isDesktopLocalClientRequest, revokeDesktopLocalClient, trustDesktopLocalClientToken } from '../../../host-shared/lib/client-auth/desktop-local-token.ts';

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
  const upstream = request({ socketPath: state.socketPath, path: req.url, method: req.method,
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
          try { await state.updater.restart(); } catch { state.restartFailed = true; }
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

async function permissionHint(env) {
  const home = await realpath(env.HOME);
  const profile = env.OPENCHAMBER_DATA_DIR || join(home, '.config/openchamber');
  for (const path of [home, profile, env.OPENCHAMBER_LOCAL_DIST]) {
    if (!isAbsolute(path)) continue;
    let dir = '/';
    for (const part of path.split('/').filter(Boolean)) {
      dir = join(dir, part);
      const info = await lstat(dir).catch(() => null);
      if (!info?.isDirectory()) break;
      const installed = path === env.OPENCHAMBER_LOCAL_DIST;
      if (installed && dir === '/nix/store' && info.uid === 0 && (info.mode & 0o7777) === 0o1775) continue;
      if (info.mode & 0o022) {
        const action = installed
          ? 'Reinstall in a private npm prefix with umask 022 or 077.'
          : 'Remove group and other write access if this directory is yours, or use a private profile path.';
        return `Group or other users can write to ${JSON.stringify(dir)}. ${action}`;
      }
      if (dir === profile && (info.mode & 0o077)) {
        return `Only you may access ${JSON.stringify(dir)}. Check the profile owner and use mode 0700.`;
      }
    }
  }
}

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
    if (!info.isDirectory() || (!windows && (info.uid !== process.geteuid() || (info.mode & 0o022)))) {
      throw new Error(`Expected ${JSON.stringify(directory)} to be your own directory without group or other write access`);
    }
  }
  return directory;
}

async function environment(root, state, options) {
  const env = {
    PATH: '/usr/bin:/bin', HOME: homedir(), OPENCHAMBER_LOCAL_PERSISTENT: '1',
    OPENCHAMBER_LOCAL_DIRECTORY: await workspace(root), OPENCHAMBER_LOCAL_TOKEN: state.token,
    OPENCHAMBER_LOCAL_UI_PASSWORD: await resolveUiPassword({
      uiPassword: options.uiPassword ?? process.env.OPENCHAMBER_UI_PASSWORD,
      uiPasswordFile: options.uiPasswordFile ?? process.env.OPENCHAMBER_UI_PASSWORD_FILE,
    }),
    OPENCHAMBER_LOCAL_CLI_UI: '1', OPENCHAMBER_LOCAL_DIST: join(root, 'dist'),
    OPENCHAMBER_LOCAL_DICTATION: 'native',
  };
  if (windows) {
    env.PATH = join(process.env.SystemRoot, 'System32');
    env.USERPROFILE = env.HOME;
    env.OPENCHAMBER_EMBEDDED_PIPE = randomBytes(32).toString('hex');
    for (const key of ['SystemRoot', 'TEMP', 'TMP', 'APPDATA', 'LOCALAPPDATA']) {
      if (process.env[key]) env[key] = process.env[key];
    }
  }
  if (state.network) env.OPENCHAMBER_EMBEDDED_NETWORK = '1';
  if (options.apiOnly === true || /^(1|true)$/i.test(process.env.OPENCHAMBER_API_ONLY)) env.OPENCHAMBER_API_ONLY = 'true';
  if (options.desktopClientToken) env.OPENCHAMBER_LOCAL_DESKTOP_VOICE = 'embedded';
  if (state.updater) env.OPENCHAMBER_EMBEDDED_UPDATES = '1';
  if (state.forward) env.OPENCHAMBER_EMBEDDED_FORWARD = '1';
  if (options.builtInExtensionsDir) env.OPENCHAMBER_EMBEDDED_GUESTS = await realpath(options.builtInExtensionsDir);
  for (const key of ['OPENCHAMBER_DATA_DIR', 'OPENCHAMBER_CHATS_DIR',
    'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME',
    'OPENCHAMBER_ENTERPRISE_MODE', 'OPENCHAMBER_ALLOW_NETWORK_ACCESS', 'OPENCHAMBER_ACCOUNT_API_URL',
    'OPENCHAMBER_ACCOUNT_RELAY_URL', 'OPENCODE_BINARY', 'OPENCODE_CONFIG_DIR']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return env;
}

function bindHostChannel(state, stream) {
  stream.on('error', () => stream.destroy());
  const frames = createInterface({ input: stream });
  frames.on('error', () => stream.destroy());
  frames.on('line', async line => {
    let response = 'null';
    try {
      const [method, argument] = JSON.parse(line);
      if (method === 'forward' && state.forward) {
        const port = await state.forward(argument);
        if (Number.isInteger(port) && port > 0 && port <= 65535) response = String(port);
      } else if (method === 'install' && state.updater) {
        state.restartFailed = false;
        const info = await state.updater.install();
        state.ticket = randomUUID();
        response = JSON.stringify({ info, ticket: state.ticket });
      } else if (method === 'check' && state.updater) {
        response = JSON.stringify(argument === 'status' && state.restartFailed
          ? { restartFailed: true } : { info: await state.updater.check() });
      }
    } catch { }
    if (stream.writable) stream.write(Buffer.byteLength(response) < 262144 ? `${response}\n` : 'null\n');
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
  // A signal can arrive before the server is ready or again while it stops. Neither may orphan the children.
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
    await state.launch?.catch(() => {});
    await state.child?.stop();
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
    state.launch = launchBloodChild({
      binary: join(root, windows ? 'bin/openchamber-server.exe' : 'bin/openchamber-server'), directory: process.cwd(), embeddedDir: state.dir,
      windowChannel: state.updater || state.forward ? stream => bindHostChannel(state, stream) : undefined,
      ipc: {}, startTimeoutMs: 30000,
    }, { port: state.port, signal: abort.signal }, () => env);
    try {
      state.child = await state.launch;
    } catch (error) {
      if (!windows && !abort.signal.aborted) {
        const hint = await permissionHint(env).catch(() => null);
        if (hint) throw new Error(hint, { cause: error });
      }
      throw error;
    }
    abort.signal.throwIfAborted();
    state.child.closed.then(() => state.stop());
    server.once('close', () => state.stop());
    state.ready = true;
    return {
      expressApp: app, httpServer: server, getPort: () => server.address()?.port ?? null,
      getOpenCodePort: state.child.getOpenCodePort, isReady: state.child.isReady,
      getManagedOpenCodePreflight: async () => state.child.isReady(),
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

async function startCommand(options) {
  const { httpServer, stop } = await startWebUiServer(options);
  const { address, port } = httpServer.address();
  if (process.send) {
    await new Promise((resolve, reject) => {
      process.send({ type: 'openchamber:ready', port, unauthenticatedLan: false }, error => error ? reject(error) : resolve());
    }).catch(async error => {
      await stop();
      throw error;
    });
  }
  // Signals exit with 0 themselves. Any other end of the server is a failure a supervisor must see.
  process.exitCode = 1;
  const host = isIP(address) === 6 ? `[${address}]` : address;
  const site = `http://${['0.0.0.0', '[::]'].includes(host) ? 'localhost' : host}:${port}`;
  console.log(`OpenChamber server listening on ${host}:${port}\nHealth check: ${site}/health\nWeb interface: ${site}`);
}

// `node build/server/index.js` starts the server. An import must start nothing and load no native binding.
const currentFilename = fileURLToPath(import.meta.url);
if (process.argv[1] === currentFilename) {
  import(new URL('./lib/server-frame/cli-entry-runtime.js', import.meta.url).href).then(({ runCliEntryIfMain }) => {
    runCliEntryIfMain({ process, currentFilename, parseServeCliOptions, defaultPort: 3000,
      cloudflareProvider: 'cloudflare', managedLocalMode: 'managed-local', setExitOnShutdown() {}, startServer: startCommand });
  }).catch(error => {
    console.error('Failed to start server:', error);
    process.exit(1);
  });
}
