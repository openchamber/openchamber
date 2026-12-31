import { isRecord, isString } from '../shared/guards.js';
import type { JsonValue } from '../shared/json-values.js';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { attachmentHint } from '../../routing-attachments.js';
import { createHubSubscription } from '../event-stream/hub-subscription.js';
import { createMessageId } from '../dispatch-results/runtime.js';
import { assertPromptResponse } from '../opencode/prompt-response.js';
import { unwrapOpenCodeResponse } from '../opencode/response-envelope.js';
import { buildGoalIntroText, createSessionGoal } from '../session-goal/create.js';
import type * as API from '../../../contracts/lib/message-queue/runtime.js';
import { attachmentWireName, parseAttachment, toPublicAttachment } from './attachments.js';
import { createQueuedSkills, parseQueuedSkills, parseSkillInstructions } from './skills.js';
import { parseScheduledProvenance, scheduledPromptMetadata } from './scheduled-provenance.js';
import { resolveQueuedSlashCommand } from './slash-command.js';
import { parseSendConfig, switchesQueuedModel } from './send-config.js';
import { createEnqueueCancels, isClientKey, parseClientKey } from './enqueue-cancels.js';
import { createSendFailures, failureMessage } from './send-failures.js';
import { createScheduledSends } from './scheduled-sends.js';
import { dispatchQueuedCompact, parseQueuedCompact, restoredQueuedCompactState, UnconfirmedCompactError } from './queued-compact.js';
export type { MessageQueueOptions, MessageQueueSessionSnapshot, PublicQueuedItem, QueueRecord, QueuedContextPart, QueuedGoal, QueuedItem, QueuedItemInput, SessionQueue } from '../../../contracts/lib/message-queue/runtime.js';

type Item = API.QueuedItem;
type Runtime = ReturnType<typeof API.createMessageQueueRuntime>;
type Update = Awaited<ReturnType<Runtime['remove']>>;
type Status = Parameters<NonNullable<API.MessageQueueOptions['onScheduledTaskResult']>>[1];
type Head = { item: Item; directory: string };
type QueueState = { queues: Map<string, API.SessionQueue>; sending: Map<string, string>; directories: Map<string, string | undefined>; now: () => number; cancels: ReturnType<typeof createEnqueueCancels>; sends: ReturnType<typeof createScheduledSends>; failures: ReturnType<typeof createSendFailures> };
const parsers = { parseAttachment, parseQueuedSkills, parseScheduledProvenance, parseSendConfig, parseQueuedCompact,
  content: (value: Parameters<typeof API.parseQueuedItemInput>[0]) => isString(value) ? value.replace(/^\n+|\n+$/g, '') : '' };
const parse = binding<(value: Parameters<typeof API.parseQueuedItemInput>[0], api: typeof parsers) => API.QueuedItemInput>('mqSchedule.input');
export const parseQueuedItemInput: typeof API.parseQueuedItemInput = z.unknown().transform(value => parse(value, parsers)).parse;
export const hasReadableFields: typeof API.hasReadableFields = (value): value is NonNullable<unknown> => value != null;
export const isInteger: typeof API.isInteger = (value): value is number => Number.isInteger(value);
const preview = (value: string) => {
  const line = value.split('\n', 1)[0] ?? '';
  return line.slice(0, 100) + (value.length > line.length || line.length > 100 ? '...' : '');
};
const visible = binding<(item: Item, project: typeof toPublicAttachment, shorten: typeof preview) => API.PublicQueuedItem>('mqSchedule.publicItem');
const session = binding<(value?: string) => string>('mqSchedule.session');
const orderIds = binding<(value: Parameters<Runtime['reorder']>[1]) => string[]>('mqSchedule.orderIds');
const idle = binding<(active: JsonValue | undefined, id: string, page?: JsonValue, boot?: number) => boolean | null | undefined>('mqSchedule.idle');
const restore = binding<(state: QueueState, data: JsonValue | undefined) => number>('mqSchedule.load');
const event = binding<(state: QueueState, data: Parameters<Runtime['processPayload']>[0]) => void>('mqSchedule.event');
const head = binding<(state: QueueState, id: string, claim?: string) => Head | null>('mqSchedule.head');
const setItems = binding<(state: QueueState, id: string, dir: string | undefined, items: Item[], status?: Status, cause?: string) => void>('mqSchedule.replace');
const append = binding<(state: QueueState, id: string, dir: string, value: API.QueuedItemInput, key?: string) => Update & { itemId: string | null }>('mqSchedule.enqueue');
const edit = binding<{
  (state: QueueState, id: string, op: 'take', key?: string): Update & { item: Item };
  (state: QueueState, id: string, op: 'takeAll'): Update & { items: Item[] };
  (state: QueueState, id: string, op: 'cancel' | 'remove' | 'scheduled' | 'clear' | 'reorder', value?: string | string[], task?: Parameters<Runtime['cancelScheduledTask']>[1]): Update;
}>('mqSchedule.edit');

