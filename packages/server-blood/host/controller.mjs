import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { open, realpath, stat } from 'node:fs/promises';
import { get } from 'node:http';
import { isAbsolute } from 'node:path';
import { createInterface } from 'node:readline';
import { Duplex } from 'node:stream';

const loopback = '127.0.0.1';

async function fixture(path) {
  if (!path?.startsWith('/tmp/opencode/') || await realpath(path) !== path || !(await stat(path)).isDirectory()) {
    throw new Error('Expected a canonical fixture directory');
  }
}

export async function resolveUiPassword({ uiPassword, uiPasswordFile }) {
  if (uiPasswordFile === undefined) return uiPassword ?? '';
  const unreadable = 'OPENCHAMBER_UI_PASSWORD_FILE must name a readable password file.';
  if (!uiPasswordFile.trim()) throw new Error(unreadable);
  let value;
  try {
    const file = await open(uiPasswordFile, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      if (!(await file.stat()).isFile()) throw new Error(unreadable);
      value = (await file.readFile('utf8')).trim();
    } finally {
      await file.close();
    }
  } catch {
    throw new Error(unreadable);
  }
  if (!value) throw new Error('OPENCHAMBER_UI_PASSWORD_FILE contains a blank password.');
  return value;
}

async function environment({ directory, profile, dist, version, stateDirectory }, options) {
  await fixture(directory);
  await fixture(profile);
  const metadata = await stat(profile);
  if (!/^\/tmp\/opencode\/oc-profile-[^/]+$/.test(profile) ||
      metadata.uid !== process.geteuid() || (metadata.mode & 0o7777) !== 0o700) {
    throw new Error('Expected a private Blood profile');
  }
  const paths = [directory, profile];
  if (dist && !options.apiOnly) {
    await fixture(dist);
    paths.push(dist);
  }
  if (stateDirectory) {
    await fixture(stateDirectory);
    paths.push(stateDirectory);
  }
  if (paths.some((a, i) => paths.some((b, j) => i !== j && (a === b || a.startsWith(`${b}/`))))) {
    throw new Error('Overlapping fixture directories');
  }
  const token = options.desktopClientToken ?? randomBytes(32).toString('hex');
  const secret = await resolveUiPassword(options);
  const ui = options.apiOnly ? '' : dist ?? '';
  if (Buffer.byteLength(token) < 32 || (secret && (!ui || Buffer.byteLength(secret) < 32))) {
    throw new Error('Unsupported Blood credentials or missing UI build');
  }
  return {
    HOME: profile, TMPDIR: profile, PATH: '/usr/bin:/bin',
    ...(stateDirectory && { XDG_STATE_HOME: stateDirectory }),
    OPENCHAMBER_LOCAL_DIRECTORY: directory, OPENCHAMBER_LOCAL_PROFILE: profile,
    OPENCHAMBER_LOCAL_DIST: ui, OPENCHAMBER_VERSION: version ?? '0.0.0-dev',
    OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_UI_PASSWORD: secret,
  };
}

export function embeddedSocket(directory, env) {
  if (process.platform !== 'win32') return `${directory}/http`;
  const id = env.OPENCHAMBER_EMBEDDED_PIPE;
  if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('Missing private HTTP pipe');
  return `\\\\.\\pipe\\LOCAL\\oc-http-${id}`;
}

function probe(port, signal, socketPath, token) {
  return new Promise((resolve, reject) => {
    const headers = socketPath ? { host: `${loopback}:${port}`, authorization: `Bearer ${token}` } : {};
    get({ host: loopback, port, socketPath, headers, path: '/health', agent: false, signal }, (response) => {
      let text = '';
      response.setEncoding('utf8');
      response.on('error', reject);
      response.on('data', chunk => {
        text += chunk;
        if (text.length > 65536) response.destroy(new Error('Oversized health response'));
      });
      response.on('end', () => {
        try {
          const health = JSON.parse(text);
          if (response.statusCode !== 200 || !['desktop', 'web'].includes(health.runtime) || health.status !== 'ok') {
            throw new Error('Blood server unavailable');
          }
          resolve(health);
        } catch (error) {
          reject(error);
        }
      });
    }).on('error', reject);
  });
}

function desktopCallbacks(options, active) {
  const bind = (source, key) => {
    if (typeof source?.[key] !== 'function') return undefined;
    return (...args) => {
      if (!active()) throw new Error('Desktop host disconnected');
      return source[key](...args);
    };
  };
  return {
    onDesktopNotification: bind(options, 'onDesktopNotification'),
    getDesktopRuntimeConfig: bind(options, 'getDesktopRuntimeConfig'),
    getIsWindowFocused: bind(options, 'getIsWindowFocused'),
    desktopSshForward: bind(options, 'desktopSshForward'),
    desktopUpdater: options.desktopUpdater && {
      check: bind(options.desktopUpdater, 'check'),
      install: bind(options.desktopUpdater, 'install'),
      restart: bind(options.desktopUpdater, 'restart'),
    },
  };
}

