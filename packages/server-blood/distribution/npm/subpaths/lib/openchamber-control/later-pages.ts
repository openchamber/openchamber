import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { cardKey, readPageAnswer } from '../../control-cards.js';
import { createMessageId, escapeAttribute } from '../dispatch-results/runtime.js';
import { createHubSubscription } from '../event-stream/hub-subscription.js';
import { formatSyntheticConflictWarning, sendSyntheticWithConflictRecovery } from '../opencode/synthetic-conflict.js';
import { OpenChamberControlError, controlErrorFields } from './error.js';
import type * as API from '../../../contracts/lib/openchamber-control/later-pages.js';
export type * from '../../../contracts/lib/openchamber-control/later-pages.js';

export const LATER_PAGE_ANSWER_SOURCE = 'openchamber-page-answer';
const FETCH_TIMEOUT_MS = 15_000;
const MAX_FAILURES = 8;
const text = z.string().min(1);
const at = z.number().finite().nonnegative();
const answer = z.union([
  z.object({ answered: z.literal(true), summary: z.string(), data: z.json().catch(() => null) }),
  z.object({ answered: z.literal(false), reason: z.enum(['declined', 'ui-not-drawn']), errors: z.array(z.string()).optional() }),
]);
const pageSchema = z.object({
  sessionId: text, callId: text, directory: text.nullable(), title: z.string(),
  field: z.enum(['html', 'ui']).catch(() => 'ui' as const), question: z.string().catch(() => ''),
  questionCaptured: z.enum(['static-text', 'truncated', 'none']).optional().catch(() => undefined),
  openedAt: at, answer: answer.nullable(), answeredAt: at.nullable(), messageID: z.string().nullable(),
});
const storedSchema = z.object({ revision: z.number().int().nonnegative().optional(), pages: z.array(z.unknown()) });
const deletedSchema = z.object({ type: z.literal('session.deleted'), properties: z.object({ sessionID: text }) });

type Page = Omit<z.infer<typeof pageSchema>, 'answer'> & { answer: ReturnType<typeof readPageAnswer>['answer'] | z.infer<typeof answer> | null };
type Channel = ReturnType<typeof API.createLaterPages>;
type Public = ReturnType<Channel['snapshot']>['pages'][number];
type Undo = () => void;
const show = binding<(page: Page, undelivered: boolean) => Public>('control.laterPublic');
const compose = binding<(page: Page, escape: typeof escapeAttribute) => { text: string; description: string; metadata: object }>('control.laterMessage');
const room = binding<(error: typeof OpenChamberControlError, pages: Map<string, Page>, key: string) => Page | undefined>('control.laterRoom');
const reasonOf = (error: Error) => controlErrorFields(error)?.message ?? error;
const keyOf = (page: Pick<Page, 'sessionId' | 'callId'>) => cardKey(page.sessionId, page.callId);

