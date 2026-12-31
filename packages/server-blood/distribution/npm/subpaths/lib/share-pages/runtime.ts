import { z } from 'zod';
import { binding } from '../../native.js';
import { SharingOffError } from '../../sharing-off.js';
import { shareId, sharePoll, test } from '../../share-poll.js';
import { OpenChamberControlError, controlErrorFields } from '../openchamber-control/error.js';
import { isString } from '../shared/guards.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import { accountDeliveryRefusal } from './account-client.js';
import { accountViewOf, emptyAccountFields, isAccountRecipient } from './account-send.js';
import { parseShareRequest, SHARE_MAX_MESSAGE_LENGTH } from './share-input.js';
import { authoredSource, documentOf, readDocumentSource } from './group-document.js';
import { shareToolSnapshot } from './tool-result.js';
import { DOCUMENT_AAD, SEAL_OVERHEAD_BYTES, deriveShareKeys, fromBase64Url, generateLinkKey, generatePin, sealJson, toBase64Url } from './crypto.js';
import { shareDeadline } from './expiry.js';
import { shareGroupId } from './store.js';
import { deadlineOf, linkOf, sentAtOf, sentPageSummary, viewOf } from './sent-view.js';
import type { JsonValue } from './contracts.js';
import type { ShareGroup as Group } from '../../../contracts/lib/share-pages/store.js';
import type { ShareDocumentInput } from '../../../contracts/lib/share-pages/group-document.js';
import type { AccountSender } from '../../../contracts/lib/share-pages/account-send.js';
import type { createSharePagesRuntime as Create, CreateShareGroupInput } from '../../../contracts/lib/share-pages/runtime.js';

export { SharingOffError };
type Row = Group['recipients'][number];
type Runtime = ReturnType<typeof Create>;
type Action = 'cancel' | 'dismiss' | 'resend' | 'contact';
type Delivery = Awaited<ReturnType<AccountSender['resolveRecipients']>>;
const check = binding<(action: Action, row: Row, group: Group) => string | null>('account.shareValidateAction');
const select = binding<(group: Group, retry: boolean, now: () => number) => { pending: Row[]; late: boolean; error?: string }>('account.sharePending');
const rows = binding<(share: CreateShareGroupInput['share'], delivery: Delivery | null, create: typeof fresh, fields: typeof emptyAccountFields) => Row[]>('account.shareRows');
const created = z.object({ id: z.string(), url: z.string() });
const reset = () => ({ shareId: null, url: null, status: 'preparing' as const, opens: [], answeredAt: null, answer: null, delivery: null, relayClosed: false, error: null });
const fresh = () => ({ pin: generatePin(), linkKey: toBase64Url(generateLinkKey()), ...reset() });
const blocked = () => new SharingOffError(false);
const conflict = (message: string) => new OpenChamberControlError(message, 409);

