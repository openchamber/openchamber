import type { Application } from '../shared/http-contracts.js';
import type { HarnessSettingsSource } from './contracts.js';
import { createHarnessRegistry, type HarnessRegistry, type HarnessRegistryOptions } from './registry.js';
import { createHarnessSessionManager, type HarnessSessionManager, type HarnessPublishEvent } from './session-manager.js';
import { createHarnessStore, type HarnessStore } from './store.js';
import { registerHarnessRoutes } from './routes.js';

export interface HarnessServiceOptions {
  dataDir: string;
  readSettings?: () => Promise<HarnessSettingsSource> | HarnessSettingsSource;
  publish?: (event: HarnessPublishEvent) => void;
  now?: () => number;
  defaultPermissionMode?: string;
  adapterFactory?: HarnessRegistryOptions['adapterFactory'];
  cacheTtlMs?: number;
}

export function createHarnessService(options: HarnessServiceOptions) {
  const storeOptions: Parameters<typeof createHarnessStore>[0] = { dataDir: options.dataDir };
  if (options.now) storeOptions.now = options.now;
  const store = createHarnessStore(storeOptions);
  const registryOptions: HarnessRegistryOptions = {};
  if (options.readSettings) registryOptions.readSettings = options.readSettings;
  if (options.now) registryOptions.now = options.now;
  if (options.adapterFactory) registryOptions.adapterFactory = options.adapterFactory;
  if (options.cacheTtlMs !== undefined) registryOptions.cacheTtlMs = options.cacheTtlMs;
  const registry = createHarnessRegistry(registryOptions);
  const sessionOptions: Parameters<typeof createHarnessSessionManager>[0] = { registry, store };
  if (options.publish) sessionOptions.publish = options.publish;
  if (options.now) sessionOptions.now = options.now;
  if (options.defaultPermissionMode) sessionOptions.defaultPermissionMode = options.defaultPermissionMode;
  const sessions = createHarnessSessionManager(sessionOptions);
  return {
    store,
    registry,
    sessions,
    registerRoutes(app: Application): void {
      registerHarnessRoutes(app, { registry, sessions });
    },
    close: () => sessions.close(),
  };
}

export type HarnessService = ReturnType<typeof createHarnessService>;
export type { HarnessRegistry, HarnessSessionManager, HarnessStore };
export * from './contracts.js';
