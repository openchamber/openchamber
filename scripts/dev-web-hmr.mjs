#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, watch, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

import { resolveBunExecutable } from './lib/bun-executable.mjs';
import { canBuildServer, createBloodApi } from './lib/dev-blood.mjs';
import { useBlood } from './workspace-runtime.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');
const useDetachedChildren = process.platform === 'darwin';
const uiRoot = path.join(repoRoot, 'packages/ui');

const serverOnly = process.argv.slice(2).includes('--server-only');
const lanUi = !serverOnly && process.argv.includes('--lan-ui');
const bloodPackage = process.env.OPENCHAMBER_HMR_BLOOD;
const wantsBlood = Boolean(bloodPackage) || serverOnly || lanUi || useBlood || process.argv.includes('--blood');
const fromCheckout = wantsBlood && !bloodPackage && canBuildServer();
const bunExecutable = serverOnly ? null : resolveBunExecutable();

function run(label, command, args, env = {}, options = {}) {
  return spawn(command, args, {
    cwd: options.cwd || repoRoot,
    stdio: options.stdio || 'inherit',
    env: { ...process.env, ...env },
    detached: useDetachedChildren,
    windowsHide: true,
  }).on('error', (error) => {
    console.error(`[dev] Failed to start ${label}:`, error);
  });
}

function waitForExit(child, timeoutMs) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      resolve();
      return;
    }

    const onExit = () => {
      clearTimeout(timer);
      resolve();
    };

    const timer = setTimeout(() => {
      child.off('exit', onExit);
      resolve();
    }, timeoutMs);

    child.once('exit', onExit);
  });
}

function signalChild(child, signal) {
  if (!child || child.exitCode !== null || child.signalCode !== null) {
    return;
  }

  try {
    if (useDetachedChildren && process.platform !== 'win32') {
      process.kill(-child.pid, signal);
      return;
    }
  } catch {
  }

  try {
    child.kill(signal);
  } catch {
  }
}

async function stopChildTree(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) {
    return;
  }

  signalChild(child, 'SIGINT');
  await waitForExit(child, 2500);

  if (child.exitCode === null && child.signalCode === null) {
    signalChild(child, 'SIGTERM');
    await waitForExit(child, 2500);
  }

  if (child.exitCode === null && child.signalCode === null) {
    signalChild(child, 'SIGKILL');
    await waitForExit(child, 1000);
  }
}

const uiPort = process.env.OPENCHAMBER_HMR_UI_PORT || '5180';
const watchServer = fromCheckout && (!serverOnly || process.argv.includes('--watch-server'));
const backendPort = process.env.OPENCHAMBER_HMR_API_PORT || (serverOnly && process.argv.includes('--watch-server') ? process.env.OPENCHAMBER_PORT || '3001' : '3902');
const hmrHost = lanUi ? '0.0.0.0' : process.env.OPENCHAMBER_HMR_HOST || '127.0.0.1';
let networkBlocked;

function getLanAddresses() {
  const addresses = [];

  for (const networkAddresses of Object.values(os.networkInterfaces())) {
    for (const address of networkAddresses || []) {
      if (address.family !== 'IPv4' || address.internal) continue;
      addresses.push(address.address);
    }
  }

  return addresses;
}

// Before anything starts: without its packages Vite fails only after the server is up.
if (!serverOnly || fromCheckout) {
  const { dependencies, devDependencies } = JSON.parse(readFileSync(path.join(uiRoot, 'package.json'), 'utf8'));
  const missing = Object.keys({ ...dependencies, ...devDependencies })
    .filter((name) => ![uiRoot, repoRoot].some((root) => existsSync(path.join(root, 'node_modules', name, 'package.json'))));
  if (missing.length > 0) {
    console.error(`[dev] ${missing.length === 1 ? 'A package is' : `${missing.length} packages are`} not installed, such as ${missing[0]}. Run bun install in ${repoRoot} and try again.`);
    process.exit(1);
  }
}

// One dependency cache per UI port. Dev servers often run side by side (the
// maintainer's own, agents' isolated instances), and with one shared cache a
// newly started server re-optimizes it under the running ones: their next
// lazy chunk answers 504 "Outdated Optimize Dep" and that part of the page
// never loads.
const viteCacheDir = path.join(uiRoot, `node_modules/.vite-dev-${uiPort}`);

