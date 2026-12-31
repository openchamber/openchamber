import { z } from 'zod';
import {
  AccountCoreError, fromBase64Url, openReceivedPage, PageMalformedError, PageRefusedError, signPageReply, toBase64Url,
  type PageIdentity, type PageInboxEntry,
} from '@openchamber/account-core';
import { binding } from '../../native.js';
import { OpenChamberControlError, controlErrorFields } from '../openchamber-control/error.js';
import { accountEnterpriseRefusal } from './account-client.js';
import { resolveByAccount } from './contacts.js';
import { createJsonFile } from './json-file.js';
import { readReceivedDocument, receivedAccountPageId } from './received-store.js';
import type { AccountPageKeys } from './contracts.js';
import type { ReceivedPage } from '../../../contracts/lib/share-pages/received-store.js';
import type * as Inbox from '../../../contracts/lib/share-pages/account-inbox.js';

const schema = z.object({
  version: z.literal(1),
  shares: z.record(z.string(), z.object({
    own: z.string(), deviceId: z.string(), shareId: z.string(), until: z.number(), outcome: z.enum(['imported', 'refused', 'gone']),
  })),
});
type Shares = z.infer<typeof schema>['shares'];
type Pair = [string, Shares[string]];
type AccountRecord = ReceivedPage & { account: NonNullable<ReceivedPage['account']> };
const keep = binding<(entries: Pair[], now: () => number, forget?: string, compare?: (a: Pair, b: Pair) => number) => Shares>('account.inboxKeep');
const ready = binding<(entries: ReturnType<AccountPageKeys['status']>) => string[]>('account.inboxReady');
const action = binding<(existing: ReceivedPage | null, status: string, known: Shares[string] | undefined,
  own: string) => 'ignore' | 'open' | 'update'>('account.inboxAction');
const servingKey = (own: string, device: string) => `${own}\0${device}`;
const key = (own: string, device: string, id: string) => `${servingKey(own, device)}\0${id}`;
export const isAccountPage: typeof Inbox.isAccountPage = (record): record is AccountRecord =>
  record.via === 'account' && Boolean(record.account);