export const createLaterPages: typeof API.createLaterPages = ({
  dataDir, buildOpenCodeUrl, getOpenCodeAuthHeaders, broadcastUiEvent = null, readArchiveState = async () => 'active',
  archiveReadTimeoutMs = FETCH_TIMEOUT_MS, fetchImpl = fetch, now = Date.now, timers = { setTimeout, clearTimeout },
  retryDelayMs = failures => Math.min(2000 * 2 ** Math.max(failures - 1, 0), 60_000), slowRetryMs = 5 * 60_000,
  warn = (...args) => console.warn(...args),
}) => {
  const file = path.join(dataDir, 'render-later-pages.json');
  const pages = new Map<string, Page>();
  const armed = new Map<string, NodeJS.Timeout>();
  const sending = new Set<string>();
  const failures = new Map<string, number>();
  const undelivered = new WeakSet<Page>();
  const rotated = new WeakSet<Page>();
  const hub = createHubSubscription();
  let revision = 0;
  let stopped = false;
  let loading: Promise<void> | undefined;
  let writing = Promise.resolve();
  const idle = () => stopped || !hub.isConnected();
  const pagesOf = (id: string) => [...pages.values()].filter(page => page.sessionId === id);
  const publicPage = (page: Page) => show(page, Boolean(page.messageID) && undelivered.has(page));
  function broadcast(ids: string[]) {
    for (const sessionID of new Set(ids)) {
      broadcastUiEvent?.({
        type: 'openchamber:render-later.updated', properties: { revision, sessionID, pages: pagesOf(sessionID).map(publicPage) },
      });
    }
  }

  async function readStored() {
    let raw: string;
    try { raw = await fs.readFile(file, 'utf8'); }
    catch (error) {
      if (controlErrorFields(error)?.code === 'ENOENT') return;
      throw error;
    }
    let stored: z.infer<typeof storedSchema>;
    try { stored = storedSchema.parse(JSON.parse(raw)); }
    catch {
      const backup = `${file}.corrupt-${now()}`;
      await fs.rename(file, backup).catch(() => undefined);
      warn(`[render.page] the later pages file was unreadable and moved to ${backup}`);
      return;
    }
    for (const row of stored.pages) {
      const page = pageSchema.safeParse(row).data;
      if (page && !pages.has(keyOf(page))) pages.set(keyOf(page), page);
    }
    revision = Math.max(revision, stored.revision ?? 0);
  }
  const load = () => loading ??= readStored().then(() => { revision = Math.max(revision, now()); }, error => {
    loading = undefined;
    throw error;
  });
  async function write() {
    const temporary = `${file}.${process.pid}.tmp`;
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(temporary, JSON.stringify({ version: 1, revision, pages: [...pages.values()] }), { encoding: 'utf8', mode: 0o600 });
    await fs.rename(temporary, file);
  }
  function mutate(apply: () => Undo | null, ids: string[]) {
    const run = writing.then(async () => {
      await load();
      const undo = apply();
      if (!undo) return false;
      revision++;
      try { await write(); }
      catch (error) {
        undo();
        revision++;
        broadcast(ids);
        throw error;
      }
      broadcast(ids);
      return true;
    });
    writing = run.then(() => undefined, error => {
      if (!(error instanceof OpenChamberControlError)) warn('[render.page] failed to save later pages:', reasonOf(error));
    });
    return run;
  }

  function arm(key: string, wait: number) {
    if (idle()) return;
    const previous = armed.get(key);
    if (previous) timers.clearTimeout(previous);
    const timer = timers.setTimeout(() => {
      armed.delete(key);
      deliver(key).catch(error => warn('[render.page] answer delivery failed:', reasonOf(error)));
    }, Math.max(0, wait));
    timer.unref?.();
    armed.set(key, timer);
  }
  function retry(key: string, page: Page, reason: string) {
    if (stopped) return;
    const count = (failures.get(key) ?? 0) + 1;
    failures.set(key, count);
    if (!undelivered.has(page)) {
      undelivered.add(page);
      revision++;
      broadcast([page.sessionId]);
    }
    if (count === MAX_FAILURES) {
      warn(`[render.page] the answer to ${page.sessionId} is still not delivered, trying every ${Math.round(slowRetryMs / 1000)}s: ${reason}`);
    }
    arm(key, count >= MAX_FAILURES ? slowRetryMs : retryDelayMs(count));
  }
  async function archiveState(id: string) {
    const signal = AbortSignal.timeout(archiveReadTimeoutMs);
    const late = new Promise<'unknown'>(resolve => signal.addEventListener('abort', () => resolve('unknown'), { once: true }));
    const read = Promise.resolve().then(() => readArchiveState(id, { signal })).catch(() => 'unknown' as const);
    const state = await Promise.race([read, late]);
    return state === 'archived' || state === 'active' ? state : 'unknown';
  }
  function replaceId(key: string, page: Page, before: string, after: string | null, ids: string[]) {
    return mutate(() => {
      if (pages.get(key) !== page || page.messageID !== before) return null;
      page.messageID = after;
      return () => { if (page.messageID === after) page.messageID = before; };
    }, ids);
  }
  async function post(page: Page, id: string, resume: boolean) {
    const url = buildOpenCodeUrl(`/api/session/${encodeURIComponent(page.sessionId)}/synthetic`, '');
    const response = await fetchImpl(url, {
      method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...getOpenCodeAuthHeaders() },
      body: JSON.stringify({ id, ...compose(page, escapeAttribute), delivery: 'steer', resume }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    await response.body?.cancel?.().catch(() => undefined);
    if (!response.ok) throw Object.assign(new Error(`OpenCode answered ${response.status}`), { status: response.status });
  }
  async function attempt(key: string, page: Page, messageID: string): Promise<string | undefined> {
    const state = await archiveState(page.sessionId);
    if (idle()) return undefined;
    if (state === 'unknown') return 'the archive state of the session could not be read';
    try {
      const outcome = await sendSyntheticWithConflictRecovery(messageID, {
        now, isCurrent: () => !stopped && pages.get(key) === page, send: id => post(page, id, state === 'active'),
        rotateId: rotated.has(page) ? undefined : async conflicting => {
          const next = createMessageId(now());
          if (!await replaceId(key, page, conflicting, next, []) || pages.get(key) !== page || page.messageID !== next) return null;
          rotated.add(page);
          return next;
        },
        onConflict: event => warn(formatSyntheticConflictWarning('render.page', { sessionID: page.sessionId, entityId: page.callId }, event)),
      });
      if (outcome === 'aborted') return undefined;
    } catch (error) {
      const fields = controlErrorFields(error);
      if (fields?.status !== 404) return String(fields?.message ?? error);
    }
    failures.delete(key);
    const saved = page.messageID ? replaceId(key, page, page.messageID, null, [page.sessionId]) : Promise.resolve(false);
    return saved.then(() => {
      undelivered.delete(page);
      return undefined;
    }, error => `the delivery could not be saved: ${reasonOf(error)}`);
  }
  async function deliver(key: string) {
    if (idle()) return;
    const page = pages.get(key);
    if (!page?.messageID) {
      failures.delete(key);
      return;
    }
    if (sending.has(key)) return;
    sending.add(key);
    const reason = await attempt(key, page, page.messageID).finally(() => sending.delete(key));
    if (reason !== undefined) retry(key, page, reason);
  }
  function deliverPending() {
    if (idle()) return;
    for (const [key, page] of pages) if (page.messageID) arm(key, 0);
  }
  const processPayload: Channel['processPayload'] = payload => {
    const deleted = stopped ? undefined : deletedSchema.safeParse(payload).data;
    if (!deleted) return;
    const { sessionID } = deleted.properties;
    mutate(() => {
      const gone = pagesOf(sessionID);
      if (!gone.length) return null;
      for (const page of gone) pages.delete(keyOf(page));
      return () => { for (const page of gone) pages.set(keyOf(page), page); };
    }, [sessionID]).catch(() => undefined);
  };

  return {
    load, processPayload, flush: () => writing,
    snapshot: id => ({ revision, pages: (id ? pagesOf(id) : [...pages.values()]).map(publicPage) }),
    async open({ sessionId, callId, title, field, question = '', questionCaptured, directory }) {
      const key = cardKey(sessionId, callId);
      await mutate(() => {
          const evicted = room(OpenChamberControlError, pages, key);
          if (evicted) pages.delete(keyOf(evicted));
          pages.set(key, {
            sessionId, callId, directory: directory || null, title, field, question, ...(questionCaptured && { questionCaptured }),
            openedAt: now(), answer: null, answeredAt: null, messageID: null,
          });
          return () => {
            pages.delete(key);
            if (evicted) pages.set(keyOf(evicted), evicted);
          };
        }, [sessionId]).catch(error => {
        if (error instanceof OpenChamberControlError) throw error;
        throw new OpenChamberControlError(`OpenChamber could not save the page, so it cannot take a later answer: ${reasonOf(error)}`, 500);
      });
    },
    async answer(input) {
      const { sessionId, callId, answer: given } = readPageAnswer(input);
      const key = cardKey(sessionId, callId);
      const messageID = createMessageId(now());
      const saved = await mutate(() => {
        const page = pages.get(key);
        if (!page || page.answer) return null;
        Object.assign(page, { answer: given, answeredAt: now(), messageID });
        return () => { Object.assign(page, { answer: null, answeredAt: null, messageID: null }); };
      }, [sessionId]).catch(error => {
        throw new OpenChamberControlError(`OpenChamber could not save the answer, so the page stays open: ${reasonOf(error)}`, 500);
      });
      if (!saved) throw new OpenChamberControlError('This page is no longer waiting for an answer', 404);
      arm(key, 0);
      return { answered: given.answered };
    },
    start(events) {
      stopped = false;
      const detach = hub.attach(events, {
        onPayload: payload => processPayload(payload),
        onConnect() {
          failures.clear();
          deliverPending();
        },
      });
      load().then(deliverPending).catch(error => warn('[render.page] failed to load later pages:', reasonOf(error)));
      return detach;
    },
    stop() {
      stopped = true;
      hub.stop();
      for (const timer of armed.values()) timers.clearTimeout(timer);
      armed.clear();
    },
  };
};
