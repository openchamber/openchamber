import { accountsEnabled, resolveAccountRelayUrl } from '../openchamber-account/endpoint.js';
import { isEnterpriseMode } from '../enterprise-mode.js';
import { fetchWithOutboundProxy } from '../outbound-proxy.js';
import { createAccountPagesClient } from './account-client.js';
import { createAccountInbox } from './account-inbox.js';
import { createAccountSender } from './account-send.js';
import { createContactStore } from './contacts.js';
import { allowedReceiveBases } from './received-link.js';
import { createReceivedPagesRuntime } from './received-runtime.js';
import { createReceivedPageStore } from './received-store.js';
import { createRelayShareSigner, createShareRelayClient, createShareViewerClient, isRelayBaseAllowed, isSharingAvailable, resolveShareRelayBase } from './relay-client.js';
import { createSharePagesRuntime } from './runtime.js';
import { createSharePageStore } from './store.js';
import { createWalkthroughPublications } from './walkthroughs.js';
import type { AccountPageKeys } from './contracts.js';
import type { startSharePages as Start } from '../../../contracts/lib/share-pages/server.js';

type Attach = ReturnType<typeof Start>['attachAccounts'];
export const startSharePages: typeof Start = ({ crypto, fsPromises, path, dataDir, relayKeyStore, readSettings, postSynthetic, onAnswerDelivered, broadcast }) => {
  const files = { fsPromises, path, dataDir };
  const settings = () => readSettings().catch(() => null);
  const resolveRelayBase = async () => resolveShareRelayBase(await settings());
  const client = createAccountPagesClient({
    fetchImpl: fetchWithOutboundProxy, relayFor: api => resolveAccountRelayUrl(api, process.env), isEnterpriseMode: () => isEnterpriseMode(),
  });
  const contacts = createContactStore(files);
  const store = createSharePageStore(files);
  let keys: AccountPageKeys | null = null;
  let status: Parameters<Attach>[0]['account']['status'] | undefined;
  const ownName = (id: string) => {
    const current = status?.();
    const owner = current?.available && current.accounts.find(entry => entry.id === id);
    return owner ? [owner.firstName, owner.lastName].filter(Boolean).join(' ') || owner.email : null;
  };
  const relay = createShareRelayClient({ getSigner: createRelayShareSigner({ crypto, relayKeyStore }) });
  const publications = createWalkthroughPublications({ ...files, relay, resolveRelayBase });
  const sharePages = createSharePagesRuntime({
    crypto, store, relay,
    accounts: accountsEnabled() ? createAccountSender({
      keys: () => keys, client, contacts, sealed: store, ownName, isEnterpriseMode: () => isEnterpriseMode(), now: Date.now, logger: console,
    }) : null,
    postSynthetic, onAnswerDelivered, broadcast, isAvailable: isSharingAvailable, isRelayBaseAllowed, resolveRelayBase,
  });
  void sharePages.start().catch(error => console.warn('[share-pages] failed to start:', error?.message ?? error));
  const received = createReceivedPageStore(files);
  const inbox = createAccountInbox({ crypto, client, contacts, store: received, files, isEnterpriseMode: () => isEnterpriseMode(), broadcast });
  const receivedPages = createReceivedPagesRuntime({
    crypto, store: received, relay: createShareViewerClient(), isAvailable: isSharingAvailable, isEnterpriseMode: () => isEnterpriseMode(),
    allowedBases: async () => allowedReceiveBases(await settings()), broadcast, inbox,
  });
  const attachAccounts: Attach = ({ keys: source, account, onSignedOut }) => {
    if (!accountsEnabled()) return;
    keys = source;
    status = () => account.status();
    onSignedOut(id => {
      void inbox.forgetAccount(id).catch(error => console.warn("[received-pages] could not remove the account's pages:", error instanceof Error ? error.message : error));
    });
    source.onChannel((_, message) => {
      if (message.t === 'share-state' && message.shareId) void sharePages.handleShareState(message.shareId).catch(() => undefined);
    });
    inbox.attach(source);
  };
  return { sharePages: { ...sharePages, publications }, receivedPages, attachAccounts };
};
