import { z } from 'zod';
import {
  AccountCoreError,
  fromBase64Url,
  openReceivedPage,
  PageMalformedError,
  PageRefusedError,
  safetyCode,
  signPageReply,
  toBase64Url,
  type JsonValue as CoreJsonValue,
  type PageIdentity,
  type PageInboxEntry,
} from '@openchamber/account-core';

import { OpenChamberControlError, controlErrorFields } from '../openchamber-control/error.js';
import { accountEnterpriseRefusal, type AccountPagesClient } from './account-client.js';
import { resolveByAccount, type ContactStore } from './contacts.js';
import type { AccountPageKeys, ShareStoreOptions } from './contracts.js';
import { createJsonFile } from './json-file.js';
import { readReceivedDocument, receivedAccountPageId, type createReceivedPageStore, type ReceivedPage } from './received-store.js';

const INBOX_INTERVAL_MS = 5 * 60_000;
const SEEN_KEPT_AFTER_DEADLINE_MS = 8 * 24 * 60 * 60_000;
const MAX_SEEN = 2_000;
const STATUSES = new Set(['open', 'answered', 'expired', 'cancelled']);

const seenSchema = z.object({
  version: z.literal(1),
  shares: z.record(z.string(), z.object({ own: z.string(), deviceId: z.string(), shareId: z.string(), until: z.number(), outcome: z.enum(['imported', 'refused', 'gone']) })),
});

type AccountRecord = ReceivedPage & { account: NonNullable<ReceivedPage['account']> };

export const isAccountPage = (record: ReceivedPage): record is AccountRecord => record.via === 'account' && Boolean(record.account);

const servingKey = (accountId: string, deviceId: string) => `${accountId}\u0000${deviceId}`;

export interface AccountInboxOptions {
  crypto: typeof import('node:crypto');
  client: AccountPagesClient;
  contacts: ContactStore;
  store: ReturnType<typeof createReceivedPageStore>;
  files: ShareStoreOptions;
  isEnterpriseMode: () => boolean;
  broadcast?: (event: { type: 'openchamber:received-page'; properties: { receivedId: string } }) => void;
  now?: () => number;
  logger?: Pick<Console, 'warn'>;
  setIntervalImpl?: typeof setInterval;
  clearIntervalImpl?: typeof clearInterval;
}

