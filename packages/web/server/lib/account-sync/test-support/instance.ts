import fs from 'node:fs/promises';
import path from 'node:path';

import type { SyncAdapter } from '../contracts.js';
import { createSyncEngine, type Checkpoint, type SyncEngine } from '../engine.js';
import { nodeCompression } from '../compression.js';
import { createHttpSyncTransport } from '../transport.js';
import { createFolderAdapter, type FolderAdapterHooks } from './folder-adapter.js';
import { createTestKeys, type SharedKeyring } from './test-keys.js';

export type InstanceConfig = {
  url: string;
  token: string;
  deviceId: string;
  shared: SharedKeyring;
  dataDir: string;
  folder: string;
  hooks?: FolderAdapterHooks;
  checkpoint?: ((point: Checkpoint, namespace: string) => Promise<void> | void) | undefined;
};

export type SyncInstance = {
  config: InstanceConfig;
  engine: SyncEngine;
  adapter: SyncAdapter & { hooks: FolderAdapterHooks };
  write(file: string, text: string): Promise<void>;
  read(file: string): Promise<string | null>;
  remove(file: string): Promise<void>;
  files(): Promise<Record<string, string>>;
  sync(): Promise<void>;
};

export const createInstance = (config: InstanceConfig): SyncInstance => {
  const hooks = config.hooks ?? {};
  const adapter = createFolderAdapter(config.folder, hooks);
  const engine = createSyncEngine({
    dataDir: config.dataDir,
    keys: createTestKeys(config.deviceId, config.shared),
    transport: createHttpSyncTransport({ baseUrl: config.url, token: async () => config.token }),
    compression: nodeCompression,
    adapters: [adapter],
    policy: () => ({ accountSync: true, accountSyncSecrets: true }),
    kindEnabled: () => true,
    sleep: async () => undefined,
    checkpoint: config.checkpoint,
  });
  const list = async (relative = ''): Promise<string[]> => {
    const entries = await fs.readdir(path.join(config.folder, relative), { withFileTypes: true });
    const out: string[] = [];
    for (const entry of entries) {
      const child = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) out.push(...await list(child));
      else out.push(child);
    }
    return out;
  };
  return {
    config,
    engine,
    adapter,
    async write(file, text) {
      await fs.mkdir(path.dirname(path.join(config.folder, file)), { recursive: true });
      await fs.writeFile(path.join(config.folder, file), text);
    },
    async read(file) {
      try {
        return await fs.readFile(path.join(config.folder, file), 'utf8');
      } catch {
        return null;
      }
    },
    remove: (file) => fs.rm(path.join(config.folder, file), { force: true }),
    async files() {
      const out: Record<string, string> = {};
      for (const file of (await list()).sort()) out[file] = await fs.readFile(path.join(config.folder, file), 'utf8');
      return out;
    },
    sync: () => engine.syncNamespace(adapter.namespace),
  };
};