// Preparing the dependencies takes up to half a minute on Windows, so a start
// with the same ones keeps them. Vite itself notices another lockfile or config,
// but not our patches.
function refreshViteCache() {
  const hash = createHash('sha256').update(readFileSync(path.join(repoRoot, 'bun.lock')));
  const patches = path.join(repoRoot, 'bun-patches');
  for (const name of readdirSync(patches).sort()) hash.update(name).update(readFileSync(path.join(patches, name)));
  const stamp = path.join(viteCacheDir, 'dependencies.sha256');
  const wanted = hash.digest('hex');
  if (existsSync(stamp) && readFileSync(stamp, 'utf8') === wanted) return;
  rmSync(viteCacheDir, { recursive: true, force: true });
  mkdirSync(viteCacheDir, { recursive: true });
  writeFileSync(stamp, wanted);
}

let blood = null;
if (wantsBlood) {
  try {
    if (lanUi) {
      const { isNetworkAccessBlocked } = await import('../packages/host-shared/lib/enterprise-mode.ts');
      networkBlocked = isNetworkAccessBlocked;
      if (networkBlocked()) throw new Error('LAN access is disabled by enterprise policy.');
    } else if (!['127.0.0.1', 'localhost'].includes(hmrHost)) {
      throw new Error('The server answers only on this machine. Unset OPENCHAMBER_HMR_HOST or run bun run dev --lan-ui');
    }
    blood = createBloodApi({
      packagePath: bloodPackage,
      nativeCli: serverOnly && !fromCheckout,
      checkout: repoRoot,
      port: backendPort,
      onCrash: (code, signal) => {
        console.error(`[dev] Blood server exited (code=${code ?? 'null'} signal=${signal ?? 'none'}); type rs and press Enter to start it again`);
      },
    });
    if (lanUi && blood.needsPassword) throw new Error('Set OPENCHAMBER_UI_PASSWORD first: with --lan-ui everyone on your network can open this server.');
  } catch (error) {
    console.error(`[dev] ${error.message}`);
    process.exit(1);
  }
}

// Blood mode clears it once the API port is its own: a second launcher on the
// same ports is refused and must leave the cache of the running one alone.
if (!blood) refreshViteCache();

const api = blood ? null : run(
  'api',
  bunExecutable,
  [
    'run',
    '--cwd',
    'packages/web',
    'dev:server:watch',
  ],
  {
    OPENCHAMBER_PORT: backendPort,
    // Dev backends share the relay identity with the production instance; never
    // let them capture the machine's relay host on their own.
    OPENCHAMBER_RELAY_HOST: process.env.OPENCHAMBER_RELAY_HOST || 'off',
  },
);
let vite = null;
let shuttingDown = false;

// How long the UI waits for the API before it starts anyway.
const API_WAIT_MS = 120_000;

/**
 * The UI port opens only once the API answers. A page loaded in between (a
 * browser tab or a project action opening the address the moment the server
 * starts) got errors for every API call and stayed on an empty screen until
 * reloaded; with the port still closed, the browser keeps waiting instead.
 */
async function waitForApi() {
  const deadline = Date.now() + API_WAIT_MS;
  while (!shuttingDown && Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${backendPort}/health`, { signal: AbortSignal.timeout(1000) });
      if (response.ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (!shuttingDown) console.warn(`[dev] API did not answer within ${API_WAIT_MS / 1000}s; starting the UI anyway`);
}

function startVite() {
  if (networkBlocked?.()) throw new Error('LAN access is disabled by enterprise policy.');
  const viteEnv = {
    OPENCHAMBER_PORT: backendPort,
    OPENCHAMBER_DISABLE_PWA_DEV: '1',
    OPENCHAMBER_VITE_CACHE_DIR: viteCacheDir,
  };
  if (blood) {
    const origins = [`http://localhost:${uiPort}`, `http://127.0.0.1:${uiPort}`];
    if (lanUi) origins.push(...getLanAddresses().map(address => `http://${address}:${uiPort}`));
    viteEnv.OPENCHAMBER_DEV_PROXY_ORIGINS = origins.join(',');
  }
  vite = run(
    'vite',
    bunExecutable,
    ['x', 'vite', 'browser', '--host', hmrHost, '--port', uiPort, '--strictPort'],
    viteEnv,
    // The launcher reads `rs` from the terminal in Blood mode.
    { cwd: uiRoot, stdio: blood ? ['ignore', 'inherit', 'inherit'] : undefined },
  );
  vite.on('exit', onChildExit('vite'));
  printAddresses();
}

