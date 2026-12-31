import { binding } from './native.js';
import { createMessageId } from './lib/dispatch-results/message.js';
import { OpenChamberControlError, controlErrorFields } from './lib/openchamber-control/error.js';
import { formatSyntheticConflictWarning, sendSyntheticWithConflictRecovery } from './lib/opencode/synthetic-conflict.js';
import { accountShareIdOf, isAccountRecipient } from './lib/share-pages/account-send.js';
import { buildShareAnswerMessage, readAnswer } from './lib/share-pages/answer-message.js';
import { ANSWER_AAD, deriveShareKeys, fromBase64Url, openJson } from './lib/share-pages/crypto.js';
import type { ShareGroup as Group } from '../contracts/lib/share-pages/store.js';
import type { SharePagesOptions } from '../contracts/lib/share-pages/runtime.js';
import type { ShareState } from '../contracts/lib/share-pages/relay-client.js';
import type { AccountShareState } from '../contracts/lib/share-pages/account-client.js';
import type { createKeyedSerializer } from './lib/shared/keyed-serializer.js';

type Row = Group['recipients'][number];
type Entry = { group: Group; recipient: Row };
type Test = 'waiting' | 'pending' | 'sent' | 'work' | 'accept' | 'forgotten' | 'close';
type State = ShareState | AccountShareState;
type Save = (group: Group) => Promise<void>;
type Lock = ReturnType<typeof createKeyedSerializer<string>>;
export const test = binding<(kind: Test, row: Row, group?: Group, now?: () => number) => boolean>('account.shareTest');
export const shareId = (row: Row) => row.shareId ?? accountShareIdOf(row);
const byBase = binding<(groups: Group[]) => Map<string, Map<string, Entry>>>('account.sharePollGroups');
const merge = binding<(group: Group, row: Row, state: ShareState, now: () => number) => string | null>('account.shareMerge');
const needsWork = (row: Row) => test('work', row);
const unavailable = (error: Parameters<typeof controlErrorFields>[0]) =>
  new OpenChamberControlError(`Could not reach the relay: ${controlErrorFields(error)?.message ?? 'unknown error'}`, 502);
const answered = () => new OpenChamberControlError('They answered before the link was withdrawn', 409);