export const createAccountInbox: typeof Inbox.createAccountInbox = ({
  crypto, client, contacts, store, files, isEnterpriseMode, broadcast = () => undefined, now = Date.now, logger = console,
  setIntervalImpl = setInterval,
}) => {
  let keys: AccountPageKeys | undefined;
  const pending = new Map<string, Promise<void>>();
  const seen = createJsonFile(files, 'account-inbox.json', schema, () => ({ version: 1 as const, shares: {} }));
  const mark = (identity: PageIdentity, shareId: string, until: number, outcome: Shares[string]['outcome']) => seen.update(data => {
    const own = identity.credential.accountId;
    const deviceId = identity.deviceId;
    data.shares[key(own, deviceId, shareId)] = { own, deviceId, shareId, until, outcome };
    data.shares = keep(Object.entries(data.shares), now, undefined, (a, b) => b[1].until - a[1].until);
  });
  function announce(receivedId: string) {
    try { broadcast({ type: 'openchamber:received-page', properties: { receivedId } }); }
    catch (error) { logger.warn('[received-pages] broadcast failed:', controlErrorFields(error)?.message ?? error); }
  }
  async function persist(record: ReceivedPage) {
    record.updatedAt = now();
    await store.save(record);
    announce(record.id);
  }
  async function open(identity: PageIdentity, base: string, entry: PageInboxEntry) {
    const { credential, deviceId } = identity;
    const own = credential.accountId;
    const share = await client.share(credential, entry.shareId).catch(error => {
      if (error instanceof AccountCoreError || error instanceof PageMalformedError) {
        throw new PageRefusedError(`its fields do not decode: ${error.message}`);
      }
      throw error;
    });
    if ('gone' in share) return mark(identity, entry.shareId, entry.expiresAt, 'gone');
    const sender = await resolveByAccount(contacts, client, credential, entry.fromAccountId);
    if (!('contact' in sender)) {
      throw new PageRefusedError(`the sender's keys could not be trusted (${sender.outcome === 'refused' ? sender.problem : 'no keys'})`);
    }
    const page = await openReceivedPage({ share, shareId: entry.shareId, fromAccountId: entry.fromAccountId, identity, sender: sender.contact });
    let document;
    try { document = readReceivedDocument(page.document); }
    catch { throw new PageRefusedError('the page is not a page'); }
    const { context } = page;
    const record: ReceivedPage = {
      version: 1, id: receivedAccountPageId(crypto, { accountId: own, deviceId }, base, entry.shareId),
      base, shareId: entry.shareId, host: new URL(base).host, linkKey: '', secrets: null, createdAt: now(), updatedAt: now(),
      status: 'open', kind: context.kind, wantsAnswer: context.wantsAnswer, expiresAt: context.deadline, attemptsLeft: null,
      title: document.title, source: document.source, answer: null, via: 'account',
      account: {
        ownAccountId: own, deviceId, fromAccountId: sender.contact.accountId, senderLabel: context.from.name.trim() || sender.contact.accountId,
        contact: sender.outcome === 'keys-changed' ? 'keys-changed' : 'unconfirmed',
        pageKey: toBase64Url(page.pageKey), context: toBase64Url(page.contextBytes), manifest: toBase64Url(page.manifest),
      },
    };
    await store.saveDocument(record.id, document.html);
    if (sender.outcome === 'first-contact') await contacts.pin(own, sender.contact, { email: null, label: context.from.name, name: null });
    await persist(record);
    await mark(identity, entry.shareId, context.deadline, 'imported');
  }
  async function receive(accountId: string) {
    if (isEnterpriseMode() || !keys) return;
    const identity = await keys.pageIdentity(accountId);
    if (!identity || !await client.deliveryAvailable(identity.credential)) return;
    const base = client.relayOf(identity.credential);
    const entries = await client.inbox(identity.credential);
    const known = (await seen.read()).shares;
    for (const entry of entries) {
      if (isEnterpriseMode()) return;
      const { deviceId } = identity;
      const existing = await store.get(receivedAccountPageId(crypto, { accountId, deviceId }, base, entry.shareId));
      const next = action(existing, entry.status, known[key(accountId, deviceId, entry.shareId)], accountId);
      if (next === 'update' && existing) await persist(existing);
      if (next === 'open') await open(identity, base, entry).catch(async error => {
        if (error instanceof PageRefusedError) await mark(identity, entry.shareId, entry.expiresAt, 'refused');
        logger.warn(`[received-pages] did not open account page ${entry.shareId}:`, error instanceof Error ? error.message : error);
      });
    }
  }
  function sync(id: string) {
    const current = pending.get(id);
    if (current) return current;
    const result = receive(id).catch(error => {
      logger.warn('[received-pages] reading the account inbox failed:', controlErrorFields(error)?.message ?? error);
    }).finally(() => pending.delete(id));
    pending.set(id, result);
    return result;
  }
  const accounts = () => ready(keys?.status() ?? []);
  const syncAll = async () => { await Promise.all(accounts().map(sync)); };
  return {
    attach(source) {
      keys = source;
      source.onChannel((id, message) => {
        if (['inbox', 'open', 'keys'].includes(message.t)) void sync(id);
      });
      setIntervalImpl(() => { void syncAll(); }, 300000).unref?.();
      void syncAll();
    },
    sync,
    async serving() {
      const result = new Set<string>();
      if (isEnterpriseMode() || !keys) return result;
      for (const id of accounts()) {
        const identity = await keys.pageIdentity(id).catch(() => null);
        if (identity) result.add(servingKey(id, identity.deviceId));
      }
      return result;
    },
    serves: (set, record) => set.has(servingKey(record.account.ownAccountId, record.account.deviceId)),
    async forgetAccount(id) {
      for (const record of await store.list()) {
        if (!isAccountPage(record) || record.account.ownAccountId !== id) continue;
        await store.remove(record.id);
        announce(record.id);
      }
      await seen.update(data => { data.shares = keep(Object.entries(data.shares), now, id); });
    },
    async answer(record, value) {
      if (isEnterpriseMode()) throw accountEnterpriseRefusal();
      const { account } = record;
      const identity = await keys?.pageIdentity(account.ownAccountId);
      if (!identity || identity.deviceId !== account.deviceId) throw new OpenChamberControlError('No such shared page', 404);
      const signed = await signPageReply(identity, {
        contextBytes: fromBase64Url(account.context), manifest: fromBase64Url(account.manifest), pageKey: fromBase64Url(account.pageKey),
      }, value);
      return client.answer(identity.credential, record.shareId, signed);
    },
  };
};
