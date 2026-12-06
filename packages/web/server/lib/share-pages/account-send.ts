import {
  assertContactDevice,
  encodePageContext,
  fromBase64Url,
  newPageKey,
  newPageShareId,
  openPageAnswer,
  pageContextDigest,
  pageManifestMessage,
  parsePageContext,
  safetyCode,
  sealPageDocument,
  toBase64Url,
  verifyPageAnswer,
  wrapPageKey,
  type JsonValue as CoreJsonValue,
  type PageContext,
  type PageIdentity,
} from '@openchamber/account-core';

import { createMessageId } from '../dispatch-results/runtime.js';
import { OpenChamberControlError, controlErrorFields } from '../openchamber-control/error.js';
import { accountEnterpriseRefusal, type AccountPagesClient, type AccountShareState } from './account-client.js';
import { resolveByAccount, resolveByEmail, type ContactOutcome, type ContactStore } from './contacts.js';
import type { AccountPageKeys } from './contracts.js';
import type { createSharePageStore, ShareGroup } from './store.js';

type ShareRecipient = ShareGroup['recipients'][number];
type AccountFields = NonNullable<ShareRecipient['account']>;
type AccountRecipient = ShareRecipient & { account: AccountFields; email: string };
type Commit = (mutate: () => Promise<void>) => Promise<void>;
export type ContactChoice = { action: 'send-anyway' | 'compared'; accountId: string; root: string };
type Withdrawing = NonNullable<ShareRecipient['withdrawing']>[number];
type ShareKeys = Omit<Withdrawing, 'deadline'>;
type Verdict = { answer: NonNullable<ShareRecipient['answer']> } | { refused: string };

const MAX_ANSWER_SUMMARY_LENGTH = 500;
const MAX_SENDER_NAME_LENGTH = 80;
const NO_IDENTITY_ERROR = 'Sign in to an OpenChamber account with its keys set up on this device to send to people\'s accounts.';
const safetyCodeChanged = () => new OpenChamberControlError('Their safety code changed meanwhile; compare the new one', 409, { code: 'safety_code_changed' });

export const emptyAccountFields = (): AccountFields => ({
  ownAccountId: null,
  contactAccountId: null,
  shareId: null,
  pageKey: null,
  context: null,
  manifest: null,
  wrappedDeviceIds: [],
  wraps: {},
  signature: null,
  posted: false,
  attempted: false,
  sealedOnDisk: false,
  contactState: null,
  confirm: null,
});

export const isAccountRecipient = (recipient: ShareRecipient): recipient is AccountRecipient => (
  recipient.via === 'account' && Boolean(recipient.account) && Boolean(recipient.email)
);

export const accountShareIdOf = (recipient: ShareRecipient) => (
  isAccountRecipient(recipient) && (recipient.account.posted || recipient.account.attempted) ? recipient.account.shareId : null
);

export const isMaybePosted = (recipient: ShareRecipient) => isAccountRecipient(recipient) && recipient.account.attempted && !recipient.account.posted;

export type ContactCodeView = { accountId: string; root: string; safetyCode: string; status: 'current' | 'superseded' | 'blocked' };

export const sealedContactOf = (recipient: ShareRecipient) => {
  if (!isAccountRecipient(recipient) || !recipient.account.posted || !recipient.account.context) return null;
  try {
    const { to } = parsePageContext(fromBase64Url(recipient.account.context));
    return { accountId: to.accountId, root: to.root };
  } catch {
    return null;
  }
};

export const accountViewOf = (recipient: ShareRecipient, contactCode: ContactCodeView | null = null) => {
  const account = isAccountRecipient(recipient) ? recipient.account : null;
  const confirm = account?.confirm ?? null;
  return {
    delivery: account ? 'account' as const : 'link' as const,
    email: recipient.email ?? null,
    contact: account?.contactState ?? null,
    contactCode,
    confirm: confirm ? { reason: confirm.reason, accountId: confirm.accountId, root: confirm.root, safetyCode: confirm.safetyCode, previousSafetyCode: confirm.previousSafetyCode } : null,
  };
};