export function sharePoll(options: SharePagesOptions, lock: Lock, announce: (group: Group) => void, blocked: () => Error) {
  const { store, relay, accounts, postSynthetic, onAnswerDelivered = () => undefined, isRelayBaseAllowed, now = Date.now, logger = console,
    sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)), setIntervalImpl = setInterval, clearIntervalImpl = clearInterval } = options;
  const rotated = new Set<string>();
  const report = (text: string, error: Parameters<typeof controlErrorFields>[0]) =>
    logger.warn(`[share-pages] ${text}:`, controlErrorFields(error)?.message ?? error);
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let revision = 0;
  let lastBeat = 0;
  let lastPoll = 0;
  let running: Promise<void> | null = null;
  let again = false;
  const live = async () => (await store.list()).some(group => group.recipients.some(needsWork));
  async function stopIfIdle() {
    if (heartbeat === null) return false;
    const before = revision;
    const active = await live().catch(() => null);
    if (active === false && before === revision && heartbeat !== null) {
      clearIntervalImpl(heartbeat);
      heartbeat = null;
    }
    return active !== null && heartbeat !== null;
  }
  function startTimer() {
    revision++;
    if (heartbeat !== null) return;
    lastBeat = now();
    heartbeat = setIntervalImpl(async () => {
      const time = now();
      const gap = time - lastBeat;
      lastBeat = time;
      if (await stopIfIdle() && (gap > 45000 || time - lastPoll >= 60000)) await poll();
    }, 15000);
    heartbeat.unref?.();
  }
  const save: Save = async group => {
    if (group.recipients.some(needsWork)) startTimer();
    await store.save(group);
    await accounts?.settleSealed(group);
    announce(group);
  };
  async function commit(group: Group, row: Row, change: () => Promise<void>) {
    const before = structuredClone(row);
    try { await change(); }
    catch (error) { Object.assign(row, before); throw error; }
    if (JSON.stringify(row) === JSON.stringify(before)) return;
    try { await save(group); }
    catch (error) {
      Object.assign(row, before);
      if (needsWork(row)) startTimer();
      throw error;
    }
  }
  async function record(row: Row, ciphertext: string) {
    try {
      const { encKey } = await deriveShareKeys(fromBase64Url(row.linkKey), row.pin);
      row.answer = readAnswer(await openJson(encKey, fromBase64Url(ciphertext), ANSWER_AAD));
      row.status = 'answered';
      row.error = null;
      row.delivery = { messageId: createMessageId(now()), delivered: false };
    } catch { Object.assign(row, { status: 'failed', error: 'The answer could not be decrypted' }); }
  }
  async function apply(group: Group, row: Row, state: State) {
    if (!test('accept', row)) return;
    await commit(group, row, async () => {
      if ('shareId' in state) return accounts?.merge(group, row, state);
      const ciphertext = merge(group, row, state, now);
      if (ciphertext) await record(row, ciphertext);
    });
  }
  async function keep(row: Row, state: ShareState | null) {
    row.relayClosed = true;
    if (state?.answer && !row.answer && row.status !== 'failed') {
      row.answeredAt = state.answeredAt ?? now();
      await record(row, state.answer);
    }
  }
  async function withdraw(group: Group, row: Row) {
    if (isAccountRecipient(row)) return accounts?.withdraw(group, row, change => commit(group, row, change));
    if (!row.shareId || row.relayClosed) return;
    if (!isRelayBaseAllowed(group.relayBase)) throw blocked();
    const [state] = await relay.states(group.relayBase, [row.shareId]).catch(error => { throw unavailable(error); });
    if (state?.status === 'answered') { await apply(group, row, state); throw answered(); }
    const closed = await relay.close(group.relayBase, row.shareId).catch(error => {
      if (controlErrorFields(error)?.status === 404) return null;
      throw unavailable(error);
    });
    if (closed?.status !== 'answered') return;
    await commit(group, row, async () => {
      await keep(row, closed);
      if (!closed.answer) Object.assign(row, { status: 'answered', answeredAt: closed.answeredAt ?? now(), error: 'The relay no longer holds the answer' });
    });
    throw answered();
  }
  async function close(group: Group, row: Row) {
    const id = shareId(row);
    if (!id) return;
    let closed: State | null = null;
    try { closed = isAccountRecipient(row) ? await accounts?.close(row) ?? null : await relay.close(group.relayBase, id); }
    catch (error) {
      if (controlErrorFields(error)?.status !== 404) { report(`closing a share of ${group.id} failed`, error); return; }
    }
    await lock(group.id, async () => {
      if (shareId(row) !== id) return;
      await commit(group, row, async () => {
        if (closed && 'shareId' in closed) await accounts?.keepClosed(group, row, closed);
        else await keep(row, closed);
      });
    });
  }
  async function deliver(group: Group, row: Row, delivery: NonNullable<Row['delivery']>) {
    const key = `${group.id}:${row.recipientId}`;
    const payload = buildShareAnswerMessage(group, row, 'openchamber-share-answer');
    const rotate = (previous: string) => lock(group.id, async () => {
      if (delivery.delivered || delivery.messageId !== previous) return null;
      const id = createMessageId(now());
      delivery.messageId = id;
      try { await save(group); }
      catch (error) { delivery.messageId = previous; throw error; }
      rotated.add(key);
      return id;
    });
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const outcome = await sendSyntheticWithConflictRecovery(delivery.messageId, {
          now, isCurrent: () => !delivery.delivered, send: id => postSynthetic(group.sessionId, { id, ...payload }),
          rotateId: rotated.has(key) ? undefined : rotate,
          onConflict: event => logger.warn(formatSyntheticConflictWarning('share-pages', { sessionID: group.sessionId, entityId: group.id }, event)),
        });
        if (outcome === 'aborted') return;
      } catch (error) {
        const status = controlErrorFields(error)?.status;
        if (status === 404) return;
        report(`delivering an answer of ${group.id} failed`, error);
        if (status === 409) return;
        if (attempt < 3) await sleep(2000 * 2 ** attempt);
        continue;
      }
      rotated.delete(key);
      await lock(group.id, async () => { delivery.delivered = true; await save(group); });
      if (!row.answer) throw new TypeError("Cannot read properties of null (reading 'summary')");
      onAnswerDelivered({ sessionId: group.sessionId, label: row.label, title: group.title, summary: row.answer.summary });
      return;
    }
  }
  async function pollAccounts(groups: Group[]) {
    if (!accounts) return;
    const entries = groups.flatMap(group => group.recipients.flatMap(recipient => {
      const id = accountShareIdOf(recipient);
      return id && test('accept', recipient) ? [{ group, recipient, shareId: id }] : [];
    }));
    for (const group of groups) {
      for (const row of group.recipients) {
        if (row.withdrawing?.length) await lock(group.id, () => accounts.sweepWithdrawing(row, change => commit(group, row, change))).catch(() => undefined);
      }
    }
    if (!entries.length) return;
    const states = await accounts.states(entries);
    for (const { group, recipient, shareId: id } of entries) {
      const state = states.get(id);
      if (!state) continue;
      await lock(group.id, async () => {
        if (accountShareIdOf(recipient) === id) await apply(group, recipient, state);
      }).catch(error => report(`could not record an account share state of ${group.id}`, error));
    }
  }
  async function once() {
    lastPoll = now();
    const groups = await store.list();
    for (const [base, entries] of byBase(groups)) {
      if (!isRelayBaseAllowed(base)) continue;
      let states;
      try { states = await relay.states(base, [...entries.keys()]); }
      catch (error) { report('reading share states failed', error); continue; }
      for (const state of states) {
        const entry = entries.get(state?.id);
        if (!entry) continue;
        const { group, recipient } = entry;
        await lock(group.id, async () => {
          if (recipient.shareId === state.id) await apply(group, recipient, state);
        }).catch(error => report(`could not record a share state of ${group.id}`, error));
      }
    }
    await pollAccounts(groups);
    for (const group of groups) {
      const forgotten = (row: Row) => test('forgotten', row, group, now);
      if (group.recipients.some(forgotten)) await lock(group.id, async () => {
        for (const row of group.recipients) if (forgotten(row)) row.status = 'expired';
        await save(group);
      }).catch(() => undefined);
      for (const row of group.recipients) {
        if (row.delivery && !row.delivery.delivered) await deliver(group, row, row.delivery).catch(() => undefined);
        if (test('close', row) && isRelayBaseAllowed(group.relayBase)) await close(group, row).catch(() => undefined);
      }
    }
    await stopIfIdle();
  }
  function poll(): Promise<void> {
    if (running) { again = true; return running; }
    running = (async () => {
      do {
        again = false;
        await once().catch(error => report('poll failed', error));
      } while (again);
    })().finally(() => { running = null; });
    return running;
  }
  return { poll, save, live, withdraw, stopIfIdle, startTimer, report };
}