// `localhost`, not 127.0.0.1: the desktop app lifts Chromium's connection cap
// for 127.0.0.1 (its own server, packages/electron/entry.mjs), and its browser
// panel then fetched the whole module graph at once and Vite reset
// connections. Under `localhost` the panel keeps the cap, as any browser does.
function printAddresses() {
  console.log(`[dev] UI with HMR: http://localhost:${uiPort}`);
  console.log(`[dev] Mobile UI with HMR: http://localhost:${uiPort}/mobile.html`);
  if (hmrHost === '0.0.0.0' || hmrHost === '::') {
    const lanAddresses = getLanAddresses();
    if (lanAddresses.length > 0) {
      for (const address of lanAddresses) {
        console.log(`[dev] LAN/mobile UI: http://${address}:${uiPort}`);
      }
    } else {
      console.log('[dev] LAN/mobile UI: no LAN IPv4 address found');
    }
  }
  console.log(`[dev] API: http://127.0.0.1:${backendPort}`);
  console.log('[dev] IMPORTANT: open UI URL above for HMR; backend URL has no HMR');
}

async function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  await Promise.all([blood ? blood.stop() : stopChildTree(api), stopChildTree(vite)]);
  process.exit(exitCode);
}

function onChildExit(label) {
  return (code, signal) => {
    if (shuttingDown) return;

    if (code !== 0 || signal) {
      console.error(`[dev] ${label} exited unexpectedly (code=${code ?? 'null'} signal=${signal ?? 'none'})`);
      shutdown(typeof code === 'number' ? code : 1).catch(() => process.exit(1));
      return;
    }

    shutdown(0).catch(() => process.exit(1));
  };
}

if (blood) {
  const failed = (error) => {
    if (shuttingDown) return;
    console.error(`[dev] ${error.message}`);
    shutdown(1).catch(() => process.exit(1));
  };
  blood.start().then(() => {
    if (shuttingDown) return;
    if (serverOnly) {
      console.log(`[dev] API: http://127.0.0.1:${backendPort}`);
    } else {
      refreshViteCache();
      startVite();
    }
    console.log(fromCheckout
      ? `[dev] Blood from checkout.${watchServer ? ' Watching server sources.' : ''} Type rs and press Enter to rebuild and restart.`
      : '[dev] API server: prebuilt Blood; type rs and press Enter to restart it');
    if (blood.note) console.log(`[dev] ${blood.note}`);
    let restarting = false;
    let pending = false;
    const restart = () => {
      if (shuttingDown) return;
      if (restarting) {
        pending = true;
        return;
      }
      restarting = true;
      console.log('[dev] Restarting the Blood server');
      blood.restart().then(() => {
        restarting = false;
        if (pending) {
          pending = false;
          restart();
          return;
        }
        if (!shuttingDown) console.log('[dev] Blood server is ready');
      }, (error) => {
        if (!watchServer) return failed(error);
        restarting = false;
        console.error(`[dev] ${error.message}. Edit the server sources or type rs to retry.`);
        if (pending) {
          pending = false;
          restart();
        }
      });
    };
    createInterface({ input: process.stdin }).on('line', (line) => {
      if (line.trim() === 'rs' && !restarting) restart();
    });
    if (watchServer) {
      let timer;
      watch(path.join(repoRoot, 'packages/server-blood'), { recursive: true }, (_, file) => {
        if (!file || !/\.(blood|c|h|go)$/.test(file)) return;
        clearTimeout(timer);
        timer = setTimeout(restart, 300);
      });
    }
  }).catch(failed);
} else {
  api.on('exit', onChildExit('api'));
  void waitForApi().then(() => {
    if (!shuttingDown) startVite();
  });
}

process.on('SIGINT', () => {
  shutdown(130).catch(() => process.exit(130));
});
process.on('SIGTERM', () => {
  shutdown(143).catch(() => process.exit(143));
});
process.on('SIGHUP', () => {
  shutdown(129).catch(() => process.exit(129));
});