export const createSharePagesRuntime: typeof Create = options => {
  const { crypto, store, relay, accounts, isAvailable, isRelayBaseAllowed, resolveRelayBase, now = Date.now, broadcast = () => undefined } = options;
  const lock = createKeyedSerializer();
  function announce({ sessionId, callId }: Group) {
    try { broadcast({ type: 'openchamber:share-page', properties: { sessionId, callId } }); }
    catch (error) { report('broadcast failed', error); }
  }
  const { poll, save, live, withdraw, stopIfIdle, startTimer, report } = sharePoll(options, lock, announce, blocked);
  async function find(session: string | undefined, call: string | undefined) {
    if (!isString(session) || !isString(call) || !session || !call) throw new OpenChamberControlError('sessionId and callId are required', 400);
    const stored = await store.get(shareGroupId(crypto, session, call));
    const group = stored?.sessionId === session && stored.callId === call ? stored : null;
    if (!isAvailable() || (group && !isRelayBaseAllowed(group.relayBase))) throw new SharingOffError(group?.recipients.some(row => test('sent', row)) ?? false);
    if (!group) throw new OpenChamberControlError('No shared page for this call', 404);
    return group;
  }
  const createGroup: Runtime['createGroup'] = async ({ sessionId, callId, title, share }) => {
    if (!isAvailable()) throw blocked();
    if (!sessionId || !callId) throw new OpenChamberControlError('This connection cannot share pages; show the page without share', 400);
    const id = shareGroupId(crypto, sessionId, callId);
    const existing = await store.get(id);
    if (existing) return shareToolSnapshot(existing);
    const emails = share.recipients.flatMap(entry => entry.email ? [entry.email] : []);
    let delivery = null;
    if (emails.length) {
      if (!accounts) throw accountDeliveryRefusal();
      delivery = await accounts.resolveRecipients(emails);
    }
    const createdAt = now();
    const group: Group = {
      version: 1, id, sessionId, callId, title,
      kind: share.plan ? 'plan' : share.message !== null ? 'message' : share.expectAnswer ? 'questionnaire' : 'page',
      expectAnswer: share.expectAnswer, summary: share.summary, createdAt, expiresAt: shareDeadline(createdAt, share.expiresInHours),
      relayBase: await resolveRelayBase(), documentState: 'preparing', message: share.message, plan: share.plan,
      recipients: rows(share, delivery, fresh, emptyAccountFields),
    };
    try { await save(group); }
    catch (error) { report(`could not save group ${id}`, error); throw new OpenChamberControlError('Could not save the shared page', 500); }
    return shareToolSnapshot(group);
  };
  async function upload(group: Group, row: Row, document: JsonValue) {
    if (isAccountRecipient(row)) {
      if (accounts) await accounts.upload(group, row, document, () => save(group));
      else Object.assign(row, { status: 'failed', error: "This server cannot send pages to people's accounts" });
      return;
    }
    try {
      const { encKey, authHash } = await deriveShareKeys(fromBase64Url(row.linkKey), row.pin);
      const blob = await sealJson(encKey, document, DOCUMENT_AAD);
      const response = created.safeParse(await relay.create(group.relayBase, blob, {
        kind: group.expectAnswer ? 'questionnaire' : 'page', wantsAnswer: group.expectAnswer, expiresAt: deadlineOf(group, row), authHash,
      }));
      if (!response.success) throw new Error('The relay answered without a share id');
      Object.assign(row, { shareId: response.data.id, url: response.data.url, status: 'open', error: null, reached: true, sentAt: now() });
    } catch (error) {
      report(`upload for ${group.id}/${row.recipientId} failed`, error);
      Object.assign(row, { status: 'failed', error: `Could not upload: ${controlErrorFields(error)?.message ?? 'unknown error'}` });
    }
  }
  async function prepare(group: Group, input: ShareDocumentInput = {}, retry = false) {
    const { pending, late, error } = select(group, retry, now);
    if (late) await save(group);
    if (error) throw conflict(error);
    const saved = group.documentState === 'ready' ? await store.readDocument(group.id) : null;
    const html = saved ?? (isString(input.html) ? input.html : '');
    if (saved === null && !html.trim()) throw new OpenChamberControlError('html is required', 400);
    const title = (saved === null && isString(input.title) && input.title.trim()) || group.title;
    if (saved === null) group.documentSource = authoredSource(group, title) ?? readDocumentSource(input.source);
    const document = documentOf(group, title, html);
    if (Buffer.byteLength(JSON.stringify(document)) + SEAL_OVERHEAD_BYTES > 33554432) {
      throw new OpenChamberControlError('The page is larger than the 32 MB a shared page can be', 413);
    }
    if (saved === null) {
      await store.saveDocument(group.id, html);
      group.title = title;
      group.documentState = 'ready';
      await save(group);
    }
    for (const row of pending) {
      await upload(group, row, document);
      await save(group);
    }
    return viewOf(group);
  }
  function change(action: Action): Runtime['cancelRecipient'] {
    return async (session, call, id) => {
      const group = await find(session, call);
      const row = group.recipients.find(entry => entry.recipientId === id);
      if (!row) throw new OpenChamberControlError('No such recipient', 404);
      return lock(group.id, async () => {
        const reason = check(action, row, group);
        if (reason) throw conflict(reason);
        if (action === 'dismiss') {
          if (!row.dismissed) {
            row.dismissed = true;
            try { await store.save(group); }
            catch (error) { delete row.dismissed; throw error; }
            announce(group);
          }
          return viewOf(group);
        }
        if (action === 'cancel' && row.status === 'cancelled') return viewOf(group);
        if (action !== 'resend' || test('accept', row) || isAccountRecipient(row)) await withdraw(group, row);
        else if (row.shareId && !row.relayClosed && isRelayBaseAllowed(group.relayBase)) await relay.close(group.relayBase, row.shareId).catch(() => null);
        await accounts?.discard(group, row);
        if (action === 'cancel') Object.assign(row, { status: 'cancelled', relayClosed: true, error: null });
        else if (action === 'contact') Object.assign(row, { ...reset(), via: 'link', account: null, status: row.status === 'draft' ? 'draft' : 'preparing' });
        else {
          const sentAt = now();
          Object.assign(row, { ...fresh(), sentAt, expiresAt: shareDeadline(sentAt), dismissed: undefined });
        }
        await save(group);
        if (action === 'cancel') await stopIfIdle();
        return row.status === 'preparing' && group.documentState === 'ready' ? prepare(group) : viewOf(group);
      });
    };
  }
  const useLink = change('contact');
  const listWaiting: Runtime['listWaiting'] = async () => {
    if (!isAvailable()) throw blocked();
    const pages: Awaited<ReturnType<Runtime['listWaiting']>>['pages'] = [];
    for (const group of (await store.list()).filter(item => isRelayBaseAllowed(item.relayBase))) {
      const recipients = group.recipients.filter(row => test('waiting', row, group, now)).map(row => ({
        recipientId: row.recipientId, label: row.label, ...accountViewOf(row), status: row.status, ...linkOf(row),
        sentAt: sentAtOf(group, row), expiresAt: deadlineOf(group, row), opens: row.opens, error: row.error,
      }));
      if (recipients.length) pages.push({ sessionId: group.sessionId, callId: group.callId, title: group.title, documentReady: group.documentState === 'ready', recipients });
    }
    const latest = (page: typeof pages[number]) => Math.max(...page.recipients.map(row => row.sentAt));
    return { pages: pages.sort((a, b) => latest(b) - latest(a)) };
  };
  return {
    isAvailable, parseRequest: parseShareRequest, createGroup,
    getGroup: async (session, call) => viewOf(await find(session, call)),
    hasPendingAnswer: async session => (await store.list()).some(group =>
      group.sessionId === session && group.expectAnswer && group.recipients.some(row => test('pending', row))),
    listWaiting,
    async listSent() {
      if (!isAvailable()) throw blocked();
      return { pages: (await store.list()).filter(group => isRelayBaseAllowed(group.relayBase))
        .sort((a, b) => b.createdAt - a.createdAt).map(sentPageSummary) };
    },
    async setArchived(session, call, archived) {
      const { id } = await find(session, call);
      return lock(id, async () => {
        const group = await find(session, call);
        if ((group.archivedAt != null) !== archived) {
          await store.save(group, { archivedAt: archived ? now() : null });
          announce(group);
        }
        return { archived };
      });
    },
    async uploadDocument(session, call, input) {
      const group = await find(session, call);
      return lock(group.id, () => prepare(group, input, true));
    },
    cancelRecipient: change('cancel'), dismissRecipient: change('dismiss'), resendRecipient: change('resend'),
    async chooseContact(session, call, id, { action } = {}) {
      if (action !== 'use-link') throw new OpenChamberControlError('action must be use-link', 400);
      return useLink(session, call, id);
    },
    async sendMessage(session, call, { message } = {}) {
      const group = await find(session, call);
      return lock(group.id, async () => {
        const drafts = group.recipients.filter(row => row.status === 'draft');
        if (group.kind !== 'message' || !drafts.length) throw conflict('No draft waits to be sent');
        if (message !== undefined) {
          const text = isString(message) ? message.trim() : '';
          if (!text) throw new OpenChamberControlError('message must be non-empty text', 400);
          if (text.length > SHARE_MAX_MESSAGE_LENGTH) {
            throw new OpenChamberControlError(`message is ${text.length} characters; the limit is ${SHARE_MAX_MESSAGE_LENGTH}`, 400);
          }
          group.message = text;
        }
        const sentAt = now();
        const expiresAt = Math.min(shareDeadline(sentAt), sentAt + (group.expiresAt - group.createdAt));
        for (const row of drafts) Object.assign(row, { status: 'preparing', sentAt, expiresAt });
        await save(group);
        return viewOf(group);
      });
    },
    async preview(session, call) {
      const html = await store.readDocument((await find(session, call)).id);
      if (html === null) throw new OpenChamberControlError('The page has not been prepared yet', 404);
      return { html };
    },
    poll,
    async handleShareState(id) {
      if (isString(id) && (await store.list()).some(group => group.recipients.some(row => shareId(row) === id))) await poll();
    },
    async start() {
      await store.load();
      if (await live()) startTimer();
      for (const group of await store.list()) {
        if (group.documentState !== 'ready' || !isAvailable() || !isRelayBaseAllowed(group.relayBase)) continue;
        if (!group.recipients.some(row => !row.shareId && row.status === 'preparing')) continue;
        await lock(group.id, () => prepare(group)).catch(error => report(`resuming the uploads of ${group.id} failed`, error));
      }
      await poll();
    },
  };
};
