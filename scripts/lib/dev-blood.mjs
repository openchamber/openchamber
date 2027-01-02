import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { accessSync, constants, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { ensureBundledOpenCodeServer } from './bundled-opencode-server.mjs';
import { findServerPackage, serverCommand } from './dev-server-package.mjs';

// The Linux server accepts a local profile and a UI build only under this directory.
const TEMPORARY_ROOT = '/tmp/opencode';
const READY_MS = 60_000;
// Blood drains requests for 2 seconds, then stops OpenCode and its terminals.
// Killing it earlier could leave those children running.
const STOP_MS = 20_000;
const INHERITED = ['PATH', 'LANG', 'LC_ALL', 'TERM', 'TZ', 'SHELL', 'USER', 'LOGNAME', 'OPENCODE_BINARY', 'OPENCHAMBER_LOCAL_OPENCODE_BINARY'];

const hasExited = (child) => child.exitCode !== null || child.signalCode !== null;

function exitOf(child) {
  if (hasExited(child)) return Promise.resolve();
  return new Promise((resolve) => child.once('exit', resolve));
}

function within(promise, timeoutMs) {
  let timer;
  const expired = new Promise((resolve) => { timer = setTimeout(resolve, timeoutMs, false); });
  return Promise.race([promise.then(() => true), expired]).finally(() => clearTimeout(timer));
}

function sessionMembers(leader) {
  if (process.platform !== 'linux') return [];
  return readdirSync('/proc').filter((name) => /^\d+$/.test(name)).map(Number).filter((pid) => {
    try {
      const [state, , , session] = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ').at(-1).split(' ');
      return state !== 'Z' && Number(session) === leader;
    } catch {
      return false;
    }
  });
}

// Blood stops its OpenCode on an ordinary exit only. After a crash the old one
// would keep writing to the profile next to the one a restart brings.
async function endSession(leader) {
  for (const signal of ['SIGTERM', 'SIGKILL']) {
    for (const pid of sessionMembers(leader)) {
      try {
        process.kill(pid, signal);
      } catch {
        // Gone since it was listed.
      }
    }
    const deadline = Date.now() + 2000;
    while (sessionMembers(leader).length > 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
}

/** Blood compiles only on Linux, where its prepared native libraries are. */
export function canBuildServer(env = process.env) {
  if (process.platform !== 'linux') return false;
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  return existsSync(env.OC_BLOOD_KIT || path.join(os.homedir(), `.local/share/openchamber-build/linux-${arch}-${arch === 'arm64' ? 'v5' : 'v4'}`));
}

/**
 * The checkout build or an unpacked package on Linux. Every run gets its own
 * empty profile, home and project, which survive restarts and go away on stop.
 */
function localServer({ packagePath, checkout, port, nativeCli, env }) {
  const refuse = (message) => { throw new Error(`OPENCHAMBER_HMR_BLOOD: ${message}`); };
  let executable;
  let dist;
  if (packagePath) {
    if (!path.isAbsolute(packagePath)) refuse('give the absolute path of an unpacked package');
    let root;
    try {
      root = realpathSync(packagePath);
      dist = path.join(root, 'dist');
      executable = path.join(root, nativeCli ? 'bin/openchamber-native' : 'bin/openchamber-server');
      accessSync(executable, constants.X_OK);
      accessSync(path.join(dist, 'index.html'));
    } catch {
      refuse(`no Blood package at ${packagePath}`);
    }
    if (!root.startsWith(`${TEMPORARY_ROOT}/`)) refuse(`unpack the package under ${TEMPORARY_ROOT}`);
  }
  const given = env.OPENCHAMBER_LOCAL_UI_PASSWORD;
  if (given && Buffer.byteLength(given) < 32) throw new Error('OPENCHAMBER_LOCAL_UI_PASSWORD must have at least 32 characters');
  const password = given || randomBytes(24).toString('base64url');

  mkdirSync(TEMPORARY_ROOT, { recursive: true });
  const state = mkdtempSync(`${TEMPORARY_ROOT}/oc-dev-`);
  const profile = mkdtempSync(`${TEMPORARY_ROOT}/oc-profile-`);
  const home = path.join(state, 'home');
  const project = path.join(state, 'project');
  mkdirSync(home);
  mkdirSync(project);
  // Vite serves the checkout UI. Keep the server's static root private and empty.
  if (!packagePath) {
    dist = path.join(state, 'dist');
    mkdirSync(dist);
  }
  const childEnv = {
    ...Object.fromEntries(INHERITED.filter((key) => env[key]).map((key) => [key, env[key]])),
    HOME: home,
    OPENCHAMBER_LOCAL_DIRECTORY: env.OPENCHAMBER_LOCAL_DIRECTORY || project,
    OPENCHAMBER_LOCAL_PROFILE: profile,
    OPENCHAMBER_LOCAL_DIST: dist,
    // One token for the whole run. Nobody else needs it, so it is never printed.
    OPENCHAMBER_LOCAL_TOKEN: randomBytes(32).toString('hex'),
    OPENCHAMBER_LOCAL_UI_PASSWORD: password,
    // Other computers know this server by it.
    OPENCHAMBER_LOCAL_SERVER_ID: randomUUID(),
    OPENCHAMBER_RELAY_HOST: 'off',
  };
  return {
    note: given ? null : `Sign in with this password, new on every run: ${password}`,
    async prepare(stopped) {
      if (!packagePath) {
        const build = spawn('bash', ['packages/server-blood/dev.sh'], {
          cwd: checkout, env, stdio: ['ignore', 'pipe', 'inherit'],
        });
        let output = '';
        build.stdout.setEncoding('utf8').on('data', chunk => { output += chunk; });
        await new Promise((resolve, reject) => {
          build.once('error', reject);
          build.once('close', code => code === 0 ? resolve() : reject(new Error('Blood build failed')));
        });
        if (stopped()) return null;
        executable = output.trim();
        accessSync(executable, constants.X_OK);
        childEnv.OPENCHAMBER_LOCAL_OPENCODE_BINARY = env.OPENCHAMBER_LOCAL_OPENCODE_BINARY
          || env.OPENCODE_BINARY || path.join(ensureBundledOpenCodeServer(checkout), 'serve.mjs');
      }
      return { command: executable, args: [nativeCli ? '--dev-server' : '--port', port], cwd: state, env: childEnv };
    },
    remove() {
      for (const directory of [state, profile]) rmSync(directory, { recursive: true, force: true });
    },
  };
}

/**
 * A prebuilt server where Blood cannot be compiled: macOS, Windows, and Linux
 * without the build libraries. It starts with the command people use and
 * keeps a profile of its own, because a profile belongs to one running server
 * and the installed app usually holds the real one.
 */
function installedServer({ checkout, port, env }) {
  const profile = env.OPENCHAMBER_DATA_DIR || path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'openchamber-dev');
  const childEnv = {
    ...env,
    OPENCHAMBER_DATA_DIR: profile,
    OPENCHAMBER_ALLOW_DEV_ORIGINS: '1',
    // Never take the relay from the app that runs on this computer.
    OPENCHAMBER_RELAY_HOST: env.OPENCHAMBER_RELAY_HOST || 'off',
  };
  delete childEnv.OPENCHAMBER_RUNTIME;
  let root;
  return {
    note: `Settings and chats of this server: ${profile}`,
    announces: false,
    needsPassword: !env.OPENCHAMBER_UI_PASSWORD,
    async prepare() {
      root ??= await findServerPackage({ checkout, env });
      mkdirSync(profile, { recursive: true, mode: 0o700 });
      return {
        command: serverCommand(root), cwd: checkout, env: childEnv,
        args: ['serve', '--foreground', '--host', '127.0.0.1', '--port', port],
        // A signal ends a Windows process at once, without its OpenCode.
        ...(process.platform === 'win32' && { stopArgs: ['stop', '--port', port] }),
      };
    },
    remove() {},
  };
}

/** The API of `bun run dev`. */
export function createBloodApi({ packagePath, checkout, port, nativeCli = false, env = process.env, onCrash }) {
  const local = process.platform === 'linux' && (packagePath || canBuildServer(env));
  const source = local ? localServer({ packagePath, checkout, port, nativeCli, env }) : installedServer({ checkout, port, env });
  const announces = source.announces !== false;
  let launched = null;
  let child = null;
  let stopping = false;

  async function healthy() {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1000) });
      const health = await response.json();
      return response.ok && health.status === 'ok';
    } catch {
      return false;
    }
  }

  async function launch() {
    launched = await source.prepare(() => stopping);
    if (stopping || !launched) return;
    // Its own session: Ctrl+C reaches only the launcher, which then stops the
    // server once and waits for it.
    const server = spawn(launched.command, launched.args, {
      cwd: launched.cwd, env: launched.env, stdio: ['ignore', 'inherit', 'pipe'],
      detached: process.platform !== 'win32', windowsHide: true,
    });
    child = server;
    let ready = false;
    const failed = new Promise((_, reject) => {
      server.once('error', reject);
      server.once('exit', (code, signal) => {
        if (server === child && ready) {
          onCrash(code, signal);
          void endSession(server.pid);
        }
        reject(new Error(`Blood server exited (code=${code ?? 'null'} signal=${signal ?? 'none'})`));
      });
    });
    failed.catch(() => {});
    // The line comes from this very process. Health alone could be answered
    // by another server that already holds the port. The command of an installed
    // server prints no such line and exits by itself when the port is taken.
    const listening = new Promise((resolve) => {
      if (!announces) resolve();
      createInterface({ input: server.stderr }).on('line', (line) => {
        console.error(`[blood] ${line}`);
        if (line === `Listening on http://127.0.0.1:${port}`) resolve();
      });
    });
    const deadline = Date.now() + READY_MS;
    const expired = () => new Error(`Blood server did not become healthy within ${READY_MS / 1000}s`);
    if (!await within(Promise.race([listening, failed]), READY_MS)) throw expired();
    while (!await Promise.race([healthy(), failed])) {
      if (Date.now() >= deadline) throw expired();
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (hasExited(server)) await failed;
    ready = true;
  }

  async function halt() {
    const server = child;
    child = null;
    if (!server?.pid) return;
    if (!hasExited(server)) {
      if (launched.stopArgs) {
        spawn(launched.command, launched.stopArgs, { env: launched.env, stdio: 'ignore', windowsHide: true })
          .on('error', () => server.kill());
      } else server.kill('SIGTERM');
      if (!await within(exitOf(server), STOP_MS)) {
        console.error(`[dev] Blood server did not stop within ${STOP_MS / 1000}s; killing it`);
        server.kill('SIGKILL');
        await exitOf(server);
      }
    }
    await endSession(server.pid);
  }

  // One start or restart at a time. Stop waits for it, so nothing starts or
  // keeps running after the launcher has gone.
  let operation = null;
  function run(step) {
    operation = step().finally(() => { operation = null; });
    return operation;
  }

  return {
    note: source.note,
    /** Whoever reaches this server is let in without signing in. */
    needsPassword: source.needsPassword ?? false,
    start: () => run(launch),
    /** Same port, profile and token, so an open page stays signed in. */
    async restart() {
      if (operation || stopping) return;
      await run(async () => {
        await halt();
        if (stopping) return;
        try {
          await launch();
        } catch (error) {
          await halt();
          if (!stopping) throw error;
        }
      });
    },
    async stop() {
      stopping = true;
      await halt();
      await operation?.catch(() => {});
      source.remove();
    },
  };
}
