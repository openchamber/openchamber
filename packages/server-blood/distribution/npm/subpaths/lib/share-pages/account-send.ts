import {
  assertContactDevice, encodePageContext, fromBase64Url, newPageKey, newPageShareId, openPageAnswer,
  pageContextDigest, pageManifestMessage, PageEndpointError, parsePageContext, sealPageDocument, toBase64Url,
  verifyPageAnswer, wrapPageKey, type JsonValue, type PageContext, type PageIdentity, type VerifiedContact,
} from '@openchamber/account-core';
import { binding } from '../../native.js';
import { isAccountRecipient } from '../../share-recipient.js';
import { createMessageId } from '../dispatch-results/message.js';
import { OpenChamberControlError, controlErrorFields } from '../openchamber-control/error.js';
import { accountDeliveryRefusal, accountEnterpriseRefusal, AccountPagesError, recipientDeliveryRefusal } from './account-client.js';
import { resolveByAccount, resolveRecipient } from './contacts.js';
import type { AccountShareState as State } from '../../../contracts/lib/share-pages/account-client.js';
import type { ContactOutcome } from '../../../contracts/lib/share-pages/contacts.js';
import type { ShareGroup } from '../../../contracts/lib/share-pages/store.js';
import type { AccountPageKeys } from './contracts.js';
import type * as Sender from '../../../contracts/lib/share-pages/account-send.js';

export { isAccountRecipient, accountViewOf } from '../../share-recipient.js';
type Row = ShareGroup['recipients'][number];
type Fields = NonNullable<Row['account']>;
type AccountRow = Row & { account: Fields; email: string };
type Pending = NonNullable<Row['withdrawing']>[number];
type Keys = Omit<Pending, 'deadline'>;
type Commit = Parameters<Sender.AccountSender['withdraw']>[2];
type Verdict = { answer: NonNullable<Row['answer']> } | { refused: string };
type Clock = () => number;
const ready = binding<(entries: ReturnType<AccountPageKeys['status']>) => string[]>('account.inboxReady');
const transition = binding<(group: ShareGroup, row: Row, state: State, now: Clock) => boolean>('account.senderMerge');
const keysOf = binding<(account: Fields) => Keys | null>('account.senderKeys');
const hold = binding<(row: AccountRow, result: ContactOutcome) => void>('account.senderHold');
const batches = binding<(entries: { recipient: Row }[], get: typeof Sender.accountShareIdOf) => Map<string, string[]>>('account.senderBatches');
const sweep = binding<(state: State | undefined, entry: Pending, now: Clock) => 'drop' | 'wait' | 'verify' | 'close'>('account.senderSweep');
const empty = () => ({
  shareId: null, pageKey: null, context: null, manifest: null, wrappedDeviceIds: [], wraps: {}, signature: null, posted: false, attempted: false,
});
export const emptyAccountFields: typeof Sender.emptyAccountFields = () =>
  ({ ownAccountId: null, contactAccountId: null, ...empty(), sealedOnDisk: false });
export const accountShareIdOf: typeof Sender.accountShareIdOf = row =>
  isAccountRecipient(row) && (row.account.posted || row.account.attempted) ? row.account.shareId : null;
export const isMaybePosted: typeof Sender.isMaybePosted = row =>
  isAccountRecipient(row) && row.account.attempted && !row.account.posted;
const fail = (row: Row, error: string) => { row.status = 'failed'; row.error = error; };

