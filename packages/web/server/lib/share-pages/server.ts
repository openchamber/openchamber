import { accountsEnabled } from '../openchamber-account/endpoint.js';
import { isEnterpriseMode } from '../enterprise-mode.js';
import { resolveAccountRelayUrl } from '../openchamber-account/endpoint.js';
import type { AccountStatus } from '../openchamber-account/runtime.js';
import { fetchWithOutboundProxy } from '../outbound-proxy.js';
import type { RelayKeyStore } from '../relay/key-store.js';
import { createAccountPagesClient } from './account-client.js';
import { createAccountInbox } from './account-inbox.js';
import { createAccountSender } from './account-send.js';
import { createContactStore } from './contacts.js';
import type { AccountPageKeys, ShareRelaySettings } from './contracts.js';
import { allowedReceiveBases } from './received-link.js';
import { createReceivedPagesRuntime, type ReceivedPagesOptions } from './received-runtime.js';
import { createReceivedPageStore } from './received-store.js';
import {
  createRelayShareSigner,
  createShareRelayClient,
  createShareViewerClient,
  isRelayBaseAllowed,
  isSharingAvailable,
  resolveShareRelayBase,
} from './relay-client.js';
import { createSharePagesRuntime, type SharePagesOptions } from './runtime.js';
import { createSharePageStore } from './store.js';
import { createWalkthroughPublications } from './walkthroughs.js';

export const startSharePages = ({ crypto, fsPromises, path, dataDir, relayKeyStore, readSettings, postSynthetic, onAnswerDelivered, broadcast }: {
  crypto: typeof import('node:crypto');
  fsPromises: typeof import('node:fs/promises');
  path: typeof import('node:path');
  dataDir: string;
  relayKeyStore: RelayKeyStore;
  readSettings: () => Promise<ShareRelaySettings | null>;
  postSynthetic: SharePagesOptions['postSynthetic'];
  onAnswerDelivered: NonNullable<SharePagesOptions['onAnswerDelivered']>;
  broadcast: (event: Parameters<NonNullable<SharePagesOptions['broadcast']>>[0] | Parameters<NonNullable<ReceivedPagesOptions['broadcast']>>[0]) => void;
}) => {
  const resolveRelayBase = async () => resolveShareRelayBase(await readSettings().catch(() => null));
  const client = createAccountPagesClient({
    fetchImpl: fetchWithOutboundProxy,
    relayFor: (apiUrl) => resolveAccountRelayUrl(apiUrl, process.env),
    isEnterpriseMode: () => isEnterpriseMode(),
  });
  const contacts = createContactStore({ fsPromises, path, dataDir });
  const store = createSharePageStore({ fsPromises, path, dataDir });
  let keys: AccountPageKeys | null = null;
  let accountStatus: (() => AccountStatus) | null = null;
  const ownName = (accountId: string) => {
    const status = accountStatus?.();
    const account = status?.available ? status.accounts.find((entry) => entry.id === accountId) : undefined;
    return account ? [account.firstName, account.lastName].filter(Boolean).join(' ') || account.email : null;
  };
  const relay = createShareRelayClient({ getSigner: createRelayShareSigner({ crypto, relayKeyStore }) });
  const publications = createWalkthroughPublications({ fsPromises, path, dataDir, relay, resolveRelayBase });
  const sharePages = createSharePagesRuntime({
    crypto,
    store,
    relay,
    accounts: !accountsEnabled() ? null : createAccountSender({ keys: () => keys, client, contacts, sealed: store, ownName, isEnterpriseMode: () => isEnterpriseMode(), now: Date.now, logger: console }),
    postSynthetic,
    onAnswerDelivered,
    broadcast,
    isAvailable: isSharingAvailable,
    isRelayBaseAllowed,
    resolveRelayBase,
  });
  void sharePages.start().catch((error) => {
    console.warn('[share-pages] failed to start:', error?.message ?? error);
  });
  const receivedStore = createReceivedPageStore({ fsPromises, path, dataDir });
  const inbox = createAccountInbox({ crypto, client, contacts, store: receivedStore, files: { fsPromises, path, dataDir }, isEnterpriseMode: () => isEnterpriseMode(), broadcast });
  const receivedPages = createReceivedPagesRuntime({
    crypto,
    store: receivedStore,
    relay: createShareViewerClient(),
    isAvailable: isSharingAvailable,
    isEnterpriseMode: () => isEnterpriseMode(),
    allowedBases: async () => allowedReceiveBases(await readSettings().catch(() => null)),
    broadcast,
    inbox,
  });
  const attachAccounts = ({ keys: source, account, onSignedOut }: {
    keys: AccountPageKeys; account: { status(): AccountStatus }; onSignedOut: (listener: (accountId: string) => void) => void;
  }) => {
    if (!accountsEnabled()) return;
    keys = source;
    accountStatus = () => account.status();
    onSignedOut((accountId) => {
      void inbox.forgetAccount(accountId).catch((error) => console.warn('[received-pages] could not remove the account\'s pages:', error instanceof Error ? error.message : error));
    });
    source.onChannel((_accountId, message) => {
      if (message.t === 'share-state' && message.shareId) void sharePages.handleShareState(message.shareId).catch(() => undefined);
    });
    inbox.attach(source);
  };
  return { sharePages: { ...sharePages, publications }, receivedPages, attachAccounts };
};
