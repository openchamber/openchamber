import { accountsEnabled } from '../openchamber-account/endpoint.js';
import { createMessageId } from '../dispatch-results/runtime.js';
import { OpenChamberControlError, controlErrorFields } from '../openchamber-control/error.js';
import type { Request } from '../shared/http-contracts.js';
import type { SyntheticMessage } from '../workflows/contracts.js';
import type { JsonValue } from './contracts.js';
import type { createSharePageStore, ShareGroup } from './store.js';
import type { createShareRelayClient, ShareState } from './relay-client.js';
import type { AccountShareState } from './account-client.js';
import { accountEnterpriseRefusal } from './account-client.js';
import { accountShareIdOf, accountViewOf, emptyAccountFields, isAccountRecipient, isMaybePosted, type AccountSender } from './account-send.js';
import { buildShareAnswerText, readAnswer } from './answer-message.js';
import { parseShareRequest, SHARE_MAX_MESSAGE_LENGTH, type ShareRequest } from './share-input.js';
import { authoredSource, documentOf, readDocumentSource, type ShareDocumentInput } from './group-document.js';
import { shareToolSnapshot } from './tool-result.js';

import { isString } from '../shared/guards.js';
import {
  ANSWER_AAD,
  DOCUMENT_AAD,
  SEAL_OVERHEAD_BYTES,
  deriveShareKeys,
  fromBase64Url,
  generateLinkKey,
  generatePin,
  openJson,
  sealJson,
  toBase64Url,
} from './crypto.js';
import { shareDeadline } from './expiry.js';
import { shareGroupId } from './store.js';

const SHARE_ANSWER_SOURCE = 'openchamber-share-answer';

const MAX_SEALED_BYTES = 32 * 1024 * 1024;
const MIN_REMAINING_MS = 5 * 60_000;
const POLL_INTERVAL_MS = 60_000;
const HEARTBEAT_MS = 15_000;
const WAKE_GAP_MS = 45_000;
const DELIVERY_ATTEMPTS = 4;
const DELIVERY_BASE_DELAY_MS = 2_000;
const RELAY_FORGETS_AFTER_MS = 8 * 24 * 60 * 60_000;

const ENTERPRISE_ERROR = 'Sharing pages is not available in enterprise mode without a relay the policy allows.';
export class SharingOffError extends OpenChamberControlError {
  readonly sent: boolean;

  constructor(sent: boolean) {
    super(ENTERPRISE_ERROR, 403, { code: 'enterprise_mode' });
    this.sent = sent;
  }
}

const enterpriseRefusal = () => new SharingOffError(false);
const groupWasSent = (group: ShareGroup) => group.recipients.some((recipient) => recipient.reached ?? (Boolean(recipient.url) || (isAccountRecipient(recipient) && recipient.account.posted)));

const LIVE_STATUSES = new Set(['open', 'locked']);
const WAITING_STATUSES = new Set(['draft', 'preparing', 'confirm', 'no-account', 'open', 'locked', 'failed']);
const CONTACT_ACTIONS = new Set(['send-anyway', 'compared', 'use-link']);
const EXPIRED_LISTED_MS = 7 * 24 * 60 * 60_000;

type ShareRecipient = ShareGroup['recipients'][number];

const deadlineOf = (group: ShareGroup, recipient: ShareRecipient) => recipient.expiresAt ?? group.expiresAt;
const sentAtOf = (group: ShareGroup, recipient: ShareRecipient) => recipient.sentAt ?? group.createdAt;

export interface ContactChoiceInput {
  action?: unknown;
  accountId?: unknown;
  root?: unknown;
}

export interface MessageDraftInput {
  message?: unknown;
}

export interface SharePagesOptions {
  crypto: typeof import('node:crypto');
  store: ReturnType<typeof createSharePageStore>;
  relay: ReturnType<typeof createShareRelayClient>;
  postSynthetic: (sessionId: string, message: SyntheticMessage) => Promise<void>;
  onAnswerDelivered?: (answer: { sessionId: string; label: string; title: string; summary: string }) => void;
  broadcast?: (event: { type: 'openchamber:share-page'; properties: { sessionId: string; callId: string } }) => void;
  isAvailable: () => boolean;
  isRelayBaseAllowed: (base: string) => boolean;
  resolveRelayBase: () => Promise<string>;
  accounts?: AccountSender | null;
  now?: () => number;
  sleep?: (duration: number) => Promise<void>;
  setIntervalImpl?: typeof setInterval;
  clearIntervalImpl?: typeof clearInterval;
  logger?: Pick<Console, 'warn'>;
}

