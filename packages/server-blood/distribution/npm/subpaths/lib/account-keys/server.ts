import { channelMessageSchema, createAccountKeysRuntime, type AccountKeysChangedEvent } from '@openchamber/account-core';
import { nodeCompression } from '../account-sync/compression.js';
import { createCutoverBuilder } from '../account-sync/rotation.js';
import { createHttpSyncTransport } from '../account-sync/transport.js';
import { accountsEnabled } from '../openchamber-account/endpoint.js';
import { createAccountChannels } from '../openchamber-account/channel.js';
import { startServerAccountRuntime } from '../openchamber-account/server.js';
import { createBrowserDevices } from '../openchamber-account/browser-devices.js';
import { openOutboundWebSocket } from '../relay/relay-socket.js';
import { createLiveMembers } from '../openchamber-account/live-members.js';
import { fetchWithOutboundProxy } from '../outbound-proxy.js';
import { createKeyFile } from './key-file.js';
import { registerAccountKeysRoutes } from './routes.js';
import type { Application } from '../shared/http-contracts.js';
import type { AccountChangedEvent } from '../../../contracts/lib/openchamber-account/runtime.js';
import type { AccountChannels } from '../../../contracts/lib/openchamber-account/channel.js';
import type { RelayKeyStore } from '../../../contracts/lib/relay/key-store.js';

type KeyOptions = Parameters<typeof createAccountKeysRuntime>[0];
type Channels = Pick<AccountChannels, 'subscribe'>;
type Common = { dataDir: string; appVersion: string; forgetSyncState: (space: string) => Promise<void> };
export const CRASH_AFTER_PUBLISH_ENV = 'OPENCHAMBER_ACCOUNT_KEYS_CRASH_AFTER';

export function accountKeysChannel(channels: Channels): KeyOptions['openChannel'] {
  return ({ apiUrl, token }, notify) => channels.subscribe({ apiUrl, token }, {
    onOpen: () => notify({ t: 'open' }),
    onMessage(value) {
      const message = channelMessageSchema.safeParse(value);
      if (message.success) notify(message.data);
    },
  });
}

export function startServerAccountKeys(options: Common & Pick<KeyOptions, 'credentials' | 'broadcast' | 'onUnauthorized'> & {
  env?: NodeJS.ProcessEnv; channels: Channels;
}) {
  const file = createKeyFile(options.dataDir);
  const crash = (options.env ?? process.env)[CRASH_AFTER_PUBLISH_ENV]?.trim();
  const runtime = createAccountKeysRuntime({
    credentials: options.credentials,
    broadcast: options.broadcast,
    onUnauthorized: options.onUnauthorized,
    userAgent: `OpenChamber/${options.appVersion}`,
    fetchImpl: fetchWithOutboundProxy,
    openChannel: accountKeysChannel(options.channels),
    storeFor: (account, device) => file.forAccount(account, device),
    async forgetAccount(account, device, space) {
      await file.removeAccount(account, device);
      await options.forgetSyncState(space);
    },
    buildCutovers: ({ apiUrl }, token) => createCutoverBuilder({
      compression: nodeCompression,
      transport: createHttpSyncTransport({ baseUrl: apiUrl, token, fetchImpl: fetchWithOutboundProxy }),
    }),
    timers: {
      after(fn, ms) {
        const timer = setTimeout(fn, ms).unref();
        return () => clearTimeout(timer);
      },
      every(fn, ms) {
        const timer = setInterval(fn, ms).unref();
        return () => clearInterval(timer);
      },
    },
    afterPublish(ceremony) {
      if (!crash || crash !== ceremony) return;
      console.warn(`[account-keys] stopping after the ${ceremony} ceremony was published (${CRASH_AFTER_PUBLISH_ENV})`);
      process.exit(70);
    },
  });
  if (accountsEnabled()) runtime.start();
  return runtime;
}

export function startServerAccounts(options: Common & {
  crypto: typeof import('node:crypto'); relayKeyStore: RelayKeyStore;
  broadcast: (event: AccountChangedEvent | AccountKeysChangedEvent) => void;
}) {
  const channels = createAccountChannels({ openSocket: openOutboundWebSocket });
  const members = createLiveMembers();
  const listeners = new Set<(id: string) => void>();
  let active: ReturnType<typeof startServerAccountKeys> | undefined;
  let devices: ReturnType<typeof createBrowserDevices> | undefined;
  const account = startServerAccountRuntime({
    dataDir: options.dataDir, appVersion: options.appVersion, crypto: options.crypto, relayKeyStore: options.relayKeyStore,
    broadcast(event) {
      options.broadcast(event);
      active?.accountsChanged();
    },
    onSignedOut(id, device) {
      devices?.forget(id);
      for (const listener of listeners) listener(id);
      active?.forget(id, device).catch(error => console.warn("[account-keys] could not remove the account's keys:", error instanceof Error ? error.message : error));
    },
  });
  const keys = startServerAccountKeys({
    dataDir: options.dataDir, appVersion: options.appVersion, forgetSyncState: options.forgetSyncState,
    channels, credentials: () => account.credentials(),
    onUnauthorized() { void account.refresh(); },
    broadcast(event) {
      options.broadcast(event);
      const states = event.properties.accounts;
      members.noteStates(states);
      if (active) void members.observe(active, states.map(state => state.accountId));
    },
  });
  active = keys;
  const browsers = createBrowserDevices({ dataDir: options.dataDir, keys });
  devices = browsers;
  members.onChange((id, live) => browsers.settle(id, live));
  return {
    account, keys, browsers, members, channels,
    onSignedOut(listener: (id: string) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    registerRoutes(app: Application) {
      if (accountsEnabled()) registerAccountKeysRoutes(app, keys);
    },
    stop() {
      keys.stop();
      account.stop();
      channels.stop();
    },
  };
}