export const createAccountSender: typeof Sender.createAccountSender = ({
  keys, client, contacts, sealed, ownName, isEnterpriseMode, now, logger,
}) => {
  async function identityFor(owner: string | null) {
    const source = keys();
    if (!source) return null;
    const id = owner ?? ready(source.status())[0];
    return id ? source.pageIdentity(id) : null;
  }
  async function requireIdentity(owner: string | null) {
    if (isEnterpriseMode()) throw accountEnterpriseRefusal();
    const identity = await identityFor(owner);
    if (!identity) throw accountDeliveryRefusal();
    return identity;
  }
  async function seal(group: ShareGroup, row: AccountRow, identity: PageIdentity, contact: VerifiedContact, document: JsonValue) {
    const { accountId } = identity.credential;
    const context: PageContext = {
      v: 1, shareId: newPageShareId(), kind: group.kind, wantsAnswer: group.expectAnswer, deadline: row.expiresAt ?? group.expiresAt,
      from: { accountId, root: identity.root, deviceId: identity.deviceId, name: (ownName(accountId) ?? '').slice(0, 80) },
      to: { accountId: contact.accountId, root: contact.root, headDigest: contact.head.digest },
    };
    const bytes = encodePageContext(context);
    const ctx = await pageContextDigest(bytes);
    const pageKey = newPageKey();
    const blob = await sealPageDocument(pageKey, ctx, document);
    const wraps: Fields['wraps'] = {};
    for (const { id, encPub } of contact.devices) {
      wraps[id] = toBase64Url(await wrapPageKey({
        pageKey, context, ctx, incarnation: contact.incarnation, deviceId: id, encPub: fromBase64Url(encPub),
      }));
    }
    const manifest = await pageManifestMessage(ctx, blob);
    const signature = await identity.keys.sign(manifest);
    await sealed.saveSealed(group.id, row.recipientId, blob);
    Object.assign(row.account, {
      contactAccountId: contact.accountId, shareId: context.shareId, pageKey: toBase64Url(pageKey), context: toBase64Url(bytes),
      manifest: toBase64Url(manifest), wrappedDeviceIds: Object.keys(wraps), wraps, signature: toBase64Url(signature),
      posted: false, attempted: true, sealedOnDisk: true,
    });
  }
  async function publish(group: ShareGroup, row: AccountRow, identity: PageIdentity) {
    const document = await sealed.readSealed(group.id, row.recipientId);
    const { shareId, context, signature, contactAccountId, wraps } = row.account;
    if (!document || !shareId || !context || !signature || !contactAccountId) {
      Object.assign(row.account, empty());
      return fail(row, 'The sealed page was lost before it reached the relay; send it again');
    }
    const bytes = fromBase64Url(context);
    await client.send(identity.credential, {
      shareId, recipientAccountId: contactAccountId, kind: group.kind, wantsAnswer: group.expectAnswer,
      expiresAt: parsePageContext(bytes).deadline, document, wraps,
      manifest: { context: bytes, digest: await pageContextDigest(bytes), signature: fromBase64Url(signature), deviceId: identity.deviceId },
    });
    row.account.posted = true;
    Object.assign(row, { status: 'open', error: null, reached: true, sentAt: now() });
  }
  async function verify(saved: Keys, signed: NonNullable<State['answer']>): Promise<Verdict> {
    const identity = await requireIdentity(saved.ownAccountId);
    const result = await resolveByAccount(contacts, client, identity.credential, saved.contactAccountId);
    if (result.outcome !== 'ready') throw new Error(`Their keys could not be checked (${result.outcome}); the answer waits on the relay`);
    const bytes = fromBase64Url(saved.context);
    const ctx = await pageContextDigest(bytes);
    try {
      if (parsePageContext(bytes).to.root !== result.contact.root) return { refused: 'another root' };
      const { deviceId, answer, signature } = signed;
      const device = assertContactDevice(result.contact, deviceId, saved.wrappedDeviceIds);
      await verifyPageAnswer(fromBase64Url(device.signPub), fromBase64Url(saved.manifest), deviceId, answer, signature);
      const value = await openPageAnswer(fromBase64Url(saved.pageKey), ctx, deviceId, answer);
      return { answer: { summary: value.summary.trim().slice(0, 500), data: value.data, submittedAt: value.submittedAt } };
    } catch (error) { return { refused: error instanceof Error ? error.message : 'unreadable' }; }
  }
  function record(row: Row, answer: NonNullable<Row['answer']>, answeredAt: number | null) {
    Object.assign(row, {
      status: 'answered', answeredAt: answeredAt ?? now(), answer: { ...answer, via: 'account' },
      delivery: { messageId: createMessageId(now()), delivered: false }, error: null,
    });
  }
  const merge: Sender.AccountSender['merge'] = async (group, row, state) => {
    if (!transition(group, row, state, now) || !state.answer) return;
    const saved = row.account && keysOf(row.account);
    if (!saved) throw new Error('The share is missing its keys');
    const verdict = await verify(saved, state.answer);
    if ('answer' in verdict) return record(row, verdict.answer, state.answeredAt);
    logger.warn(`[share-pages] dropped an answer to ${state.shareId}: ${verdict.refused}`);
    fail(row, 'An answer arrived that did not verify as theirs; it was dropped');
  };
  async function sweepOne(row: Row, entry: Pending, commit: Commit) {
    const { credential } = await requireIdentity(entry.ownAccountId);
    const remove = () => { row.withdrawing = (row.withdrawing ?? []).filter(other => other.shareId !== entry.shareId); };
    const [state] = await client.states(credential, [entry.shareId]);
    const decision = sweep(state, entry, now);
    if (decision === 'wait') return;
    const reply = decision === 'close' ? (await client.closeIfUnanswered(credential, entry.shareId)).answered : state;
    if (decision === 'drop' || !reply?.answer) return commit(async () => remove());
    const verdict = await verify(entry, reply.answer);
    await commit(async () => {
      if ('answer' in verdict && !row.answer) record(row, verdict.answer, reply.answeredAt);
      else if ('refused' in verdict) logger.warn(`[share-pages] dropped an answer to withdrawn ${entry.shareId}: ${verdict.refused}`);
      remove();
    });
    await client.close(credential, entry.shareId).catch(() => null);
  }
  async function clear(group: ShareGroup, row: AccountRow, discard: boolean) {
    await sealed.removeSealed(group.id, row.recipientId).catch(() => undefined);
    if (discard) Object.assign(row.account, empty());
    row.account.sealedOnDisk = false;
  }
  return {
    async resolveRecipients(emails) {
      const { credential } = await requireIdentity(null);
      if (!await client.deliveryAvailable(credential)) throw accountDeliveryRefusal();
      const accountIds = new Map<string, string>();
      for (const email of emails) {
        const found = await client.lookup(credential, email);
        if (!found) throw recipientDeliveryRefusal();
        accountIds.set(email, found.accountId);
      }
      return { ownAccountId: credential.accountId, accountIds };
    },
    async upload(group, row, document, save) {
      if (!isAccountRecipient(row)) return;
      const { account } = row;
      const attempted = account.attempted;
      try {
        const identity = await requireIdentity(account.ownAccountId);
        const { credential } = identity;
        client.relayOf(credential);
        account.ownAccountId = credential.accountId;
        if (!await client.deliveryAvailable(credential)) return hold(row, { outcome: 'no-account' });
        if (!account.shareId || account.posted) {
          const result = await resolveRecipient(contacts, client, credential, row.email, row.label, account.contactAccountId);
          if (result.outcome !== 'ready' && result.outcome !== 'first-contact') return hold(row, result);
          if (!result.contact.devices.length) return fail(row, 'Their account has no device to receive it');
          await seal(group, row, identity, result.contact, document);
          await save();
        }
        await publish(group, row, identity);
      } catch (error) {
        if ((error instanceof AccountPagesError || error instanceof PageEndpointError) && (error.status === 403 || error.status === 404)) {
          if (!attempted && error.code === 'delivery_not_allowed') Object.assign(account, empty());
          return hold(row, { outcome: 'no-account' });
        }
        const message = controlErrorFields(error)?.message;
        logger.warn(`[share-pages] account upload for ${group.id}/${row.recipientId} failed:`, message ?? error);
        fail(row, `Could not send: ${message ?? 'unknown error'}`);
      }
    },
    merge,
    async states(entries) {
      const result = new Map<string, State>();
      for (const [owner, ids] of batches(entries, accountShareIdOf)) {
        if (isEnterpriseMode()) break;
        const identity = await identityFor(owner);
        if (!identity) continue;
        try {
          for (const state of await client.states(identity.credential, ids)) result.set(state.shareId, state);
        } catch (error) { logger.warn('[share-pages] reading account share states failed:', controlErrorFields(error)?.message ?? error); }
      }
      return result;
    },
    async close(row) {
      if (!isAccountRecipient(row) || !row.account.posted || !row.account.shareId) return null;
      const id = row.account.shareId;
      return client.close((await requireIdentity(row.account.ownAccountId)).credential, id);
    },
    async keepClosed(group, row, closed) {
      row.relayClosed = true;
      if (closed?.status === 'answered' && closed.answer && !row.answer && row.status !== 'failed' && row.status !== 'answered') {
        await merge(group, row, closed);
      }
    },
    async withdraw(group, row, commit) {
      const id = accountShareIdOf(row);
      if (!isAccountRecipient(row) || !id || row.relayClosed) return;
      const { credential } = await requireIdentity(row.account.ownAccountId);
      const result = await client.closeIfUnanswered(credential, id).catch(error => {
        const details = controlErrorFields(error);
        if (details?.status === 404) return null;
        throw new OpenChamberControlError(`Could not reach the relay: ${details?.message ?? 'unknown error'}`, 502);
      });
      if (!result && isMaybePosted(row)) {
        const saved = keysOf(row.account);
        if (saved) row.withdrawing = [...(row.withdrawing ?? []), { ...saved, deadline: parsePageContext(fromBase64Url(saved.context)).deadline }];
      }
      const answered = result?.answered;
      if (!answered) { row.relayClosed = true; return; }
      await commit(() => merge(group, row, answered));
      throw new OpenChamberControlError(row.status === 'answered' ? 'They answered before the page was withdrawn'
        : row.error ?? 'An answer arrived before the page was withdrawn', 409);
    },
    async discard(group, row) {
      if (isAccountRecipient(row)) await clear(group, row, true);
    },
    async settleSealed(group) {
      for (const row of group.recipients) {
        if (isAccountRecipient(row) && row.account.sealedOnDisk && (!row.account.shareId || row.account.posted)) await clear(group, row, false);
      }
    },
    async sweepWithdrawing(row, commit) {
      if (isEnterpriseMode()) return;
      for (const entry of [...(row.withdrawing ?? [])]) {
        try { await sweepOne(row, entry, commit); }
        catch (error) { logger.warn(`[share-pages] checking withdrawn share ${entry.shareId} failed:`, controlErrorFields(error)?.message ?? error); }
      }
    },
  };
};