// Answers the calls a server makes to the program that owns it. Each line is
// the call's number and its JSON, and the answer repeats the number. `installed`
// runs after an installed update and may return a ticket for the server.
export function answerHostCalls(stream, { updater, forward, runtime, restartError = () => null, installed }) {
  const answer = async (method, argument) => {
    if (method === 'forward' && forward) {
      const port = await forward(argument);
      return Number.isInteger(port) && port > 0 && port <= 65535 ? port : null;
    }
    if (method === 'runtime' && runtime) return runtime();
    if (method === 'check' && updater) {
      const failed = argument === 'status' && restartError();
      return failed ? { restartFailed: true, error: failed } : { info: await updater.check() };
    }
    if (method === 'install' && updater) {
      const info = await updater.install();
      const ticket = info?.available && info.installBlocked !== 'desktop-host' ? installed() : undefined;
      return { info, ticket };
    }
    return null;
  };
  stream.on('error', () => stream.destroy());
  const lines = createInterface({ input: stream });
  lines.on('error', () => stream.destroy());
  lines.on('line', async line => {
    const at = line.indexOf(' ');
    let response;
    try {
      response = JSON.stringify(await answer(...JSON.parse(line.slice(at + 1)))) ?? 'null';
      if (Buffer.byteLength(response) > 262144) throw new Error('The desktop app sent more than the server reads');
    } catch (error) {
      response = JSON.stringify({ error: error instanceof Error ? error.message : 'The desktop app did not answer' });
    }
    if (stream.writable) stream.write(`${line.slice(0, at)} ${response}\n`);
  });
}

function unsupported() {
  throw new Error('This operation is unavailable on the isolated Blood server');
}

async function notifyLauncher(ipc, port) {
  if (typeof ipc.send !== 'function') return;
  if (!ipc.connected) throw new Error('OpenChamber startup IPC channel disconnected before ready notification');
  await new Promise((resolve, reject) => {
    ipc.send({ type: 'openchamber:ready', port, unauthenticatedLan: false },
      error => error ? reject(error) : resolve());
  });
}

export function createNativeHost(config) {
  if (!isAbsolute(config.binary)) throw new Error('Expected an absolute native executable path');
  return { startWebUiServer: (options = {}) => launchBloodChild(config, options, environment) };
}

