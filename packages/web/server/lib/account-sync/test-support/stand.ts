import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { JsonObject } from '@openchamber/account-core';
import { z } from 'zod';

import type { JsonObject } from '@openchamber/account-core';
import { z } from 'zod';

import type { SyncPolicy } from '../contracts.js';
import type { SyncStatusSnapshot } from '../status.js';
import { startFakeSyncServer, type FakeSyncServer } from './fake-sync-server.js';
import { newSharedKeyring } from './test-keys.js';

const serverEntry = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../index.js');
const bundledOpenCode = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../../electron/resources/opencode-server');

export type StandInstance = {
  name: string;
  deviceId: string;
  url: string;
  home: string;
  dataDir: string;
  openCodeConfigDir: string;
  api<Result = JsonObject>(route: string, init?: { method?: string; body?: unknown; query?: Record<string, string> }): Promise<Result>;
  syncNow(namespace?: string): Promise<void>;
  syncStatus(): Promise<{ configured: boolean; policy: SyncPolicy; status: SyncStatusSnapshot | null }>;
  restart(): Promise<void>;
  log(): string;
};

export type Stand = { server: FakeSyncServer; instances: StandInstance[]; stop(): Promise<void> };

const addressSchema = z.object({ port: z.number() });
const freePort = () => new Promise<number>((resolve, reject) => {
  const probe = createServer();
  probe.listen(0, '127.0.0.1', () => {
    const address = addressSchema.safeParse(probe.address());
    probe.close(() => {
      if (address.success) resolve(address.data.port);
      else reject(address.error);
    });
  });
  probe.on('error', reject);
});

const cleanEnv = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env)
  .filter(([key]) => !/^(OPENCODE_|OPENCHAMBER_|GIT_|XDG_)/.test(key)));

const settle = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

export const startStand = async ({ instances = 2, extraEnv = {}, deviceEnv = {}, startOpenCode = false }: {
  instances?: number;
  extraEnv?: Record<string, string>;
  deviceEnv?: Record<string, Record<string, string>>;
  startOpenCode?: boolean;
} = {}): Promise<Stand> => {
  const server = await startFakeSyncServer();
  const keyring = newSharedKeyring();
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-sync-stand-')));
  const children: ChildProcess[] = [];

  const launch = async (index: number): Promise<StandInstance> => {
    const name = String.fromCharCode(97 + index);
    const base = path.join(root, name);
    const home = path.join(base, 'home');
    const dataDir = path.join(base, 'openchamber');
    const xdgConfig = path.join(base, 'xdg-config');
    const openCodeConfigDir = path.join(xdgConfig, 'opencode');
    await Promise.all([home, dataDir, openCodeConfigDir, path.join(base, 'xdg-data')].map((dir) => fs.mkdir(dir, { recursive: true })));
    const deviceId = `device_stand_${name}_000000000`;
    const configFile = path.join(base, 'sync-config.json');
    await fs.writeFile(configFile, JSON.stringify({ url: server.url, token: server.addDevice(deviceId), deviceId, keyring }));
    let child: ChildProcess | null = null;
    let output = '';
    let port = 0;
    const start = async () => {
      port = await freePort();
      const launchEnv = cleanEnv();
      if (!startOpenCode) launchEnv.OPENCHAMBER_SKIP_OPENCODE_START = 'true';
      child = spawn(process.execPath, [serverEntry, '--port', String(port)], {
        env: {
          ...launchEnv, HOME: home, XDG_CONFIG_HOME: xdgConfig, XDG_DATA_HOME: path.join(base, 'xdg-data'),
          XDG_CACHE_HOME: path.join(base, 'xdg-cache'), XDG_STATE_HOME: path.join(base, 'xdg-state'),
          OPENCHAMBER_DATA_DIR: dataDir, OPENCHAMBER_RELAY_HOST: 'off', OPENCHAMBER_ACCOUNT_SYNC_DEV_CONFIG: configFile,
          OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR: bundledOpenCode, ...extraEnv, ...deviceEnv[name],
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true,
      });
      children.push(child);
      child.stdout?.on('data', (chunk: Buffer) => { output += chunk.toString(); });
      child.stderr?.on('data', (chunk: Buffer) => { output += chunk.toString(); });
      for (let attempt = 0; attempt < 240; attempt++) {
        const ready = await fetch(`http://localhost:${port}/api/openchamber-account/sync/status`).then((response) => response.ok ? response.json() : null).catch(() => null);
        if (ready && ready.configured) return;
        if (child.exitCode !== null) break;
        await settle(250);
      }
      throw new Error(`Instance ${name} did not start:\n${output.slice(-4000)}`);
    };
    await start();
    const instance: StandInstance = {
      name, deviceId, home, dataDir, openCodeConfigDir,
      get url() { return `http://localhost:${port}`; },
      async api(route, init = {}) {
        const target = new URL(route, `http://localhost:${port}`);
        for (const [key, value] of Object.entries(init.query ?? {})) target.searchParams.set(key, value);
        const response = await fetch(target, {
          method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
          headers: init.body === undefined ? {} : { 'content-type': 'application/json' },
          body: init.body === undefined ? undefined : JSON.stringify(init.body),
        });
        const text = await response.text();
        if (!response.ok) throw new Error(`${init.method ?? (init.body === undefined ? 'GET' : 'POST')} ${route} answered ${response.status}: ${text.slice(0, 500)}`);
        return text ? JSON.parse(text) : {};
      },
      async syncNow(namespace) {
        await instance.api('/api/openchamber-account/sync/now', { body: namespace ? { namespace } : {} });
      },
      syncStatus: () => instance.api<{ configured: boolean; policy: SyncPolicy; status: SyncStatusSnapshot | null }>('/api/openchamber-account/sync/status'),
      async restart() {
        const current = child;
        if (current?.pid) process.kill(-current.pid, 'SIGTERM');
        await new Promise<void>((resolve) => { if (!current || current.exitCode !== null) resolve(); else current.once('exit', () => resolve()); });
        await start();
      },
      log: () => output,
    };
    return instance;
  };

  const started: StandInstance[] = [];
  const stop = async () => {
    for (const child of children) {
      if (child.pid && child.exitCode === null) {
        try {
          process.kill(-child.pid, 'SIGTERM');
        } catch {
          continue;
        }
      }
    }
    await settle(500);
    await server.close();
    await fs.rm(root, { recursive: true, force: true });
  };
  try {
    for (let index = 0; index < instances; index++) started.push(await launch(index));
    return { server, instances: started, stop };
  } catch (error) {
    await stop();
    throw error;
  }
};

export const check = (condition: boolean, message: string): void => {
  if (!condition) throw new Error(`Stand check failed: ${message}`);
  console.log(`ok - ${message}`);
};

export const eventually = async (probe: () => Promise<boolean>, message: string, timeoutMs = 15_000): Promise<void> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await probe().catch(() => false)) {
      console.log(`ok - ${message}`);
      return;
    }
    await settle(250);
  }
  throw new Error(`Stand check timed out: ${message}`);
};