export interface AccountSenderOptions {
  keys: () => AccountPageKeys | null;
  client: AccountPagesClient;
  contacts: ContactStore;
  sealed: Pick<ReturnType<typeof createSharePageStore>, 'saveSealed' | 'readSealed' | 'removeSealed'>;
  ownName: (accountId: string) => string | null;
  isEnterpriseMode: () => boolean;
  now: () => number;
  logger: Pick<Console, 'warn'>;
}

export const createAccountSender = ({ keys, client, contacts, sealed, ownName, isEnterpriseMode, now, logger }: AccountSenderOptions) => {
  const identityFor = async (own: string | null): Promise<PageIdentity | null> => {
    const source = keys();
    if (!source) return null;
    const accountId = own ?? source.status().find((entry) => entry.keys === 'ready' || entry.keys === 'rotating')?.accountId;
    return accountId ? source.pageIdentity(accountId) : null;
  };

  const requireIdentity = async (account: AccountFields) => {
    if (isEnterpriseMode()) throw accountEnterpriseRefusal();
    const identity = await identityFor(account.ownAccountId);
    if (!identity) throw new OpenChamberControlError(NO_IDENTITY_ERROR, 409, { code: 'account_not_ready' });
    return identity;
  };

  const holdFor = (recipient: AccountRecipient, outcome: Exclude<ContactOutcome, { outcome: 'ready' }>) => {
    recipient.account.confirm = null;
    if (outcome.outcome === 'no-account') {
      Object.assign(recipient, { status: 'no-account', error: null });
    } else if (outcome.outcome === 'refused') {
      Object.assign(recipient, { status: 'failed', error: `Their keys could not be trusted (${outcome.problem}): ${outcome.message}` });
    } else {
      Object.assign(recipient, { status: 'confirm', error: null });
      recipient.account.confirm = {
        reason: outcome.outcome,
        accountId: outcome.contact.accountId,
        root: outcome.contact.root,
        safetyCode: outcome.safetyCode,
        previousSafetyCode: outcome.outcome === 'keys-changed' ? outcome.previousSafetyCode : null,
      };
    }
  };

  const seal = async (group: ShareGroup, recipient: AccountRecipient, identity: PageIdentity, outcome: Extract<ContactOutcome, { outcome: 'ready' }>, document: CoreJsonValue) => {
    const { contact } = outcome;
    if (contact.devices.length === 0) {
      Object.assign(recipient, { status: 'failed', error: 'Their account has no device to receive it' });
      return false;
    }
    const context: PageContext = {
      v: 1,
      shareId: newPageShareId(),
      kind: group.kind,
      wantsAnswer: group.expectAnswer,
      deadline: recipient.expiresAt ?? group.expiresAt,
      from: { accountId: identity.credential.accountId, root: identity.root, deviceId: identity.deviceId, name: (ownName(identity.credential.accountId) ?? '').slice(0, MAX_SENDER_NAME_LENGTH) },
      to: { accountId: contact.accountId, root: contact.root, headDigest: contact.head.digest },
    };
    const contextBytes = encodePageContext(context);
    const ctx = await pageContextDigest(contextBytes);
    const pageKey = newPageKey();
    const blob = await sealPageDocument(pageKey, ctx, document);
    const wraps: Record<string, string> = {};
    for (const device of contact.devices) {
      wraps[device.id] = toBase64Url(await wrapPageKey({ pageKey, context, ctx, incarnation: contact.incarnation, deviceId: device.id, encPub: fromBase64Url(device.encPub) }));
    }
    const manifest = await pageManifestMessage(ctx, blob);
    const signature = await identity.keys.sign(manifest);
    await sealed.saveSealed(group.id, recipient.recipientId, blob);
    Object.assign(recipient.account, {
      contactAccountId: contact.accountId,
      shareId: context.shareId,
      pageKey: toBase64Url(pageKey),
      context: toBase64Url(contextBytes),
      manifest: toBase64Url(manifest),
      wrappedDeviceIds: Object.keys(wraps),
      wraps,
      signature: toBase64Url(signature),
      posted: false,
      attempted: true,
      sealedOnDisk: true,
      contactState: outcome.stored.confirmed ? 'confirmed' : 'unconfirmed',
      confirm: null,
    });
    return true;
  };

  const publish = async (group: ShareGroup, recipient: AccountRecipient, identity: PageIdentity) => {
    const { account } = recipient;
    const blob = await sealed.readSealed(group.id, recipient.recipientId);
    if (!account.shareId || !account.context || !account.signature || !account.contactAccountId || !blob) {
      resetShare(recipient);
      Object.assign(recipient, { status: 'failed', error: 'The sealed page was lost before it reached the relay; send it again' });
      return;
    }
    const contextBytes = fromBase64Url(account.context);
    await client.send(identity.credential, {
      shareId: account.shareId,
      recipientAccountId: account.contactAccountId,
      kind: group.kind,
      wantsAnswer: group.expectAnswer,
      expiresAt: parsePageContext(contextBytes).deadline,
      document: blob,
      wraps: account.wraps,
      manifest: { context: contextBytes, digest: await pageContextDigest(contextBytes), signature: fromBase64Url(account.signature), deviceId: identity.deviceId },
    });
    account.posted = true;
    Object.assign(recipient, { status: 'open', error: null, reached: true });
  };

  const settleSealed = async (group: ShareGroup) => {
    for (const recipient of group.recipients) {
      if (!isAccountRecipient(recipient) || !recipient.account.sealedOnDisk || (recipient.account.shareId && !recipient.account.posted)) continue;
      await sealed.removeSealed(group.id, recipient.recipientId).catch(() => undefined);
      recipient.account.sealedOnDisk = false;
    }
  };

  const upload = async (group: ShareGroup, recipient: ShareRecipient, document: CoreJsonValue, save: () => Promise<void>) => {
    if (!isAccountRecipient(recipient)) return;
    try {
      const identity = await requireIdentity(recipient.account);
      client.relayOf(identity.credential);
      recipient.account.ownAccountId = identity.credential.accountId;
      if (!recipient.account.shareId || recipient.account.posted) {
        const outcome = await resolveByEmail(contacts, client, identity.credential, recipient.email);
        if (outcome.outcome !== 'ready') {
          holdFor(recipient, outcome);
          return;
        }
        if (!await seal(group, recipient, identity, outcome, document)) return;
        await save();
      }
      await publish(group, recipient, identity);
    } catch (error) {
      logger.warn(`[share-pages] account upload for ${group.id}/${recipient.recipientId} failed:`, controlErrorFields(error)?.message ?? error);
      Object.assign(recipient, { status: 'failed', error: `Could not send: ${controlErrorFields(error)?.message ?? 'unknown error'}` });
    }
  };

  const choose = async (recipient: ShareRecipient, { action, accountId, root }: ContactChoice) => {
    if (!isAccountRecipient(recipient)) throw new OpenChamberControlError('This person gets a link, not a page in their account', 409);
    const identity = await requireIdentity(recipient.account);
    const own = identity.credential.accountId;
    if (recipient.status !== 'confirm') {
      const sealedFor = sealedContactOf(recipient);
      const pinned = sealedFor ? await contacts.get(own, sealedFor.accountId) : null;
      if (action !== 'compared' || !sealedFor || !pinned) throw new OpenChamberControlError('Nothing waits for that choice', 409);
      if (sealedFor.accountId !== accountId || sealedFor.root !== root || pinned.accountId !== accountId || pinned.root !== root) throw safetyCodeChanged();
      await contacts.markConfirmed(own, pinned.accountId, pinned.root);
      recipient.account.contactState = 'confirmed';
      return false;
    }
    const shown = recipient.account.confirm;
    if (!shown || shown.accountId !== accountId || shown.root !== root) throw safetyCodeChanged();
    if (shown.reason === 'keys-changed' && action === 'send-anyway') {
      throw new OpenChamberControlError('Their keys changed: compare the new safety code with them first', 409, { code: 'compare_required' });
    }
    const outcome = await resolveByEmail(contacts, client, identity.credential, recipient.email);
    if (outcome.outcome === 'no-account' || outcome.outcome === 'refused') {
      holdFor(recipient, outcome);
      return false;
    }
    if (outcome.contact.accountId !== accountId || outcome.contact.root !== root) {
      if (outcome.outcome !== 'ready') holdFor(recipient, outcome);
      throw safetyCodeChanged();
    }
    if (outcome.outcome === 'ready') {
      if (action === 'compared') await contacts.markConfirmed(own, accountId, root);
    } else {
      await contacts.pin(own, outcome.contact, {
        email: recipient.email,
        label: recipient.label,
        name: outcome.name,
        confirmed: action === 'compared',
        emailOwner: outcome.outcome === 'keys-changed' ? outcome.stored.accountId : null,
        replaces: outcome.outcome === 'keys-changed' ? outcome.stored.root : null,
      });
    }
    recipient.account.ownAccountId = own;
    Object.assign(recipient, { status: 'preparing', error: null });
    return true;
  };

  const verifyAnswer = async (keys: ShareKeys, state: AccountShareState & { answer: NonNullable<AccountShareState['answer']> }): Promise<Verdict> => {
    const signed = state.answer;
    const identity = await requireIdentity({ ...emptyAccountFields(), ownAccountId: keys.ownAccountId });
    const outcome = await resolveByAccount(contacts, client, identity.credential, keys.contactAccountId);
    if (outcome.outcome !== 'ready') throw new Error(`Their keys could not be checked (${outcome.outcome}); the answer waits on the relay`);
    const ctx = await pageContextDigest(fromBase64Url(keys.context));
    try {
      if (parsePageContext(fromBase64Url(keys.context)).to.root !== outcome.contact.root) return { refused: 'another root' };
      const device = assertContactDevice(outcome.contact, signed.deviceId, keys.wrappedDeviceIds);
      await verifyPageAnswer(fromBase64Url(device.signPub), fromBase64Url(keys.manifest), signed.deviceId, signed.answer, signed.signature);
      const answer = await openPageAnswer(fromBase64Url(keys.pageKey), ctx, signed.deviceId, signed.answer);
      return { answer: { summary: answer.summary.trim().slice(0, MAX_ANSWER_SUMMARY_LENGTH), data: answer.data, submittedAt: answer.submittedAt } };
    } catch (error) {
      return { refused: error instanceof Error ? error.message : 'unreadable' };
    }
  };

  const recordAnswer = (recipient: ShareRecipient, keys: ShareKeys, answer: NonNullable<ShareRecipient['answer']>, answeredAt: number | null) => {
    Object.assign(recipient, {
      status: 'answered',
      answeredAt: answeredAt ?? now(),
      answer: { ...answer, via: 'account', contact: keys.contactState },
      delivery: { messageId: createMessageId(now()), delivered: false },
      error: null,
    });
  };

  const keysOf = (account: AccountFields): ShareKeys | null => (
    account.ownAccountId && account.contactAccountId && account.shareId && account.pageKey && account.context && account.manifest
      ? { ownAccountId: account.ownAccountId, contactAccountId: account.contactAccountId, shareId: account.shareId, pageKey: account.pageKey, context: account.context, manifest: account.manifest, wrappedDeviceIds: account.wrappedDeviceIds, contactState: account.contactState }
      : null
  );

  const acceptAnswer = async (recipient: AccountRecipient, state: AccountShareState & { answer: NonNullable<AccountShareState['answer']> }) => {
    const keys = keysOf(recipient.account);
    if (!keys) throw new Error('The share is missing its keys');
    const verdict = await verifyAnswer(keys, state);
    if ('answer' in verdict) {
      recordAnswer(recipient, keys, verdict.answer, state.answeredAt);
      return;
    }
    logger.warn(`[share-pages] dropped an answer to ${state.shareId}: ${verdict.refused}`);
    Object.assign(recipient, { status: 'failed', error: 'An answer arrived that did not verify as theirs; it was dropped' });
  };

  const merge = async (group: ShareGroup, recipient: ShareRecipient, state: AccountShareState) => {
    if (!isAccountRecipient(recipient)) return;
    if (!recipient.account.posted) {
      if (state.status === 'missing') {
        if (now() >= (recipient.expiresAt ?? group.expiresAt)) recipient.account.attempted = false;
        return;
      }
      recipient.account.posted = true;
      recipient.reached = true;
      recipient.error = null;
    }
    if (state.status === 'answered' && state.answer) {
      await acceptAnswer(recipient, { ...state, answer: state.answer });
      return;
    }
    switch (state.status) {
      case 'open':
      case 'expired':
      case 'cancelled':
        recipient.status = state.status;
        break;
      case 'missing':
        if (now() >= (recipient.expiresAt ?? group.expiresAt)) recipient.status = 'expired';
        else Object.assign(recipient, { status: 'failed', relayClosed: true, error: 'The relay no longer has this page' });
        break;
      case 'answered':
        Object.assign(recipient, { status: 'answered', answeredAt: state.answeredAt ?? now(), error: 'The relay no longer holds the answer' });
        break;
      default:
        break;
    }
  };

  const states = async (entries: { recipient: ShareRecipient }[]) => {
    const byOwner = new Map<string, string[]>();
    for (const { recipient } of entries) {
      const own = recipient.account?.ownAccountId;
      const shareId = accountShareIdOf(recipient);
      if (!own || !shareId) continue;
      byOwner.set(own, [...(byOwner.get(own) ?? []), shareId]);
    }
    const result = new Map<string, AccountShareState>();
    for (const [own, ids] of byOwner) {
      if (isEnterpriseMode()) break;
      const identity = await identityFor(own);
      if (!identity) continue;
      try {
        for (const state of await client.states(identity.credential, ids)) result.set(state.shareId, state);
      } catch (error) {
        logger.warn('[share-pages] reading account share states failed:', controlErrorFields(error)?.message ?? error);
      }
    }
    return result;
  };

  const close = async (recipient: ShareRecipient) => {
    const shareId = isAccountRecipient(recipient) && recipient.account.posted ? recipient.account.shareId : null;
    if (!isAccountRecipient(recipient) || !shareId) return null;
    const identity = await requireIdentity(recipient.account);
    return client.close(identity.credential, shareId);
  };

  const keepClosed = async (group: ShareGroup, recipient: ShareRecipient, closed: AccountShareState | null) => {
    recipient.relayClosed = true;
    if (closed?.status === 'answered' && closed.answer && !recipient.answer && recipient.status !== 'failed' && recipient.status !== 'answered') {
      await merge(group, recipient, closed);
    }
  };

  const withdraw = async (group: ShareGroup, recipient: ShareRecipient, commit: Commit) => {
    const shareId = accountShareIdOf(recipient);
    if (!isAccountRecipient(recipient) || !shareId || recipient.relayClosed) return;
    const identity = await requireIdentity(recipient.account);
    const result = await client.closeIfUnanswered(identity.credential, shareId).catch((error) => {
      if (controlErrorFields(error)?.status === 404) return null;
      throw new OpenChamberControlError(`Could not reach the relay: ${controlErrorFields(error)?.message ?? 'unknown error'}`, 502);
    });
    if (!result) {
      const keys = isMaybePosted(recipient) ? keysOf(recipient.account) : null;
      if (keys) recipient.withdrawing = [...(recipient.withdrawing ?? []), { ...keys, deadline: parsePageContext(fromBase64Url(keys.context)).deadline }];
      recipient.relayClosed = true;
      return;
    }
    if (!result.answered) {
      recipient.relayClosed = true;
      return;
    }
    const answered = result.answered;
    await commit(() => merge(group, recipient, answered));
    if (recipient.status === 'answered') throw new OpenChamberControlError('They answered before the page was withdrawn', 409);
    throw new OpenChamberControlError(recipient.error ?? 'An answer arrived before the page was withdrawn', 409);
  };

  const sweepOne = async (recipient: ShareRecipient, entry: Withdrawing, commit: Commit) => {
    const identity = await requireIdentity({ ...emptyAccountFields(), ownAccountId: entry.ownAccountId });
    const drop = () => commit(async () => {
      recipient.withdrawing = (recipient.withdrawing ?? []).filter((other) => other.shareId !== entry.shareId);
    });
    const [state] = await client.states(identity.credential, [entry.shareId]);
    if (!state || state.status === 'missing') {
      if (now() >= entry.deadline) await drop();
      return;
    }
    let answered = state.status === 'answered' && state.answer ? state : null;
    if (state.status === 'open') {
      const result = await client.closeIfUnanswered(identity.credential, entry.shareId);
      if (!result.answered) {
        await drop();
        return;
      }
      answered = result.answered;
    }
    if (!answered?.answer) {
      await drop();
      return;
    }
    const verdict = await verifyAnswer(entry, { ...answered, answer: answered.answer });
    await commit(async () => {
      if ('answer' in verdict && !recipient.answer) recordAnswer(recipient, entry, verdict.answer, answered.answeredAt);
      else if ('refused' in verdict) logger.warn(`[share-pages] dropped an answer to withdrawn ${entry.shareId}: ${verdict.refused}`);
      recipient.withdrawing = (recipient.withdrawing ?? []).filter((other) => other.shareId !== entry.shareId);
    });
    await client.close(identity.credential, entry.shareId).catch(() => null);
  };

  const sweepWithdrawing = async (recipient: ShareRecipient, commit: Commit) => {
    if (isEnterpriseMode()) return;
    for (const entry of [...(recipient.withdrawing ?? [])]) {
      await sweepOne(recipient, entry, commit).catch((error) => {
        logger.warn(`[share-pages] checking withdrawn share ${entry.shareId} failed:`, controlErrorFields(error)?.message ?? error);
      });
    }
  };

  const resetShare = (recipient: ShareRecipient) => {
    if (!isAccountRecipient(recipient)) return;
    Object.assign(recipient.account, { shareId: null, pageKey: null, context: null, manifest: null, wrappedDeviceIds: [], wraps: {}, signature: null, posted: false, attempted: false, confirm: null });
  };

  const discard = async (group: ShareGroup, recipient: ShareRecipient) => {
    if (!isAccountRecipient(recipient)) return;
    await sealed.removeSealed(group.id, recipient.recipientId).catch(() => undefined);
    resetShare(recipient);
    recipient.account.sealedOnDisk = false;
  };

  const codes = new Map<string, string>();
  const contactCodeOf = async (recipient: ShareRecipient): Promise<ContactCodeView | null> => {
    const sealedFor = sealedContactOf(recipient);
    if (!sealedFor || !isAccountRecipient(recipient)) return null;
    const code = codes.get(sealedFor.root) ?? await safetyCode(sealedFor.root);
    codes.set(sealedFor.root, code);
    if (isEnterpriseMode()) return { ...sealedFor, safetyCode: code, status: 'blocked' };
    const own = recipient.account.ownAccountId;
    const pinned = own ? await contacts.get(own, sealedFor.accountId).catch(() => null) : null;
    return { ...sealedFor, safetyCode: code, status: pinned?.root === sealedFor.root ? 'current' : 'superseded' };
  };

  return { available: () => !isEnterpriseMode(), contactCodeOf, upload, choose, merge, states, close, keepClosed, withdraw, discard, settleSealed, sweepWithdrawing };
};

export type AccountSender = ReturnType<typeof createAccountSender>;
