import { createSyncChannel } from '../account-sync/channel.js';
import { nodeCompression } from '../account-sync/compression.js';
import { createCutoverBuilder } from '../account-sync/rotation.js';
import { createHttpSyncTransport } from '../account-sync/transport.js';
import type { AccountChangedEvent } from '../openchamber-account/runtime.js';
import { startServerAccountRuntime } from '../openchamber-account/server.js';
import { fetchWithOutboundProxy } from '../outbound-proxy.js';
import type { RelayKeyStore } from '../relay/key-store.js';
import type { Application } from '../shared/http-contracts.js';
import { registerAccountKeysRoutes } from './routes.js';
import { createKeyFile } from './key-file.js';
import { createAccountKeysRuntime, type AccountCredential, type AccountKeysChangedEvent, type AccountKeysRuntime } from '@openchamber/account-core';

export const CRASH_AFTER_PUBLISH_ENV = 'OPENCHAMBER_ACCOUNT_KEYS_CRASH_AFTER';

export const startServerAccountKeys = ({ dataDir, appVersion, credentials, broadcast, forgetSyncState, onUnauthorized, env = process.env }: {
  dataDir: string;
  appVersion: string;
  credentials: () => AccountCredential[];
  broadcast: (event: AccountKeysChangedEvent) => void;
  forgetSyncState: (keyspace: string) => Promise<void>;
  onUnauthorized: (accountId: string) => void;
  env?: NodeJS.ProcessEnv;
}) => {
  const crashAfter = (env[CRASH_AFTER_PUBLISH_ENV] ?? '').trim();
  const keyFile = createKeyFile(dataDir);
  const runtimeOptions: Parameters<typeof createAccountKeysRuntime>[0] = {
    storeFor: (accountId, deviceId) => keyFile.forAccount(accountId, deviceId),
    forgetAccount: async (accountId, deviceId, keyspace) => {
      await keyFile.removeAccount(accountId, deviceId);
      await forgetSyncState(keyspace);
    },
    credentials,
    buildCutovers: (credential, token) => createCutoverBuilder({
      transport: createHttpSyncTransport({ baseUrl: credential.apiUrl, token, fetchImpl: fetchWithOutboundProxy }),
      compression: nodeCompression,
    }),
    openChannel: (credential, onMessage) => {
      const channel = createSyncChannel({
        url: `${credential.apiUrl.replace(/^http/, 'ws')}/v1/account/channel`,
        token: async () => credential.token,
        onMessage,
        onOpen: () => onMessage({ t: 'open' }),
      });
      channel.start();
      return () => channel.stop();
    },
    broadcast,
    onUnauthorized,
    fetchImpl: fetchWithOutboundProxy,
    userAgent: `OpenChamber/${appVersion}`,
    timers: {
      after: (callback, ms) => {
        const handle = setTimeout(callback, ms);
        handle.unref();
        return () => clearTimeout(handle);
      },
      every: (callback, ms) => {
        const handle = setInterval(callback, ms);
        handle.unref();
        return () => clearInterval(handle);
      },
    },
  };
  if (crashAfter) {
    runtimeOptions.afterPublish = (ceremony) => {
      if (ceremony !== crashAfter) return;
      console.warn(`[account-keys] stopping after the ${ceremony} ceremony was published (${CRASH_AFTER_PUBLISH_ENV})`);
      process.exit(70);
    };
  }
  const runtime = createAccountKeysRuntime(runtimeOptions);
  runtime.start();
  return runtime;
};

export const startServerAccounts = ({ dataDir, appVersion, broadcast, forgetSyncState, crypto, relayKeyStore }: {
  dataDir: string;
  appVersion: string;
  broadcast: (event: AccountChangedEvent | AccountKeysChangedEvent) => void;
  forgetSyncState: (keyspace: string) => Promise<void>;
  crypto: typeof import('node:crypto');
  relayKeyStore: RelayKeyStore;
}) => {
  let keys: AccountKeysRuntime | null = null;
  const signedOutListeners = new Set<(accountId: string) => void>();
  const account = startServerAccountRuntime({
    dataDir,
    appVersion,
    crypto,
    relayKeyStore,
    broadcast: (event) => {
      broadcast(event);
      keys?.accountsChanged();
    },
    onSignedOut: (accountId, deviceId) => {
      for (const listener of signedOutListeners) listener(accountId);
      keys?.forget(accountId, deviceId).catch((error) => console.warn('[account-keys] could not remove the account\'s keys:', error instanceof Error ? error.message : error));
    },
  });
  const started = startServerAccountKeys({
    dataDir,
    appVersion,
    credentials: () => account.credentials(),
    broadcast,
    forgetSyncState,
    onUnauthorized: () => { void account.refresh(); },
  });
  keys = started;
  return {
    account,
    keys: started,
    onSignedOut(listener: (accountId: string) => void) {
      signedOutListeners.add(listener);
      return () => signedOutListeners.delete(listener);
    },
    registerRoutes(app: Application) {
      registerAccountKeysRoutes(app, started);
    },
    stop() {
      started.stop();
      account.stop();
    },
  };
};