export interface CreateShareGroupInput {
  sessionId: string | null | undefined;
  callId: string | null | undefined;
  title: string;
  share: ShareRequest;
}

const shareOf = (recipient: ShareRecipient) => recipient.shareId ?? accountShareIdOf(recipient);

const isClosable = (recipient: ShareRecipient) => Boolean(shareOf(recipient)) && !recipient.relayClosed && !isMaybePosted(recipient) && (
  recipient.delivery?.delivered === true
  || recipient.status === 'failed'
  || (recipient.status === 'answered' && !recipient.answer)
);

const needsWork = (recipient: ShareRecipient) => (
  (Boolean(shareOf(recipient)) && LIVE_STATUSES.has(recipient.status))
  || isMaybePosted(recipient)
  || Boolean(recipient.withdrawing?.length)
  || (recipient.delivery !== null && !recipient.delivery.delivered)
  || isClosable(recipient)
);

const isCreatedShare = (value: unknown): value is { id: string; url: string } => {
  const fields: { id?: unknown; url?: unknown } | undefined = value == null ? undefined : Object(value);
  return isString(fields?.id) && isString(fields?.url);
};

export const createSharePagesRuntime = ({
  crypto,
  store,
  relay,
  postSynthetic,
  onAnswerDelivered = () => {},
  broadcast = () => {},
  isAvailable,
  isRelayBaseAllowed,
  resolveRelayBase,
  accounts = null,
  now = Date.now,
  sleep = (duration) => new Promise((resolve) => setTimeout(resolve, duration)),
  setIntervalImpl = setInterval,
  clearIntervalImpl = clearInterval,
  logger = console,
}: SharePagesOptions) => {
  const locks = new Map<string, Promise<unknown>>();
  const withLock = <Result>(groupId: string, task: () => Promise<Result>) => {
    const previous = locks.get(groupId) ?? Promise.resolve();
    const run = previous.then(task);
    const settled = run.catch(() => undefined);
    locks.set(groupId, settled);
    void settled.then(() => {
      if (locks.get(groupId) === settled) locks.delete(groupId);
    });
    return run;
  };

  const announce = (group: ShareGroup) => {
    try {
      broadcast({ type: 'openchamber:share-page', properties: { sessionId: group.sessionId, callId: group.callId } });
    } catch (error) {
      logger.warn('[share-pages] broadcast failed:', controlErrorFields(error)?.message ?? error);
    }
  };

  const persist = async (group: ShareGroup) => {
    if (group.recipients.some(needsWork)) ensureHeartbeat();
    await store.save(group);
    await accounts?.settleSealed(group);
    announce(group);
  };

  const linkOf = (recipient: ShareRecipient) => ({
    link: recipient.url ? `${recipient.url}#${recipient.linkKey}` : null,
    pin: recipient.shareId ? recipient.pin : null,
  });

  const contactCodes = async (recipients: ShareRecipient[]) => {
    const codes = new Map<string, Awaited<ReturnType<AccountSender['contactCodeOf']>>>();
    for (const recipient of recipients) codes.set(recipient.recipientId, accounts ? await accounts.contactCodeOf(recipient) : null);
    return codes;
  };

  const viewOf = async (group: ShareGroup) => viewWith(group, await contactCodes(group.recipients));

  const viewWith = (group: ShareGroup, codes: Awaited<ReturnType<typeof contactCodes>>) => ({
    title: group.title,
    kind: group.kind,
    expectAnswer: group.expectAnswer,
    summary: group.summary,
    expiresAt: group.expiresAt,
    documentState: group.documentState,
    message: group.message ?? null,
    plan: group.plan ?? null,
    recipients: group.recipients.map((recipient) => ({
      recipientId: recipient.recipientId,
      label: recipient.label,
      ...accountViewOf(recipient, codes.get(recipient.recipientId) ?? null),
      status: recipient.status,
      ...linkOf(recipient),
      expiresAt: deadlineOf(group, recipient),
      opens: recipient.opens,
      answeredAt: recipient.answeredAt,
      answerSummary: recipient.answer ? recipient.answer.summary : null,
      error: recipient.error,
    })),
  });

  const isWaiting = (group: ShareGroup, recipient: ShareRecipient) => {
    if (recipient.dismissed) return false;
    if (!group.expectAnswer) return recipient.status === 'confirm' || recipient.status === 'no-account';
    if (WAITING_STATUSES.has(recipient.status)) return true;
    return recipient.status === 'expired' && now() < deadlineOf(group, recipient) + EXPIRED_LISTED_MS;
  };

  const listWaiting = async () => {
    if (!isAvailable()) throw enterpriseRefusal();
    const pages = [];
    for (const group of (await store.list()).filter((entry) => isRelayBaseAllowed(entry.relayBase))) {
      const waiting = group.recipients.filter((recipient) => isWaiting(group, recipient));
      if (waiting.length === 0) continue;
      const codes = await contactCodes(waiting);
      pages.push({
        sessionId: group.sessionId,
        callId: group.callId,
        title: group.title,
        documentReady: group.documentState === 'ready',
        recipients: waiting.map((recipient) => ({
          recipientId: recipient.recipientId,
          label: recipient.label,
          ...accountViewOf(recipient, codes.get(recipient.recipientId) ?? null),
          status: recipient.status,
          ...linkOf(recipient),
          sentAt: sentAtOf(group, recipient),
          expiresAt: deadlineOf(group, recipient),
          opens: recipient.opens,
          error: recipient.error,
        })),
      });
    }
    return { pages: pages.sort((left, right) => latestSend(right) - latestSend(left)) };
  };

  const latestSend = (page: { recipients: { sentAt: number }[] }) => Math.max(...page.recipients.map((recipient) => recipient.sentAt));

  const findGroup = async (sessionId: Request['params'][string] | undefined, callId: Request['params'][string] | undefined) => {
    if (!isString(sessionId) || !isString(callId) || !sessionId || !callId) {
      throw new OpenChamberControlError('sessionId and callId are required', 400);
    }
    const group = await store.get(shareGroupId(crypto, sessionId, callId));
    const found = group && group.sessionId === sessionId && group.callId === callId ? group : null;
    if (!isAvailable()) throw new SharingOffError(found ? groupWasSent(found) : false);
    if (!found) throw new OpenChamberControlError('No shared page for this call', 404);
    if (!isRelayBaseAllowed(found.relayBase)) throw new SharingOffError(groupWasSent(found));
    return found;
  };

  const createGroup = async ({ sessionId, callId, title, share }: CreateShareGroupInput) => {
    if (!isAvailable()) throw enterpriseRefusal();
    if (!sessionId || !callId) {
      throw new OpenChamberControlError('This connection cannot share pages; show the page without share', 400);
    }
    const id = shareGroupId(crypto, sessionId, callId);
    const existing = await store.get(id);
    if (existing) return shareToolSnapshot(existing);
    if (share.recipients.some(({ email }) => email)) {
      if (!accounts || !accountsEnabled()) throw new OpenChamberControlError('Sending pages to people\'s accounts is not available on this server; name them without an email', 503);
      if (!accounts.available()) throw accountEnterpriseRefusal();
    }
    const createdAt = now();
    const group: ShareGroup = {
      version: 1,
      id,
      sessionId,
      callId,
      title,
      kind: share.plan ? 'plan' : share.message !== null ? 'message' : share.expectAnswer ? 'questionnaire' : 'page',
      expectAnswer: share.expectAnswer,
      summary: share.summary,
      createdAt,
      expiresAt: shareDeadline(createdAt, share.expiresInHours),
      relayBase: await resolveRelayBase(),
      documentState: 'preparing',
      message: share.message,
      plan: share.plan,
      recipients: share.recipients.map(({ label }, index) => ({
        recipientId: `r${index + 1}`,
        label,
        pin: generatePin(),
        linkKey: toBase64Url(generateLinkKey()),
        shareId: null,
        url: null,
        status: share.message !== null ? 'draft' : 'preparing',
        opens: [],
        answeredAt: null,
        answer: null,
        delivery: null,
        relayClosed: false,
        error: null,
      })),
    };
    share.recipients.forEach(({ email }, index) => {
      const recipient = group.recipients[index];
      if (email && recipient) Object.assign(recipient, { via: 'account', email, account: emptyAccountFields() });
    });
    try {
      await persist(group);
    } catch (error) {
      logger.warn(`[share-pages] could not save group ${id}:`, controlErrorFields(error)?.message ?? error);
      throw new OpenChamberControlError('Could not save the shared page', 500);
    }
    return shareToolSnapshot(group);
  };

  const getGroup = async (sessionId: string | undefined, callId: string | undefined) => viewOf(await findGroup(sessionId, callId));

  const preview = async (sessionId: string | undefined, callId: string | undefined) => {
    const group = await findGroup(sessionId, callId);
    const html = await store.readDocument(group.id);
    if (html === null) throw new OpenChamberControlError('The page has not been prepared yet', 404);
    return { html };
  };

  const uploadOne = async (group: ShareGroup, recipient: ShareRecipient, document: JsonValue) => {
    if (isAccountRecipient(recipient)) {
      if (accounts) await accounts.upload(group, recipient, document, () => persist(group));
      else Object.assign(recipient, { status: 'failed', error: 'This server cannot send pages to people\'s accounts' });
      return;
    }
    try {
      const keys = await deriveShareKeys(fromBase64Url(recipient.linkKey), recipient.pin);
      const blob = await sealJson(keys.encKey, document, DOCUMENT_AAD);
      const created = await relay.create(group.relayBase, blob, {
        kind: group.expectAnswer ? 'questionnaire' : 'page',
        wantsAnswer: group.expectAnswer,
        expiresAt: deadlineOf(group, recipient),
        authHash: keys.authHash,
      });
      if (!isCreatedShare(created)) throw new Error('The relay answered without a share id');
      Object.assign(recipient, { shareId: created.id, url: created.url, status: 'open', error: null, reached: true });
    } catch (error) {
      logger.warn(`[share-pages] upload for ${group.id}/${recipient.recipientId} failed:`, controlErrorFields(error)?.message ?? error);
      Object.assign(recipient, { status: 'failed', error: `Could not upload: ${controlErrorFields(error)?.message ?? 'unknown error'}` });
    }
  };

  const uploadDocument = async (sessionId: string | undefined, callId: string | undefined, input: ShareDocumentInput = {}) => {
    const group = await findGroup(sessionId, callId);
    return withLock(group.id, () => uploadPending(group, input, ['preparing', 'failed']));
  };

  const uploadPending = async (group: ShareGroup, input: ShareDocumentInput, statuses: ShareRecipient['status'][]) => {
    const waiting = group.recipients.filter((recipient) => !recipient.shareId && statuses.includes(recipient.status));
    if (waiting.length === 0 && group.recipients.some((recipient) => recipient.status === 'draft')) {
      throw new OpenChamberControlError('The message is still a draft; it goes out when the user sends it from the card', 409);
    }
    if (waiting.length === 0) throw new OpenChamberControlError('Every recipient already has this page', 409);
    const late = waiting.filter((recipient) => now() > deadlineOf(group, recipient) - MIN_REMAINING_MS);
    const pending = waiting.filter((recipient) => !late.includes(recipient));
    if (late.length > 0) {
      for (const recipient of late) Object.assign(recipient, { status: 'expired', error: null });
      await persist(group);
    }
    if (pending.length === 0) throw new OpenChamberControlError('The share expired before its page was uploaded', 409);
    let html = group.documentState === 'ready' ? await store.readDocument(group.id) : null;
    const firstDocument = html === null;
    if (html === null) {
      html = isString(input.html) ? input.html : '';
      if (!html.trim()) throw new OpenChamberControlError('html is required', 400);
    }
    const title = (firstDocument && isString(input.title) && input.title.trim()) || group.title;
    if (firstDocument) group.documentSource = authoredSource(group, title) ?? readDocumentSource(input.source);
    const document = documentOf(group, title, html);
    if (Buffer.byteLength(JSON.stringify(document)) + SEAL_OVERHEAD_BYTES > MAX_SEALED_BYTES) {
      throw new OpenChamberControlError('The page is larger than the 32 MB a shared page can be', 413);
    }
    if (firstDocument) {
      await store.saveDocument(group.id, html);
      Object.assign(group, { title, documentState: 'ready' });
      await persist(group);
    }
    for (const recipient of pending) {
      await uploadOne(group, recipient, document);
      await persist(group);
    }
    return viewOf(group);
  };

  const applyState = async (group: ShareGroup, recipient: ShareRecipient, state: ShareState | AccountShareState) => {
    if (!LIVE_STATUSES.has(recipient.status) && !isMaybePosted(recipient)) return;
    await commit(group, recipient, async () => {
      if ('shareId' in state) await accounts?.merge(group, recipient, state);
      else await mergeState(group, recipient, state);
    });
  };

  const commit = async (group: ShareGroup, recipient: ShareRecipient, mutate: () => Promise<void>) => {
    const before = structuredClone(recipient);
    try {
      await mutate();
    } catch (error) {
      Object.assign(recipient, before);
      throw error;
    }
    if (JSON.stringify(recipient) === JSON.stringify(before)) return;
    try {
      await persist(group);
    } catch (error) {
      Object.assign(recipient, before);
      if (needsWork(recipient)) ensureHeartbeat();
      throw error;
    }
  };

  const recordAnswer = async (recipient: ShareRecipient, ciphertext: string, answeredAt: number | null | undefined) => {
    recipient.answeredAt = answeredAt ?? now();
    try {
      const keys = await deriveShareKeys(fromBase64Url(recipient.linkKey), recipient.pin);
      recipient.answer = readAnswer(await openJson(keys.encKey, fromBase64Url(ciphertext), ANSWER_AAD));
      recipient.status = 'answered';
      recipient.error = null;
      recipient.delivery = { messageId: createMessageId(now()), delivered: false };
    } catch {
      Object.assign(recipient, { status: 'failed', error: 'The answer could not be decrypted' });
    }
  };

  const mergeState = async (group: ShareGroup, recipient: ShareRecipient, state: ShareState) => {
    if (state.opens) recipient.opens = state.opens;
    switch (state.status) {
      case 'open':
      case 'locked':
        recipient.status = state.status;
        break;
      case 'expired':
        recipient.status = 'expired';
        break;
      case 'cancelled':
        Object.assign(recipient, { status: 'cancelled', relayClosed: state.closed === true });
        break;
      case 'missing':
        if (now() >= deadlineOf(group, recipient)) recipient.status = 'expired';
        else Object.assign(recipient, { status: 'failed', relayClosed: true, error: 'The relay no longer has this link' });
        break;
      case 'answered':
        if (state.answer) {
          await recordAnswer(recipient, state.answer, state.answeredAt);
        } else {
          Object.assign(recipient, { status: 'answered', answeredAt: state.answeredAt ?? now(), relayClosed: state.closed === true, error: 'The relay no longer holds the answer' });
        }
        break;
      default:
        break;
    }
  };

  const deliver = async (group: ShareGroup, recipient: ShareRecipient, delivery: NonNullable<ShareRecipient['delivery']>) => {
    const message = {
      id: delivery.messageId,
      text: buildShareAnswerText(group, recipient),
      description: `Answer from ${recipient.label}`,
      metadata: { source: SHARE_ANSWER_SOURCE, callId: group.callId, recipientId: recipient.recipientId, label: recipient.label, title: group.title },
      delivery: 'steer',
      resume: true,
    };
    for (let attempt = 1; attempt <= DELIVERY_ATTEMPTS; attempt += 1) {
      let admitted = false;
      try {
        await postSynthetic(group.sessionId, message);
        admitted = true;
      } catch (error) {
        if (controlErrorFields(error)?.status !== 409 && controlErrorFields(error)?.status !== 404) {
          logger.warn(`[share-pages] delivering an answer of ${group.id} failed:`, controlErrorFields(error)?.message ?? error);
          if (attempt < DELIVERY_ATTEMPTS) await sleep(DELIVERY_BASE_DELAY_MS * 2 ** (attempt - 1));
          continue;
        }
      }
      await withLock(group.id, async () => {
        delivery.delivered = true;
        await persist(group);
      });
      if (admitted) {
        if (recipient.answer === null) throw new TypeError("Cannot read properties of null (reading 'summary')");
        onAnswerDelivered({ sessionId: group.sessionId, label: recipient.label, title: group.title, summary: recipient.answer.summary });
      }
      return;
    }
  };

  const closeShare = async (group: ShareGroup, recipient: ShareRecipient) => {
    const shareId = shareOf(recipient);
    if (!shareId) return;
    let closed: ShareState | AccountShareState | null = null;
    try {
      closed = isAccountRecipient(recipient) ? await accounts?.close(recipient) ?? null : await relay.close(group.relayBase, shareId);
    } catch (error) {
      if (controlErrorFields(error)?.status !== 404) {
        logger.warn(`[share-pages] closing a share of ${group.id} failed:`, controlErrorFields(error)?.message ?? error);
        return;
      }
    }
    await withLock(group.id, async () => {
      if (shareOf(recipient) !== shareId) return;
      await commit(group, recipient, async () => {
        if (closed && 'shareId' in closed) await accounts?.keepClosed(group, recipient, closed);
        else await keepClosedAnswer(recipient, closed);
      });
    });
  };

  const keepClosedAnswer = async (recipient: ShareRecipient, closed: ShareState | null) => {
    recipient.relayClosed = true;
    if (closed?.answer && !recipient.answer && recipient.status !== 'failed') {
      await recordAnswer(recipient, closed.answer, closed.answeredAt);
    }
  };

  const pollOnce = async () => {
    lastPollAt = now();
    const groups = await store.list();
    const byBase = new Map<string, Map<string, { group: ShareGroup; recipient: ShareRecipient }>>();
    for (const group of groups) {
      for (const recipient of group.recipients) {
        if (!recipient.shareId || !LIVE_STATUSES.has(recipient.status)) continue;
        const entries = byBase.get(group.relayBase) ?? new Map();
        entries.set(recipient.shareId, { group, recipient });
        byBase.set(group.relayBase, entries);
      }
    }
    for (const [base, entries] of byBase) {
      if (!isRelayBaseAllowed(base)) continue;
      let states;
      try {
        states = await relay.states(base, [...entries.keys()]);
      } catch (error) {
        logger.warn('[share-pages] reading share states failed:', controlErrorFields(error)?.message ?? error);
        continue;
      }
      for (const state of states) {
        const entry = entries.get(state?.id);
        if (!entry) continue;
        await withLock(entry.group.id, async () => {
          if (entry.recipient.shareId === state.id) await applyState(entry.group, entry.recipient, state);
        }).catch((error) => {
          logger.warn(`[share-pages] could not record a share state of ${entry.group.id}:`, controlErrorFields(error)?.message ?? error);
        });
      }
    }
    await pollAccounts(groups);
    for (const group of groups) {
      const forgotten = (recipient: ShareRecipient) => LIVE_STATUSES.has(recipient.status) && now() > deadlineOf(group, recipient) + RELAY_FORGETS_AFTER_MS;
      if (group.recipients.some(forgotten)) {
        await withLock(group.id, async () => {
          for (const recipient of group.recipients) if (forgotten(recipient)) recipient.status = 'expired';
          await persist(group);
        }).catch(() => undefined);
      }
      for (const recipient of group.recipients) {
        if (recipient.delivery && !recipient.delivery.delivered) await deliver(group, recipient, recipient.delivery).catch(() => undefined);
        if (isClosable(recipient) && isRelayBaseAllowed(group.relayBase)) await closeShare(group, recipient).catch(() => undefined);
      }
    }
    await stopHeartbeatWhenIdle();
  };

  const pollAccounts = async (groups: ShareGroup[]) => {
    const entries = groups.flatMap((group) => group.recipients
      .filter((recipient) => accountShareIdOf(recipient) && (LIVE_STATUSES.has(recipient.status) || isMaybePosted(recipient)))
      .map((recipient) => ({ group, recipient, shareId: accountShareIdOf(recipient) })));
    if (!accounts) return;
    for (const group of groups) {
      for (const recipient of group.recipients) {
        if (!recipient.withdrawing?.length) continue;
        await withLock(group.id, () => accounts.sweepWithdrawing(recipient, (mutate) => commit(group, recipient, mutate))).catch(() => undefined);
      }
    }
    if (entries.length === 0) return;
    const states = await accounts.states(entries);
    for (const { group, recipient, shareId } of entries) {
      const state = shareId ? states.get(shareId) : undefined;
      if (!state) continue;
      await withLock(group.id, async () => {
        if (accountShareIdOf(recipient) === shareId) await applyState(group, recipient, state);
      }).catch((error) => {
        logger.warn(`[share-pages] could not record an account share state of ${group.id}:`, controlErrorFields(error)?.message ?? error);
      });
    }
  };

  let ticking: Promise<void> | null = null;
  let rerun = false;
  let lastPollAt = 0;
  const poll = () => {
    if (ticking) {
      rerun = true;
      return ticking;
    }
    ticking = (async () => {
      do {
        rerun = false;
        await pollOnce().catch((error) => logger.warn('[share-pages] poll failed:', controlErrorFields(error)?.message ?? error));
      } while (rerun);
    })().finally(() => { ticking = null; });
    return ticking;
  };

  const hasLiveWork = async () => (await store.list()).some((group) => group.recipients.some(needsWork));

  let heartbeat: ReturnType<NonNullable<SharePagesOptions['setIntervalImpl']>> | null = null;
  let liveRevision = 0;
  let lastBeatAt = 0;
  const stopHeartbeatWhenIdle = async () => {
    if (heartbeat === null) return false;
    const revision = liveRevision;
    const live = await hasLiveWork().catch(() => null);
    if (live === false && revision === liveRevision && heartbeat !== null) {
      clearIntervalImpl(heartbeat);
      heartbeat = null;
    }
    return live !== null && heartbeat !== null;
  };
  const beat = async () => {
    const at = now();
    const gap = at - lastBeatAt;
    lastBeatAt = at;
    if (!(await stopHeartbeatWhenIdle())) return;
    if (gap > WAKE_GAP_MS || at - lastPollAt >= POLL_INTERVAL_MS) await poll();
  };
  function ensureHeartbeat() {
    liveRevision += 1;
    if (heartbeat !== null) return;
    lastBeatAt = now();
    heartbeat = setIntervalImpl(beat, HEARTBEAT_MS);
    heartbeat.unref?.();
  }

  const findRecipient = async (sessionId: string | undefined, callId: string | undefined, recipientId: string | undefined) => {
    const group = await findGroup(sessionId, callId);
    const recipient = group.recipients.find((entry) => entry.recipientId === recipientId);
    if (!recipient) throw new OpenChamberControlError('No such recipient', 404);
    return { group, recipient };
  };

  const withdraw = async (group: ShareGroup, recipient: ShareRecipient) => {
    if (isAccountRecipient(recipient)) {
      await accounts?.withdraw(group, recipient, (mutate) => commit(group, recipient, mutate));
      return;
    }
    if (!recipient.shareId || recipient.relayClosed) return;
    if (!isRelayBaseAllowed(group.relayBase)) throw enterpriseRefusal();
    const [state] = await relay.states(group.relayBase, [recipient.shareId]).catch((error) => {
      throw new OpenChamberControlError(`Could not reach the relay: ${controlErrorFields(error)?.message ?? 'unknown error'}`, 502);
    });
    if (state?.status === 'answered') {
      await applyState(group, recipient, state);
      throw new OpenChamberControlError('They answered before the link was withdrawn', 409);
    }
    const closed = await relay.close(group.relayBase, recipient.shareId).catch((error) => {
      if (controlErrorFields(error)?.status === 404) return null;
      throw new OpenChamberControlError(`Could not reach the relay: ${controlErrorFields(error)?.message ?? 'unknown error'}`, 502);
    });
    if (closed?.status === 'answered') {
      await commit(group, recipient, async () => {
        await keepClosedAnswer(recipient, closed);
        if (!closed.answer) Object.assign(recipient, { status: 'answered', answeredAt: closed.answeredAt ?? now(), error: 'The relay no longer holds the answer' });
      });
      throw new OpenChamberControlError('They answered before the link was withdrawn', 409);
    }
  };

  const cancelRecipient = async (sessionId: string | undefined, callId: string | undefined, recipientId: string | undefined) => {
    const { group, recipient } = await findRecipient(sessionId, callId, recipientId);
    return withLock(group.id, async () => {
      if (recipient.status === 'cancelled') return viewOf(group);
      if (recipient.status === 'answered') throw new OpenChamberControlError('They already answered', 409);
      if (recipient.status === 'expired') throw new OpenChamberControlError('The link already expired', 409);
      await withdraw(group, recipient);
      await accounts?.discard(group, recipient);
      Object.assign(recipient, { status: 'cancelled', relayClosed: true, error: null });
      await persist(group);
      await stopHeartbeatWhenIdle();
      return viewOf(group);
    });
  };

  const dismissRecipient = async (sessionId: string | undefined, callId: string | undefined, recipientId: string | undefined) => {
    const { group, recipient } = await findRecipient(sessionId, callId, recipientId);
    return withLock(group.id, async () => {
      if (recipient.status !== 'expired') throw new OpenChamberControlError('Only an expired link can leave the waiting list', 409);
      recipient.dismissed = true;
      await persist(group);
      return viewOf(group);
    });
  };

  const resendRecipient = async (sessionId: string | undefined, callId: string | undefined, recipientId: string | undefined) => {
    const { group, recipient } = await findRecipient(sessionId, callId, recipientId);
    return withLock(group.id, async () => {
      if (recipient.status === 'answered') throw new OpenChamberControlError('They already answered', 409);
      if (recipient.status === 'cancelled') throw new OpenChamberControlError('The link was cancelled', 409);
      if (recipient.status === 'draft') throw new OpenChamberControlError('The message is still a draft', 409);
      if (group.documentState !== 'ready') throw new OpenChamberControlError('The page is still being prepared', 409);
      if (LIVE_STATUSES.has(recipient.status) || isAccountRecipient(recipient)) {
        await withdraw(group, recipient);
      } else if (recipient.shareId && !recipient.relayClosed && isRelayBaseAllowed(group.relayBase)) {
        await relay.close(group.relayBase, recipient.shareId).catch(() => null);
      }
      await accounts?.discard(group, recipient);
      const sentAt = now();
      Object.assign(recipient, {
        pin: generatePin(),
        linkKey: toBase64Url(generateLinkKey()),
        shareId: null,
        url: null,
        status: 'preparing',
        opens: [],
        answeredAt: null,
        answer: null,
        delivery: null,
        relayClosed: false,
        error: null,
        sentAt,
        expiresAt: shareDeadline(sentAt),
        dismissed: undefined,
      });
      await persist(group);
      return uploadPending(group, {}, ['preparing']);
    });
  };

  const handleShareState = async (shareId: ShareRecipient['shareId']) => {
    if (!isString(shareId)) return;
    const known = (await store.list()).some((group) => group.recipients.some((recipient) => shareOf(recipient) === shareId));
    if (known) await poll();
  };

  const chooseContact = async (sessionId: string | undefined, callId: string | undefined, recipientId: string | undefined, { action, accountId, root }: ContactChoiceInput = {}) => {
    if (!isString(action) || !CONTACT_ACTIONS.has(action)) throw new OpenChamberControlError('action must be send-anyway, compared or use-link', 400);
    const { group, recipient } = await findRecipient(sessionId, callId, recipientId);
    return withLock(group.id, async () => {
      if (!isAccountRecipient(recipient)) throw new OpenChamberControlError('This person gets a link, not a page in their account', 409);
      if (action === 'use-link') {
        if (!['draft', 'preparing', 'confirm', 'no-account', 'failed'].includes(recipient.status)) {
          throw new OpenChamberControlError('The page is already in their account; withdraw it first', 409);
        }
        await withdraw(group, recipient);
        await accounts?.discard(group, recipient);
        Object.assign(recipient, {
          via: 'link', account: null, status: recipient.status === 'draft' ? 'draft' : 'preparing', error: null,
          shareId: null, url: null, relayClosed: false, opens: [], answeredAt: null, answer: null, delivery: null,
        });
      } else {
        if (!accounts) throw new OpenChamberControlError('This server cannot send pages to people\'s accounts', 503);
        if (!isString(accountId) || !isString(root)) throw new OpenChamberControlError('accountId and root of the safety code the person saw are required', 400);
        const ready = await accounts.choose(recipient, { action: action === 'compared' ? 'compared' : 'send-anyway', accountId, root }).catch(async (error) => {
          await persist(group);
          throw error;
        });
        if (!ready) {
          await persist(group);
          return viewOf(group);
        }
      }
      await persist(group);
      return recipient.status === 'preparing' && group.documentState === 'ready' ? uploadPending(group, {}, ['preparing']) : viewOf(group);
    });
  };

  const sendMessage = async (sessionId: string | undefined, callId: string | undefined, { message }: MessageDraftInput = {}) => {
    const group = await findGroup(sessionId, callId);
    return withLock(group.id, async () => {
      const drafts = group.recipients.filter((recipient) => recipient.status === 'draft');
      if (group.kind !== 'message' || drafts.length === 0) throw new OpenChamberControlError('No draft waits to be sent', 409);
      if (message !== undefined) {
        const text = isString(message) ? message.trim() : '';
        if (!text) throw new OpenChamberControlError('message must be non-empty text', 400);
        if (text.length > SHARE_MAX_MESSAGE_LENGTH) throw new OpenChamberControlError(`message is ${text.length} characters; the limit is ${SHARE_MAX_MESSAGE_LENGTH}`, 400);
        group.message = text;
      }
      const sentAt = now();
      const expiresAt = Math.min(shareDeadline(sentAt), sentAt + (group.expiresAt - group.createdAt));
      for (const recipient of drafts) Object.assign(recipient, { status: 'preparing', sentAt, expiresAt });
      await persist(group);
      return viewOf(group);
    });
  };

  const start = async () => {
    await store.load();
    if (await hasLiveWork()) ensureHeartbeat();
    await resumeUploads();
    await poll();
  };

  const resumeUploads = async () => {
    for (const group of await store.list()) {
      if (group.documentState !== 'ready' || !isAvailable() || !isRelayBaseAllowed(group.relayBase)) continue;
      if (!group.recipients.some((recipient) => !recipient.shareId && recipient.status === 'preparing')) continue;
      await withLock(group.id, () => uploadPending(group, {}, ['preparing'])).catch((error) => {
        logger.warn(`[share-pages] resuming the uploads of ${group.id} failed:`, controlErrorFields(error)?.message ?? error);
      });
    }
  };

  return { isAvailable, parseRequest: parseShareRequest, createGroup, getGroup, listWaiting, uploadDocument, cancelRecipient, dismissRecipient, resendRecipient, chooseContact, sendMessage, preview, poll, handleShareState, start };
};