export const createMessageQueueRuntime: typeof API.createMessageQueueRuntime = options => {
  const { dataDir, now = Date.now, globalEventHub, onScheduledTaskResult, resolveAutoSelection, fetchImpl = fetch,
    getOpenCodeAuthHeaders, buildOpenCodeUrl, onPromptSent, broadcastGlobalUiEvent, validateScheduledTaskTarget } = options;
  const path = join(dataDir, 'message-queue.json');
  const boot = now();
  const queues = new Map<string, API.SessionQueue>();
  const sending = new Map<string, string>();
  const directories = new Map<string, string | undefined>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const hub = createHubSubscription();
  const cancels = createEnqueueCancels();
  const sends = createScheduledSends(options.beforeScheduledTaskSend, Boolean(resolveAutoSelection));
  const failures = createSendFailures({ now, retryDelayMs: options.retryDelayMs, scheduledMaxAttempts: options.scheduledMaxAttempts });
  let revision = 0;
  let stopped = false;
  let loading: Promise<void> | undefined;
  let writes = Promise.resolve();
  const keys = () => [...queues.keys()];
  const connected = () => !stopped && (globalEventHub.isConnected?.() ?? true);
  const sessionSnapshot = (id: string) => {
    const queue = queues.get(id);
    return { sessionId: id, directory: queue?.directory ?? directories.get(id) ?? '',
      items: queue?.items.map(item => visible(item, toPublicAttachment, preview)) ?? [], sendingId: sending.get(id) ?? null };
  };
  const current = (id: string) => ({ revision, session: sessionSnapshot(id) });
  const broadcast = (id: string) => broadcastGlobalUiEvent?.({ type: 'openchamber:message-queue.updated', properties: current(id) });
  function report(item: Item, status: Status, cause?: string) {
    const task = item.scheduledTask;
    if (task) void Promise.resolve().then(() => onScheduledTaskResult?.(task, status, cause))
      .catch(error => console.warn('[message-queue] scheduled task state write failed:', failureMessage(error)));
  }
  async function read() {
    let source;
    try { source = await fs.readFile(path, 'utf8'); } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
    }
    let data: JsonValue | undefined;
    if (source !== undefined) {
      try { data = JSON.parse(source); } catch (error) {
        const backup = `${path}.corrupt-${now()}`;
        await fs.rename(path, backup).catch(() => undefined);
        console.warn(`[message-queue] queue file was unreadable and moved to ${backup}: ${failureMessage(error)}`);
      }
    }
    revision = Math.max(revision, restore(state, data), now());
  }
  const load = () => loading ??= read().catch(error => { loading = undefined; throw error; });
  function persist() {
    const payload = JSON.stringify({ version: 1, revision, sessions: Object.fromEntries(queues) });
    const write = writes.then(async () => {
      const tmp = `${path}.${process.pid}.tmp`;
      await fs.mkdir(dataDir, { recursive: true });
      await fs.writeFile(tmp, payload, { encoding: 'utf8', mode: 0o600 });
      await fs.rename(tmp, path);
    });
    writes = write.catch(error => console.warn('[message-queue] failed to persist queue:', failureMessage(error)));
    return write;
  }
  function commit(id: string) {
    revision++;
    void persist();
    broadcast(id);
    return current(id);
  }
  function disarm(id: string) { clearTimeout(timers.get(id)); timers.delete(id); }
  function arm(id: string, delay = options.dispatchQuietMs ?? 500) {
    if (!queues.has(id) || !connected()) return;
    disarm(id);
    const timer = setTimeout(() => {
      timers.delete(id);
      void tick(id).catch(error => console.warn('[message-queue] dispatch tick failed:', failureMessage(error)));
    }, Math.max(0, delay));
    timer.unref?.();
    timers.set(id, timer);
  }
  function reconcile(reset: boolean) {
    if (!connected()) return;
    if (reset) failures.clearAll();
    for (const id of queues.keys()) if (reset || !timers.has(id)) arm(id);
  }
  function replace(id: string, dir: string | undefined, items: Item[], status?: Status, cause?: string) {
    setItems(state, id, dir, items, status, cause);
  }
  function forget(id: string, deleted: boolean) {
    replace(id, directories.get(id), []);
    disarm(id);
    if (deleted) { failures.clear(id); commit(id); } else broadcast(id);
    directories.delete(id);
  }
  const state = { now, keys, queues, directories, sending, timers, cancels, sends, failures, aborted: new Map<string, number>(),
    holdMs: options.abortHoldMs ?? 2000, held: options.isDeliveryHeld ?? (() => false),
    arm, disarm, commit, replace, report, current, broadcast, forget, parseClientKey, parseQueuedItemInput, isClientKey,
    parseSkillInstructions, restoredQueuedCompactState,
    newItem: () => ({ id: `queued-${now()}-${Math.random().toString(36).slice(2, 9)}`, createdAt: now() }) };

  type Request = { directory?: string | undefined; query?: Record<string, string>; method?: string; body?: object };
  async function request(route: string, { directory, query, method = 'GET', body }: Request = {}) {
    const url = buildOpenCodeUrl(route, '');
    const params = new URLSearchParams(query);
    if (directory) params.set('directory', directory);
    const headers: ReturnType<API.MessageQueueOptions['getOpenCodeAuthHeaders']> = { Accept: 'application/json', ...getOpenCodeAuthHeaders() };
    const init: RequestInit = { method, headers, signal: AbortSignal.timeout(15000) };
    if (body) { headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
    const response = await fetchImpl(params.size ? `${url}?${params}` : url, init);
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw Object.assign(new Error(`OpenCode ${method} ${route} failed with ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`), { status: response.status });
    }
    if (method === 'POST') await assertPromptResponse(response, 'OpenCode dispatch');
    return unwrapOpenCodeResponse(await response.json().catch(() => null));
  }
  const skills = createQueuedSkills({ openCodeFetch: request, now, persist });
  async function dispatch(id: string, { item, directory }: Head) {
    if (item.action) return dispatchQueuedCompact({ item, sessionId: id, now, persist,
      request: (route, body) => request(route, body ? { directory, method: 'POST', body } : { directory }) });
    const base = `/api/session/${encodeURIComponent(id)}`;
    const post = <Body extends object>(route: string, body?: Body) => request(`${base}/${route}`, { directory, method: 'POST', ...body && { body } });
    const cfg = item.sendConfig;
    const files = item.attachments.map(file => ({ uri: file.dataUrl, name: attachmentWireName(file) }));
    const messages = synthetic(item, buildGoalIntroText);
    const scheduled = item.scheduledTask ? { ...item, scheduledTask: item.scheduledTask } : null;
    const routed = cfg.modelID && cfg.providerID ? await resolveAutoSelection?.({ sessionId: id, directory,
      model: { id: cfg.modelID, providerID: cfg.providerID, ...cfg.variant && { variant: cfg.variant } }, agent: cfg.agent,
      requestText: `${item.text}${attachmentHint({ files })}`.trim(),
      checkAgent: scheduled ? agent => sends.check(id, directory, scheduled, agent) : undefined }) : null;
    sends.assertNotCancelled(item);
    const model = routed?.model ?? { id: cfg.modelID, providerID: cfg.providerID, ...cfg.variant && { variant: cfg.variant } };
    if (switchesQueuedModel(cfg, Boolean(routed), Boolean(scheduled))) await post('model', { model });
    const agent = routed?.agent ?? cfg.agent;
    if (agent && (!cfg.keepSessionAgent || (routed?.agent && agent !== cfg.agent))) await post('agent', { agent });
    const command = await resolveQueuedSlashCommand(item.text, directory, request);
    const prepared = await skills.prepare(id, directory, item, Boolean(command), async () => {
      const row = await request(base, { directory });
      if (!isRecord(row)) throw new Error(`OpenCode returned no record for session ${id}`);
      if ('revert' in row && row.revert) await post('revert/commit');
    });
    if (options.sessionKnowledgeRuntime) await options.sessionKnowledgeRuntime.sync(id, directory);
    if (messages.length) {
      if (item.syntheticIds?.length !== messages.length) {
        const first = now() - messages.length + 1;
        item.syntheticIds = messages.map((_, i) => createMessageId(first + i));
        try { await persist(); } catch (error) { delete item.syntheticIds; throw error; }
      }
      await prepared.commitStagedRevert();
    }
    if (item.goal) await createSessionGoal({ persistSessionGoal: options.persistSessionGoal ?? null, sessionID: id, directory,
      objective: item.goal.objective || item.text, tokenBudget: item.goal.tokenBudget, providerID: model.providerID, modelID: model.id,
      onWarning: (message, cause) => console.warn(`[message-queue] ${message}:`, failureMessage(cause)) });
    for (const [index, row] of messages.entries()) await post('synthetic', { id: item.syntheticIds?.[index], ...row });
    await prepared.admitUnresolved();
    sends.assertNotCancelled(item);
    if (command) await post('command', { name: command.name, text: command.arguments, ...files.length && { files } });
    else await prepared.sendPrompt(item.text, files, item.agentMention, item.scheduledTask && scheduledPromptMetadata(item.scheduledTask));
    return undefined;
  }
  async function tick(id: string) {
    if (!connected()) return;
    const first = head(state, id);
    if (!first) return;
    const pending = first.item;
    const active = await request('/api/session/active').catch(() => null);
    let ready = idle(active, id);
    if (ready === undefined) {
      const page = await request(`/api/session/${encodeURIComponent(id)}/message`, { directory: first.directory, query: { limit: '2' } }).catch(() => null);
      ready = idle(active, id, page ?? null, boot);
    }
    if (ready === null) {
      if (!pending.scheduledTask) return arm(id, failures.firstDelayMs());
      let message = 'OpenCode did not report the session state';
      try { await validateScheduledTaskTarget?.(pending.scheduledTask.projectId, id); } catch (error) {
        message = failureMessage(error);
        if (hasReadableFields(error) && (error.statusCode === 404 || error.statusCode === 409)) return outcome(state, id, pending, 'failed', message);
      }
      if (queues.get(id)?.items[0]?.id === pending.id) outcome(state, id, pending, 'retry', message);
      return;
    }
    if (!ready) return;
    const claimed = head(state, id, pending.id);
    if (!claimed) return;
    const { item } = claimed;
    try {
      if (item.scheduledTask) await sends.checkBeforeRouting(id, claimed.directory, { ...item, scheduledTask: item.scheduledTask });
      const result = await dispatch(id, claimed);
      outcome(state, id, item, 'sent');
      if (!item.action) { try { onPromptSent?.(id); } catch { void 0; } }
      if (result?.admittedEarlier) arm(id);
      console.log(`[message-queue] dispatched queued ${item.action ?? 'message'} to ${id}`);
    } catch (error) {
      sending.delete(id);
      const final = item.scheduledTask && sends.isFinal(item, error);
      outcome(state, id, item, final ? 'failed' : 'retry', failureMessage(error), error instanceof UnconfirmedCompactError);
    } finally { sends.finish(item); }
  }
  function processPayload(value: Parameters<Runtime['processPayload']>[0]) { if (!stopped) event(state, value); }
  return {
    load, snapshot: () => ({ revision, sessions: keys().map(sessionSnapshot) }), sessionSnapshot,
    async enqueue(raw, dir, input, key) {
      const id = session(raw);
      if (!isString(dir) || !dir.trim()) throw new TypeError('directory is required');
      const value = parseQueuedItemInput(input);
      const client = key === undefined ? undefined : parseClientKey(key);
      await load();
      return append(state, id, dir.trim(), value, client);
    },
    async cancelScheduledTask(project, task) {
      await load();
      for (const id of queues.keys()) edit(state, id, 'scheduled', project, task);
    },
    async remove(raw, key) { const id = session(raw); await load(); return edit(state, id, 'remove', key); },
    async cancelEnqueue(raw, key) { const id = session(raw); await load(); return edit(state, id, 'cancel', key); },
    async take(raw, key) { const id = session(raw); await load(); return edit(state, id, 'take', key); },
    async takeAll(raw) { const id = session(raw); await load(); return edit(state, id, 'takeAll'); },
    async reorder(raw, value) { const id = session(raw); const ids = orderIds(value); await load(); return edit(state, id, 'reorder', ids); },
    async clear(raw) { const id = session(raw); await load(); return edit(state, id, 'clear'); },
    release: id => arm(id), processPayload,
    start() {
      const detach = hub.attach(globalEventHub, { onPayload: processPayload, onConnect: () => reconcile(true) });
      void load().then(async () => { await (options.deliveryHoldReady ?? Promise.resolve()); reconcile(false); })
        .catch(error => console.warn('[message-queue] failed to load queue file:', failureMessage(error)));
      return detach;
    },
    stop() { stopped = true; hub.stop(); for (const id of timers.keys()) disarm(id); },
    hasLiveWork: () => Boolean(sending.size || timers.size || queues.size), flush: () => writes,
  };
};

const synthetic = binding<(item: Item, intro: typeof buildGoalIntroText) => { text: string; resume: false; id?: string; metadata?: API.QueueRecord }[]>('mqSchedule.synthetic');
const outcome = binding<(state: QueueState, id: string, item: Item, status: 'failed' | 'sent' | 'retry', cause?: string, limited?: boolean) => void>('mqSchedule.outcome');
