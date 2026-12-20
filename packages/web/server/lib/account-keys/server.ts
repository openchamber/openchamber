import { accountsEnabled } from '../openchamber-account/endpoint.js';
import { nodeCompression } from '../account-sync/compression.js';
import { createCutoverBuilder } from '../account-sync/rotation.js';
import { createHttpSyncTransport } from '../account-sync/transport.js';
import type { AccountChangedEvent } from '../openchamber-account/runtime.js';
import { startServerAccountRuntime } from '../openchamber-account/server.js';
import { createAccountChannels, type AccountChannels } from '../openchamber-account/channel.js';
import { openOutboundWebSocket } from '../relay/host-client.js';
import { fetchWithOutboundProxy } from '../outbound-proxy.js';
import type { RelayKeyStore } from '../relay/key-store.js';
import type { Application } from '../shared/http-contracts.js';
import { registerAccountKeysRoutes } from './routes.js';
import { createKeyFile } from './key-file.js';
import { createBrowserDevices, type BrowserDevices } from '../openchamber-account/browser-devices.js';
import { createLiveMembers } from '../openchamber-account/live-members.js';
import { channelMessageSchema, createAccountKeysRuntime, type AccountCredential, type AccountKeysChangedEvent, type AccountKeysRuntime } from '@openchamber/account-core';

type AccountKeysRuntimeOptions = Parameters<typeof createAccountKeysRuntime>[0];

export const CRASH_AFTER_PUBLISH_ENV = 'OPENCHAMBER_ACCOUNT_KEYS_CRASH_AFTER';

export const accountKeysChannel = (channels: Pick<AccountChannels, 'subscribe'>): AccountKeysRuntimeOptions['openChannel'] => (credential, onMessage) =>
  channels.subscribe({ apiUrl: credential.apiUrl, token: credential.token }, {
    onMessage: (message) => {
      const parsed = channelMessageSchema.safeParse(message);
      if (parsed.success) onMessage(parsed.data);
    },
    onOpen: () => onMessage({ t: 'open' }),
  });

export const startServerAccountKeys = ({ dataDir, appVersion, credentials, channels, broadcast, forgetSyncState, onUnauthorized, env = process.env }: {
  dataDir: string;
  channels: Pick<AccountChannels, 'subscribe'>;
  appVersion: string;
  credentials: () => AccountCredential[];
  broadcast: (event: AccountKeysChangedEvent) => void;
  forgetSyncState: (keyspace: string) => Promise<void>;
  onUnauthorized: (accountId: string) => void;
  env?: NodeJS.ProcessEnv;
}): AccountKeysRuntime => {
  const crashAfter = (env[CRASH_AFTER_PUBLISH_ENV] ?? '').trim();
  const keyFile = createKeyFile(dataDir);
  const runtimeOptions: AccountKeysRuntimeOptions = {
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
    openChannel: accountKeysChannel(channels),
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
  if (accountsEnabled()) runtime.start();
  return runtime;
};

type ServerAccounts = {
  account: ReturnType<typeof startServerAccountRuntime>;
  keys: AccountKeysRuntime;
  browsers: BrowserDevices;
  members: ReturnType<typeof createLiveMembers>;
  channels: AccountChannels;
  onSignedOut: (listener: (accountId: string) => void) => () => boolean;
  registerRoutes: (app: Application) => void;
  stop: () => void;
};

export const startServerAccounts = ({ dataDir, appVersion, broadcast, forgetSyncState, crypto, relayKeyStore }: {
  dataDir: string;
  appVersion: string;
  broadcast: (event: AccountChangedEvent | AccountKeysChangedEvent) => void;
  forgetSyncState: (keyspace: string) => Promise<void>;
  crypto: typeof import('node:crypto');
  relayKeyStore: RelayKeyStore;
}): ServerAccounts => {
  let keys: AccountKeysRuntime | null = null;
  let browsers: BrowserDevices | null = null;
  const members = createLiveMembers();
  const channels = createAccountChannels({ openSocket: openOutboundWebSocket });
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
      browsers?.forget(accountId);
      for (const listener of signedOutListeners) listener(accountId);
      keys?.forget(accountId, deviceId).catch((error) => console.warn('[account-keys] could not remove the account\'s keys:', error instanceof Error ? error.message : error));
    },
  });
  const started = startServerAccountKeys({
    dataDir,
    appVersion,
    credentials: () => account.credentials(),
    channels,
    broadcast: (event) => {
      broadcast(event);
      members.noteStates(event.properties.accounts);
      if (keys) void members.observe(keys, event.properties.accounts.map((entry) => entry.accountId));
    },
    forgetSyncState,
    onUnauthorized: () => { void account.refresh(); },
  });
  keys = started;
  browsers = createBrowserDevices({ dataDir, keys: started });
  members.onChange((accountId, liveDeviceIds) => browsers?.settle(accountId, liveDeviceIds));
  return {
    account,
    keys: started,
    browsers,
    members,
    channels,
    onSignedOut(listener: (accountId: string) => void) {
      signedOutListeners.add(listener);
      return () => signedOutListeners.delete(listener);
    },
    registerRoutes(app: Application) {
      if (accountsEnabled()) registerAccountKeysRoutes(app, started);
    },
    stop() {
      started.stop();
      account.stop();
      channels.stop();
    },
  };
};