export const createAccountInbox = ({
  crypto,
  client,
  contacts,
  store,
  files,
  isEnterpriseMode,
  broadcast = () => {},
  now = Date.now,
  logger = console,
  setIntervalImpl = setInterval,
  clearIntervalImpl = clearInterval,
}: AccountInboxOptions) => {
  let keys: AccountPageKeys | null = null;
  const running = new Map<string, Promise<void>>();
  const seen = createJsonFile(files, 'account-inbox.json', seenSchema, () => ({ version: 1 as const, shares: {} }));

  const seenKey = (own: string, deviceId: string, shareId: string) => `${own}\u0000${deviceId}\u0000${shareId}`;

  const markSeen = (identity: PageIdentity, shareId: string, until: number, outcome: 'imported' | 'refused' | 'gone') => seen.update((data) => {
    const own = identity.credential.accountId;
    data.shares[seenKey(own, identity.deviceId, shareId)] = { own, deviceId: identity.deviceId, shareId, until, outcome };
    const kept = Object.entries(data.shares)
      .filter(([, entry]) => entry.until + SEEN_KEPT_AFTER_DEADLINE_MS > now())
      .sort(([, left], [, right]) => right.until - left.until)
      .slice(0, MAX_SEEN);
    data.shares = Object.fromEntries(kept);
  });

  const announce = (id: string) => {
    try {
      broadcast({ type: 'openchamber:received-page', properties: { receivedId: id } });
    } catch (error) {
      logger.warn('[received-pages] broadcast failed:', controlErrorFields(error)?.message ?? error);
    }
  };

  const persist = async (record: ReceivedPage) => {
    record.updatedAt = now();
    await store.save(record);
    announce(record.id);
  };

  const open = async (identity: PageIdentity, base: string, entry: PageInboxEntry) => {
    const own = identity.credential.accountId;
    const share = await client.share(identity.credential, entry.shareId).catch((error) => {
      if (error instanceof AccountCoreError || error instanceof PageMalformedError) throw new PageRefusedError(`its fields do not decode: ${error.message}`);
      throw error;
    });
    if ('gone' in share) {
      await markSeen(identity, entry.shareId, entry.expiresAt, 'gone');
      return;
    }
    const outcome = await resolveByAccount(contacts, client, identity.credential, entry.fromAccountId);
    if (outcome.outcome === 'refused' || outcome.outcome === 'no-account') {
      throw new PageRefusedError(`the sender's keys could not be trusted (${outcome.outcome === 'refused' ? outcome.problem : 'no keys'})`);
    }
    const opened = await openReceivedPage({ share, shareId: entry.shareId, fromAccountId: entry.fromAccountId, identity, sender: outcome.contact });
    let document;
    try {
      document = readReceivedDocument(opened.document);
    } catch {
      throw new PageRefusedError('the page is not a page');
    }
    const sender = outcome.contact;
    const record: ReceivedPage = {
      version: 1,
      id: receivedAccountPageId(crypto, { accountId: own, deviceId: identity.deviceId }, base, entry.shareId),
      base,
      shareId: entry.shareId,
      host: new URL(base).host,
      linkKey: '',
      secrets: null,
      createdAt: now(),
      updatedAt: now(),
      status: 'open',
      kind: opened.context.kind,
      wantsAnswer: opened.context.wantsAnswer,
      expiresAt: opened.context.deadline,
      attemptsLeft: null,
      title: document.title,
      source: document.source,
      answer: null,
      via: 'account',
      account: {
        ownAccountId: own,
        deviceId: identity.deviceId,
        fromAccountId: sender.accountId,
        senderLabel: opened.context.from.name.trim() || sender.accountId,
        senderRoot: sender.root,
        senderHead: sender.head,
        contact: outcome.outcome === 'keys-changed' ? 'keys-changed' : outcome.outcome === 'ready' && outcome.stored.confirmed ? 'confirmed' : 'unconfirmed',
        safetyCode: await safetyCode(sender.root),
        previousSafetyCode: outcome.outcome === 'keys-changed' ? outcome.previousSafetyCode : null,
        pageKey: toBase64Url(opened.pageKey),
        context: toBase64Url(opened.contextBytes),
        manifest: toBase64Url(opened.manifest),
      },
    };
    await store.saveDocument(record.id, document.html);
    await persist(record);
    await markSeen(identity, entry.shareId, opened.context.deadline, 'imported');
  };

  const syncAccount = async (accountId: string) => {
    if (isEnterpriseMode() || !keys) return;
    const identity = await keys.pageIdentity(accountId);
    if (!identity) return;
    const base = client.relayOf(identity.credential);
    const entries = await client.inbox(identity.credential);
    const known = (await seen.read()).shares;
    for (const entry of entries) {
      if (isEnterpriseMode()) return;
      const existing = await store.get(receivedAccountPageId(crypto, { accountId, deviceId: identity.deviceId }, base, entry.shareId));
      if (existing) {
        if (isAccountPage(existing) && existing.account.ownAccountId === accountId && !existing.answer && existing.status !== entry.status && STATUSES.has(entry.status)) {
          existing.status = entry.status;
          await persist(existing);
        }
        continue;
      }
      if (entry.status !== 'open' || known[seenKey(accountId, identity.deviceId, entry.shareId)]) continue;
      await open(identity, base, entry).catch(async (error) => {
        if (error instanceof PageRefusedError) await markSeen(identity, entry.shareId, entry.expiresAt, 'refused');
        logger.warn(`[received-pages] did not open account page ${entry.shareId}:`, error instanceof Error ? error.message : error);
      });
    }
  };

  const sync = (accountId: string) => {
    const previous = running.get(accountId);
    if (previous) return previous;
    const run = syncAccount(accountId)
      .catch((error) => logger.warn('[received-pages] reading the account inbox failed:', controlErrorFields(error)?.message ?? error))
      .finally(() => running.delete(accountId));
    running.set(accountId, run);
    return run;
  };

  const readyAccounts = () => (keys?.status() ?? []).filter((entry) => entry.keys === 'ready' || entry.keys === 'rotating').map((entry) => entry.accountId);

  const syncAll = async () => {
    await Promise.all(readyAccounts().map(sync));
  };

  const serving = async () => {
    const result = new Set<string>();
    if (isEnterpriseMode() || !keys) return result;
    for (const accountId of readyAccounts()) {
      const identity = await keys.pageIdentity(accountId).catch(() => null);
      if (identity) result.add(servingKey(accountId, identity.deviceId));
    }
    return result;
  };

  const serves = (set: Set<string>, record: AccountRecord) => set.has(servingKey(record.account.ownAccountId, record.account.deviceId));

  const forgetAccount = async (accountId: string) => {
    for (const record of await store.list()) {
      if (!isAccountPage(record) || record.account.ownAccountId !== accountId) continue;
      await store.remove(record.id);
      announce(record.id);
    }
    await seen.update((data) => {
      data.shares = Object.fromEntries(Object.entries(data.shares).filter(([, entry]) => entry.own !== accountId));
    });
  };

  let stopChannel: (() => void) | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const attach = (source: AccountPageKeys) => {
    keys = source;
    stopChannel = source.onChannel((accountId, message) => {
      if (message.t === 'inbox' || message.t === 'open' || message.t === 'keys') void sync(accountId);
    });
    timer = setIntervalImpl(() => { void syncAll(); }, INBOX_INTERVAL_MS);
    timer.unref?.();
    void syncAll();
  };

  const stop = () => {
    stopChannel?.();
    if (timer !== null) clearIntervalImpl(timer);
    timer = null;
  };

  const identityOf = async (record: AccountRecord) => {
    if (isEnterpriseMode()) throw accountEnterpriseRefusal();
    const identity = await keys?.pageIdentity(record.account.ownAccountId) ?? null;
    if (!identity || identity.deviceId !== record.account.deviceId) throw new OpenChamberControlError('No such shared page', 404);
    return identity;
  };

  const answer = async (record: AccountRecord, value: { summary: string; data: CoreJsonValue; submittedAt: number }) => {
    const identity = await identityOf(record);
    const signed = await signPageReply(identity, {
      contextBytes: fromBase64Url(record.account.context), manifest: fromBase64Url(record.account.manifest), pageKey: fromBase64Url(record.account.pageKey),
    }, value);
    return client.answer(identity.credential, record.shareId, signed);
  };

  const compare = async (record: AccountRecord, root: string) => {
    if (root !== record.account.senderRoot) throw new OpenChamberControlError('That is not the safety code this page shows', 409, { code: 'safety_code_changed' });
    const identity = await identityOf(record);
    const own = identity.credential.accountId;
    const outcome = await resolveByAccount(contacts, client, identity.credential, record.account.fromAccountId);
    if (outcome.outcome === 'refused' || outcome.outcome === 'no-account' || outcome.contact.root !== root) {
      throw new OpenChamberControlError('Their keys changed again; the page shows the code to compare', 409, { code: 'safety_code_changed' });
    }
    if (outcome.outcome === 'ready') await contacts.markConfirmed(own, outcome.contact.accountId, root);
    else {
      await contacts.pin(own, outcome.contact, {
        email: null, emailOwner: null, label: record.account.senderLabel, name: record.account.senderLabel, confirmed: true,
        replaces: outcome.outcome === 'keys-changed' ? outcome.stored.root : null,
      });
    }
    for (const other of await store.list()) {
      if (!isAccountPage(other) || other.account.ownAccountId !== own || other.account.fromAccountId !== record.account.fromAccountId || other.account.senderRoot !== root) continue;
      Object.assign(other.account, { contact: 'confirmed', previousSafetyCode: null });
      await persist(other);
    }
  };

  return { attach, stop, sync, serving, serves, forgetAccount, answer, compare };
};

export type AccountInbox = ReturnType<typeof createAccountInbox>;
