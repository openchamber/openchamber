import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { accessSync, constants, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { ensureBundledOpenCodeServer } from './bundled-opencode-server.mjs';

// The server accepts a profile and a UI build only under this directory.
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

/**
 * Runs the checkout or an unpacked package as the API of `bun run dev`. Every run gets
 * its own empty profile, home and project, which survive restarts and go away
 * on stop, so a prebuilt server never opens the developer's real settings.
 */
export function createBloodApi({ packagePath, checkout, port, nativeCli = false, env = process.env, onCrash }) {
  const refuse = (message) => { throw new Error(`OPENCHAMBER_HMR_BLOOD: ${message}`); };
  if (env.OPENCHAMBER_ELECTRON_DEV === '1') refuse('the desktop app cannot use a prebuilt Blood server; run bun run dev instead');
  if (process.platform !== 'linux') refuse('the prebuilt server runs only on Linux');
  let executable;
  let dist;
  if (!checkout) {
    if (!path.isAbsolute(packagePath)) refuse('give the absolute path of an unpacked package');
    let root;
    try {
      root = realpathSync(packagePath);
      dist = path.join(root, 'dist');
      accessSync(path.join(root, 'bin/openchamber-server'), constants.X_OK);
      accessSync(path.join(dist, 'index.html'));
    } catch {
      refuse(`no Blood package at ${packagePath}`);
    }
    if (!root.startsWith(`${TEMPORARY_ROOT}/`)) refuse(`unpack the package under ${TEMPORARY_ROOT}`);
    executable = path.join(root, nativeCli ? 'bin/openchamber-native' : 'bin/openchamber-server');
    if (nativeCli) {
      try {
        accessSync(executable, constants.X_OK);
      } catch {
        refuse(`no native Linux CLI at ${executable}`);
      }
    }
  }
  const password = env.OPENCHAMBER_LOCAL_UI_PASSWORD ?? '';
  if (Buffer.byteLength(password) < 32) refuse('set OPENCHAMBER_LOCAL_UI_PASSWORD to at least 32 characters; you sign in with it');

  const state = mkdtempSync(`${TEMPORARY_ROOT}/oc-dev-`);
  const profile = mkdtempSync(`${TEMPORARY_ROOT}/oc-profile-`);
  const home = path.join(state, 'home');
  const project = path.join(state, 'project');
  mkdirSync(home);
  mkdirSync(project);
  // Vite serves the checkout UI. Keep the server's static root private and empty.
  if (checkout) {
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
    OPENCHAMBER_RELAY_HOST: 'off',
  };

  let child = null;
  let stopping = false;

  async function healthy() {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1000) });
      const health = await response.json();
      return response.ok && health.status === 'ok' && health.runtime === 'blood';
    } catch {
      return false;
    }
  }

  async function launch() {
    if (checkout) {
      const build = spawn('bash', ['packages/server-blood/dev.sh'], {
        cwd: checkout, env, stdio: ['ignore', 'pipe', 'inherit'],
      });
      let output = '';
      build.stdout.setEncoding('utf8').on('data', chunk => { output += chunk; });
      await new Promise((resolve, reject) => {
        build.once('error', reject);
        build.once('close', code => code === 0 ? resolve() : reject(new Error('Blood build failed')));
      });
      if (stopping) return;
      executable = output.trim();
      accessSync(executable, constants.X_OK);
      childEnv.OPENCHAMBER_LOCAL_OPENCODE_BINARY = env.OPENCHAMBER_LOCAL_OPENCODE_BINARY
        || env.OPENCODE_BINARY || path.join(ensureBundledOpenCodeServer(checkout), 'serve.mjs');
    }
    // Its own session: Ctrl+C reaches only the launcher, which then stops the
    // server once and waits for it.
    const server = spawn(executable, [nativeCli ? '--dev-server' : '--port', port], {
      cwd: state, env: childEnv, stdio: ['ignore', 'inherit', 'pipe'], detached: true,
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
    // by another server that already holds the port.
    const listening = new Promise((resolve) => {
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
      server.kill('SIGTERM');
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
      for (const directory of [state, profile]) rmSync(directory, { recursive: true, force: true });
    },
  };
}