export async function launchBloodChild(config, options, prepareEnvironment) {
    const { port = 0, host = loopback, signal } = options;
    const lan = host === '0.0.0.0' && options.lanActive === true && Boolean(options.uiPassword?.trim());
    if ((!lan && ![loopback, 'localhost'].includes(host)) || !Number.isInteger(port) || port < 0 || port > 65535 ||
        options.attachSignals || options.exitOnShutdown || options.tryCfTunnel || options.tunnelMode) {
      throw new Error('Unsupported native launch options');
    }
    const env = await prepareEnvironment(config, options);
    if (lan !== (env.OPENCHAMBER_DESKTOP_LAN_ACCESS_ACTIVE === 'true')) {
      throw new Error('Inconsistent desktop LAN settings');
    }
    signal?.throwIfAborted();
    const args = ['--port', String(port)];
    const socketPath = config.embeddedDir && embeddedSocket(config.embeddedDir, env);
    if (socketPath) args.push('--embedded', config.embeddedDir);
    const embeddedControl = process.platform === 'win32' && socketPath && config.windowChannel;
    const child = spawn(config.binary, args, {
      cwd: config.directory, env, windowsHide: true,
      stdio: embeddedControl ? ['pipe', 'pipe', 'pipe'] :
        config.windowChannel ? ['ignore', 'ignore', 'pipe', 'pipe', ...(config.hostCalls ? ['pipe'] : [])] : ['ignore', 'ignore', 'pipe'],
    });
    const deadline = new AbortController();
    const lines = createInterface({ input: child.stderr });
    const secrets = [options.desktopClientToken, options.uiPassword, env.OPENCHAMBER_LOCAL_TOKEN].filter(Boolean);
    let said = '';
    lines.on('line', line => {
      for (const secret of secrets) line = line.replaceAll(secret, '***');
      if (!line.trim()) return;
      said = line.slice(0, 500);
      config.onLine?.(line);
    });
    let active = false;
    let stopping = false;
    let disconnect;
    let escalate;
    const terminate = () => {
      if (child.pid && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    };
    process.once('exit', terminate);
    const closed = new Promise(resolve => {
      child.once('close', (code, exitSignal) => {
        active = false;
        clearTimeout(escalate);
        process.off('exit', terminate);
        signal?.removeEventListener('abort', cancel);
        deadline.abort(new Error(`Blood exited before startup completed (${exitSignal ?? `code ${code}`})${said && `: ${said}`}`));
        const event = { pid: child.pid, code, signal: exitSignal, stopping };
        resolve(event);
      });
    }).then(async event => {
      try {
        await disconnect?.();
      } finally {
        await options.onExit?.(event);
      }
      return event;
    });
    closed.catch(() => {});
    function stop({ exitProcess = false } = {}) {
      if (exitProcess) return Promise.reject(new Error('The launcher owns process exit'));
      if (!stopping && child.pid && child.exitCode === null && child.signalCode === null) {
        active = false;
        stopping = true;
        child.kill('SIGTERM');
        escalate = setTimeout(terminate, 4000);
      }
      return closed;
    }
    function cancel() {
      deadline.abort(signal.reason);
      stop();
    }
    signal?.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(() => deadline.abort(new Error(`Blood startup timed out${said && `: ${said}`}`)), config.startTimeoutMs ?? 15000);
    const interrupted = new Promise((_, reject) => {
      deadline.signal.addEventListener('abort', () => reject(deadline.signal.reason), { once: true });
    });
    try {
      const trustDesktopClientToken = config.windowChannel?.(embeddedControl
        ? Duplex.from({ readable: child.stdout, writable: child.stdin }) : child.stdio[3]);
      if (config.hostCalls) config.hostCalls(child.stdio[4]);
      const listening = new Promise((resolve, reject) => {
        child.on('error', reject);
        lines.on('line', line => {
          if (socketPath) {
            if (line === 'Embedded HTTP ready') resolve(port);
            return;
          }
          const address = lan ? host : loopback;
          if (line === `Server I/O failed on port ${port} (Address already in use)` ||
              line === `Server I/O failed on ${address}:${port} (Address already in use)`) {
            reject(Object.assign(new Error(`listen EADDRINUSE: address already in use ${address}:${port}`),
              { code: 'EADDRINUSE', syscall: 'listen', address, port }));
          }
          const match = /^Listening on http:\/\/(127\.0\.0\.1|0\.0\.0\.0):(\d{1,5})$/.exec(line);
          if (match && match[1] === (lan ? host : loopback)) resolve(Number(match[2]));
        });
      });
      const assigned = await Promise.race([listening, interrupted]);
      if (!assigned || assigned > 65535 || (port && assigned !== port)) throw new Error('Invalid assigned port');
      const readHealth = () => probe(assigned, deadline.signal, socketPath, env.OPENCHAMBER_LOCAL_TOKEN);
      let health = await readHealth();
      if (trustDesktopClientToken) await Promise.race([trustDesktopClientToken(options.desktopClientToken, config.startTimeoutMs), interrupted]);
      deadline.signal.throwIfAborted();
      active = true;
      disconnect = config.connectDesktop?.(desktopCallbacks(options, () => active));
      deadline.signal.throwIfAborted();
      // The server takes requests before its OpenCode is up, and OpenCode can restart later.
      const follow = () => {
        setTimeout(async () => {
          if (!active) return;
          try { health = await readHealth(); } catch { /* the next look may succeed */ }
          follow();
        }, health.isOpenCodeReady ? 5000 : 250).unref();
      };
      if (socketPath) follow();
      const handle = {
        nativeVoice: config.nativeVoice === true,
        pid: child.pid, closed, stop, getPort: () => assigned,
        isReady: () => active && health.isOpenCodeReady === true,
        getOpenCodePort: () => active ? health.openCodePort : null,
        getOpenCodeProcessInfo: () => ({ managed: false, pid: null }),
        getManagedOpenCodePreflight: () => false,
        ...(socketPath && { refreshHealth: async () => { health = await readHealth(); } }),
        getTunnelUrl: () => null,
        getWorkingSessions: async () => null,
        getUpdateIdleStatus: async () => ({ state: 'unknown' }),
        getQuitRiskStatus: unsupported, mintOutsideFileGrant: unsupported,
        trustDesktopClientToken: trustDesktopClientToken ?? unsupported, restartOpenCode: unsupported,
      };
      await Promise.race([notifyLauncher(config.ipc ?? process, assigned), interrupted]);
      deadline.signal.throwIfAborted();
      await Promise.race([options.onReady?.({ pid: child.pid, port: assigned }), interrupted]);
      deadline.signal.throwIfAborted();
      return handle;
    } catch (error) {
      await stop();
      throw error;
    } finally {
      clearTimeout(timer);
    }
}
