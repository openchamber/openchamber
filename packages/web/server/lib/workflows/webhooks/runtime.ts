import crypto from 'node:crypto';

import { z } from 'zod';

import { OpenChamberControlError } from '../../openchamber-control/error.js';
import { savedFingerprint } from '../saved.js';
import type { createSavedWorkflows } from '../saved.js';
import { parseWorkflowScript } from '../script.js';
import { webhookTriggerOf } from '../triggers/meta.js';
import type { TriggerDetails, WebhookTrigger } from '../triggers/meta.js';
import { MAX_QUEUED_WEBHOOK_EVENTS } from '../triggers/runtime.js';
import type { WebhookFire, WebhookPayloads } from '../triggers/runtime.js';
import { triggerKeyOf } from '../triggers/store.js';
import type { TriggerStore } from '../triggers/store.js';
import { openSealedEvent } from './envelope.js';
import {
  deliveryFacts,
  generatesSecret,
  matchesEvents,
  needsSecret,
  newWebhookSecret,
  parseJsonBody,
  scriptBody,
  scriptHeaders,
  verifyDelivery,
} from './providers.js';
import type { InboundDelivery, JsonRecord } from './providers.js';
import { HookRelayError } from './relay-client.js';
import type { HookRelayClient } from './relay-client.js';
import type { RelayPublicJwk } from '../../relay/key-store.js';
import type { WebhookEventFile, WebhookLogEntry, WebhookRecord, WebhookStore } from './store.js';

export const MAX_WEBHOOK_BODY = 1024 * 1024;
export const WEBHOOK_RATE_PER_MINUTE = 60;
const POLL_INTERVAL_MS = 60_000;

export type WebhookVia = 'relay' | 'direct';

export interface WebhookAnswer {
  status: number;
  body: Record<string, string | number | boolean>;
  settled: boolean;
}

export interface GitHubHookParameters {
  owner: string;
  repo: string;
  hook_id?: number;
  name?: string;
  active: boolean;
  events: string[];
  config: { url: string; content_type: string; secret: string; insecure_ssl: string };
}

export interface GitHubHooksClient {
  request: (route: string, parameters: GitHubHookParameters) => Promise<{ data: { id?: number } }>;
  owner: string;
  repo: string;
  host: string;
}

interface WebhooksOptions {
  store: WebhookStore;
  triggerStore: TriggerStore;
  saved: ReturnType<typeof createSavedWorkflows>;
  fireWebhook: (key: string, payload: TriggerDetails, fingerprint: string) => Promise<WebhookFire>;
  isEnabled: () => Promise<boolean>;
  isBlocked: () => boolean;
  forcesReadOnly?: () => boolean;
  isOwnReply?: (provider: WebhookTrigger['webhook'], json: JsonRecord | null) => boolean;
  relay: HookRelayClient;
  relayBase: () => Promise<string | null>;
  identity: () => Promise<{ hostEncPubJwk: RelayPublicJwk; hostEncPrivateKey: CryptoKey }>;
  github: (directory: string) => Promise<GitHubHooksClient>;
  now?: () => number;
  timers?: { setInterval: typeof setInterval; clearInterval: typeof clearInterval };
}

const newHookId = () => crypto.randomBytes(16).toString('base64url');
const failureText = (error: Parameters<typeof String>[0]) => (error instanceof Error ? error.message : String(error));
const statusSchema = z.object({ status: z.number() });
const refSchema = z.string().min(1);
const refOf = (payload: TriggerDetails) => refSchema.safeParse(payload.ref).data ?? null;

const STATUS = {
  started: 202,
  queued: 202,
  filtered: 202,
  ping: 200,
  duplicate: 200,
  refused: 401,
  'too-large': 413,
  'rate-limited': 429,
  full: 429,
  outdated: 503,
  off: 503,
  failed: 500,
  expired: 410,
} satisfies Record<WebhookLogEntry['outcome'], number>;

export const createWorkflowWebhooks = ({
  store,
  triggerStore,
  saved,
  fireWebhook,
  isEnabled,
  isBlocked,
  forcesReadOnly = () => false,
  isOwnReply = () => false,
  relay,
  relayBase,
  identity,
  github,
  now = Date.now,
  timers = { setInterval, clearInterval },
}: WebhooksOptions) => {
  const rate = new Map<string, { minute: number; count: number }>();
  const accepting = new Map<string, Promise<unknown>>();
  let active = false;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let polling: Promise<void> | null = null;
  let pollAgain = false;
  let relayError: string | null = null;
  let syncedOn: { base: string; ids: Set<string> } | null = null;
  const isSynced = (base: string | null, hookId: string) => base !== null && syncedOn?.base === base && syncedOn.ids.has(hookId);

  const exclusiveHook = <T>(key: string, work: () => Promise<T>) => {
    const next = (accepting.get(key) ?? Promise.resolve()).then(work);
    accepting.set(key, next.catch(() => undefined));
    return next;
  };

  const log = (key: string, entry: Omit<WebhookLogEntry, 'at'>) => store.update(key, (hook) => {
    if (!hook) return { result: undefined };
    hook.log.push({ at: now(), ...entry });
    return { hook, result: undefined };
  }).catch(() => undefined);

  const approvedTrigger = async (hook: WebhookRecord): Promise<{ trigger: WebhookTrigger; fingerprint: string } | { outcome: 'off' | 'outdated'; reason: string }> => {
    const entry = await triggerStore.get(hook.key);
    if (!entry?.approved) return { outcome: 'off', reason: 'The workflow is turned off in the Workflows panel' };
    const script = await saved.read(hook.directory, hook.name).catch(() => null);
    if (script === null || savedFingerprint(script) !== entry.approved) return { outcome: 'outdated', reason: 'The workflow file changed after it was turned on' };
    const found = webhookTriggerOf(parseWorkflowScript(script).meta.triggers);
    return found ? { trigger: found.trigger, fingerprint: entry.approved } : { outcome: 'outdated', reason: 'The workflow file no longer has a webhook trigger' };
  };

  const withinRate = (hookId: string) => {
    const minute = Math.floor(now() / 60_000);
    const current = rate.get(hookId);
    const count = current?.minute === minute ? current.count : 0;
    if (count >= WEBHOOK_RATE_PER_MINUTE) return false;
    rate.set(hookId, { minute, count: count + 1 });
    return true;
  };

  const answer = async (key: string, entry: Omit<WebhookLogEntry, 'at'>, extra: WebhookAnswer['body'] = {}): Promise<WebhookAnswer> => {
    await log(key, entry);
    const body: WebhookAnswer['body'] = { ok: STATUS[entry.outcome] < 300, outcome: entry.outcome, ...extra };
    if (entry.reason) body.reason = entry.reason;
    return { status: STATUS[entry.outcome], body, settled: entry.outcome !== 'full' && entry.outcome !== 'failed' };
  };

  const acceptNow = async (hook: WebhookRecord, delivery: InboundDelivery, via: WebhookVia, relayEventId: string | null): Promise<WebhookAnswer> => {
    const base = { via };
    if (delivery.body.length > MAX_WEBHOOK_BODY) return answer(hook.key, { ...base, outcome: 'too-large', reason: `The body is over ${MAX_WEBHOOK_BODY} bytes` });
    if (!withinRate(hook.id)) return answer(hook.key, { ...base, outcome: 'rate-limited', reason: `More than ${WEBHOOK_RATE_PER_MINUTE} deliveries in a minute` });
    const found = await approvedTrigger(hook);
    if (!('trigger' in found)) return answer(hook.key, { ...base, ...found });
    if (!await isEnabled()) return answer(hook.key, { ...base, outcome: 'off', reason: 'Workflows are turned off in OpenChamber settings' });
    const { trigger, fingerprint } = found;
    const json = parseJsonBody(delivery);
    const refused = verifyDelivery(trigger.webhook, hook.secret, delivery, json, delivery.receivedAt);
    if (refused) return answer(hook.key, { ...base, outcome: 'refused', reason: refused });
    const facts = deliveryFacts(trigger.webhook, delivery, json, trigger.deliveryHeader);
    const described: Omit<WebhookLogEntry, 'at' | 'outcome'> = { ...base };
    if (facts.event) described.event = facts.action ? `${facts.event}.${facts.action}` : facts.event;
    if (facts.deliveryId) described.deliveryId = facts.deliveryId;
    if (facts.ping) return answer(hook.key, { ...described, outcome: 'ping' });
    const seenKeys = [facts.deliveryId, relayEventId ? `relay:${relayEventId}` : null].filter((key): key is string => key !== null);
    if (seenKeys.some((key) => hook.seen[key] !== undefined)) return answer(hook.key, { ...described, outcome: 'duplicate' }, { duplicate: true });
    const skipped = !matchesEvents(trigger.events, facts) ? 'Not one of the events meta.triggers lists'
      : isOwnReply(trigger.webhook, json) ? 'A comment a workflow reply on this machine posted' : null;
    if (skipped) {
      await markSeen(hook.key, seenKeys);
      return answer(hook.key, { ...described, outcome: 'filtered', reason: skipped });
    }

    const ref = crypto.randomBytes(12).toString('base64url');
    const summary: Omit<WebhookEventFile, 'headers' | 'body'> = { kind: 'webhook', provider: trigger.webhook, event: facts.event, action: facts.action, deliveryId: facts.deliveryId, receivedAt: new Date(delivery.receivedAt).toISOString(), via };
    await store.writeEvent(ref, { ...summary, headers: scriptHeaders(delivery.headers), body: scriptBody(delivery, json) });
    let fired: WebhookFire;
    try {
      fired = await fireWebhook(hook.key, { ...summary, ref, deliveryKey: facts.deliveryId ?? relayEventId ?? ref }, fingerprint);
    } catch (error) {
      fired = { outcome: 'failed', reason: failureText(error) };
    }
    if (fired.outcome !== 'started' && fired.outcome !== 'queued') {
      await store.removeEvent(ref).catch(() => undefined);
      const outcome = fired.outcome === 'disabled' ? 'off' : fired.outcome;
      return answer(hook.key, { ...described, outcome, reason: fired.reason });
    }
    await markSeen(hook.key, seenKeys).catch((error) => console.warn('[workflow-webhooks] could not record a delivery as seen:', failureText(error)));
    return fired.outcome === 'started'
      ? answer(hook.key, { ...described, outcome: 'started', runId: fired.runId }, { runId: fired.runId })
      : answer(hook.key, { ...described, outcome: 'queued', reason: `Waits for a free slot (${fired.waiting} waiting)` });
  };

  const markSeen = (key: string, seenKeys: string[]) => (seenKeys.length > 0 ? store.update(key, (hook) => {
    if (!hook) return { result: undefined };
    for (const seenKey of seenKeys) hook.seen[seenKey] = now();
    return { hook, result: undefined };
  }) : Promise.resolve());

  const accept = async (hookId: string, delivery: InboundDelivery, via: WebhookVia, relayEventId: string | null = null): Promise<WebhookAnswer> => {
    if (isBlocked()) return { status: 403, body: { ok: false, code: 'enterprise_mode', reason: 'Enterprise mode does not allow webhooks on this machine' }, settled: true };
    if (!active) return { status: 503, body: { ok: false, outcome: 'starting', reason: 'OpenChamber is starting; deliver again in a moment' }, settled: false };
    const hook = await store.byId(hookId);
    if (!hook) return { status: 404, body: { ok: false, outcome: 'unknown' }, settled: true };
    return exclusiveHook(hook.key, async (): Promise<WebhookAnswer> => {
      const fresh = await store.get(hook.key);
      if (fresh?.id !== hookId) return { status: 404, body: { ok: false, outcome: 'unknown' }, settled: true };
      return acceptNow(fresh, delivery, via, relayEventId);
    });
  };

  const payloads: WebhookPayloads = {
    expand: async (payload) => {
      const ref = refOf(payload);
      return ref ? store.readEvent(ref) : payload;
    },
    release: async (payload) => {
      const ref = refOf(payload);
      if (ref) await store.removeEvent(ref).catch(() => undefined);
    },
  };

  const isAccepting = async (hook: WebhookRecord) => !isBlocked() && await isEnabled() && 'trigger' in await approvedTrigger(hook);

  const queuedOf = async (key: string) => (await triggerStore.get(key))?.queue.filter((item) => item.payload.kind === 'webhook').length ?? 0;

  const pollOnce = async () => {
    const base = await relayBase();
    const hooks = await store.list();
    if (!base || isBlocked() || hooks.length === 0) {
      relayError = null;
      return;
    }
    const { hostEncPubJwk, hostEncPrivateKey } = await identity();
    const states = await Promise.all(hooks.map(async (hook) => ({ id: hook.id, accepting: await isAccepting(hook) })));
    let synced: Awaited<ReturnType<HookRelayClient['sync']>>;
    try {
      synced = await relay.sync(base, hostEncPubJwk, states);
    } catch (error) {
      if (!(error instanceof HookRelayError) || error.status !== 404) throw error;
      syncedOn = null;
      throw new Error('This relay has no webhook mailbox, so events can only come straight to this server', { cause: error });
    }
    syncedOn = { base, ids: new Set(states.map((state) => state.id)) };
    const { pending, dropped } = synced;
    for (const hook of hooks) {
      const count = dropped[hook.id];
      if (count) await log(hook.key, { via: 'relay', outcome: 'expired', reason: `${count} event${count === 1 ? '' : 's'} waited on the relay longer than 48 hours and ${count === 1 ? 'was' : 'were'} dropped` });
    }
    const want: Record<string, number> = {};
    for (const hook of hooks) {
      if (!pending[hook.id]) continue;
      const room = MAX_QUEUED_WEBHOOK_EVENTS - await queuedOf(hook.key);
      if (room > 0) want[hook.id] = room;
    }
    if (Object.keys(want).length === 0) return;
    const events = await relay.collect(base, want);
    const serverId = await relay.serverId();
    const settled: string[] = [];
    for (const event of events) {
      let delivery: InboundDelivery;
      try {
        delivery = await openSealedEvent(Buffer.from(event.blob, 'base64url'), `${serverId}.${event.hookId}.${event.id}`, hostEncPrivateKey);
      } catch (error) {
        const hook = hooks.find((candidate) => candidate.id === event.hookId);
        if (hook) await log(hook.key, { via: 'relay', outcome: 'failed', reason: `The event could not be opened: ${failureText(error)}` });
        settled.push(event.id);
        continue;
      }
      const result = await accept(event.hookId, delivery, 'relay', event.id);
      if (result.settled) settled.push(event.id);
    }
    if (settled.length > 0) await relay.ack(base, settled);
  };

  const poll = async (): Promise<void> => {
    if (!active) return undefined;
    if (polling) {
      pollAgain = true;
      return polling;
    }
    polling = (async () => {
      do {
        pollAgain = false;
        try {
          await pollOnce();
          relayError = null;
        } catch (error) {
          relayError = failureText(error);
          console.warn('[workflow-webhooks] could not collect from the relay:', relayError);
        }
      } while (pollAgain);
    })().finally(() => { polling = null; });
    return polling;
  };

  const startPolling = async () => {
    if (!active) return;
    const any = (await store.list()).length > 0;
    if (any && !pollTimer) {
      pollTimer = timers.setInterval(() => void poll(), POLL_INTERVAL_MS);
      pollTimer.unref?.();
    } else if (!any && pollTimer) {
      timers.clearInterval(pollTimer);
      pollTimer = null;
    }
    await poll();
  };

  const scriptOf = async (directory: string, name: string) => {
    const script = await saved.read(directory, name);
    return { script, found: webhookTriggerOf(parseWorkflowScript(script).meta.triggers) };
  };

  const onApprovalChanged = async (directory: string, name: string) => {
    const key = triggerKeyOf(directory, name);
    const entry = await triggerStore.get(key);
    if (entry?.approved) {
      const { found } = await scriptOf(directory, name).catch(() => ({ found: null }));
      if (found) {
        await store.update(key, (hook) => (hook ? { result: undefined } : {
          hook: { key, directory, name, id: newHookId(), secret: generatesSecret(found.trigger.webhook) ? newWebhookSecret() : null, createdAt: now(), log: [], seen: {} },
          result: undefined,
        }));
      }
    }
    await startPolling();
  };

  const hookOf = async (directory: string, name: string) => {
    const hook = await store.get(triggerKeyOf(directory, name));
    if (!hook) throw new OpenChamberControlError(`${name} has no webhook on this machine yet: turn it on in the Workflows panel first`, 404);
    return hook;
  };

  const relayUrlOf = async (hook: WebhookRecord) => {
    const base = await relayBase();
    return isSynced(base, hook.id) ? `${base}/h/${await relay.serverId()}/${hook.id}` : null;
  };

  const githubEvents = (trigger: WebhookTrigger) => {
    const names = [...new Set((trigger.events ?? []).map((event) => event.split('.')[0] ?? event))];
    return names.length > 0 ? names : ['*'];
  };

  const githubConfig = async (hook: WebhookRecord) => {
    const url = await relayUrlOf(hook);
    if (!url) throw new OpenChamberControlError('The relay is not available on this machine, so GitHub has no address to send to', 409);
    if (!hook.secret) throw new OpenChamberControlError('This webhook has no secret yet', 409);
    return { url, content_type: 'json', secret: hook.secret, insecure_ssl: '0' };
  };

  const registerOnGitHub = async ({ directory, name }: { directory: string; name: string }) => {
    if (isBlocked()) throw new OpenChamberControlError('Enterprise mode does not allow webhooks on this machine', 403);
    const hook = await hookOf(directory, name);
    const { found } = await scriptOf(directory, name);
    if (found?.trigger.webhook !== 'github') throw new OpenChamberControlError(`${name} has no github webhook trigger`, 400);
    const client = await github(directory);
    const config = await githubConfig(hook);
    const events = githubEvents(found.trigger);
    let hookId = hook.github && hook.github.owner === client.owner && hook.github.repo === client.repo && hook.github.host === client.host ? hook.github.hookId : null;
    if (hookId !== null) {
      try {
        await client.request('PATCH /repos/{owner}/{repo}/hooks/{hook_id}', { owner: client.owner, repo: client.repo, hook_id: hookId, active: true, events, config });
      } catch (error) {
        if (statusSchema.safeParse(error).data?.status !== 404) throw error;
        hookId = null;
      }
    }
    if (hookId === null) {
      const created = await client.request('POST /repos/{owner}/{repo}/hooks', { owner: client.owner, repo: client.repo, name: 'web', active: true, events, config });
      const id = created.data.id;
      if (id === undefined) throw new OpenChamberControlError('GitHub did not answer with a webhook id', 502);
      hookId = id;
    }
    const registered = { owner: client.owner, repo: client.repo, host: client.host, hookId };
    await store.update(hook.key, (stored) => (stored ? { hook: { ...stored, github: registered }, result: undefined } : { result: undefined }));
    return { repository: `${client.owner}/${client.repo}`, events };
  };

  const rotate = async ({ directory, name }: { directory: string; name: string }) => {
    const hook = await hookOf(directory, name);
    const { found } = await scriptOf(directory, name).catch(() => ({ found: null }));
    const provider = found?.trigger.webhook ?? 'generic';
    const newId = newHookId();
    const rotated = await exclusiveHook(hook.key, () => store.update(hook.key, (stored) => (stored ? {
      hook: { ...stored, id: newId, secret: generatesSecret(provider) ? newWebhookSecret() : null, seen: {}, log: [...stored.log, { at: now(), outcome: 'off' as const, reason: 'The address and secret were replaced; the old ones no longer work' }] },
      result: true,
    } : { result: false })));
    if (!rotated) throw new OpenChamberControlError(`${name} has no webhook on this machine`, 404);
    await startPolling();
    await poll();
    let githubError: string | null = null;
    const base = await relayBase();
    if (base && !isSynced(base, newId)) githubError = `The relay has not taken the new address yet${relayError ? `: ${relayError}` : ''}`;
    else if (hook.github && provider === 'github') {
      await registerOnGitHub({ directory, name }).catch((error) => { githubError = failureText(error); });
    }
    return { ok: true, githubError };
  };

  const setSecret = async ({ directory, name, secret }: { directory: string; name: string; secret: string }) => {
    const hook = await hookOf(directory, name);
    await exclusiveHook(hook.key, () => store.update(hook.key, (stored) => (stored ? { hook: { ...stored, secret }, result: undefined } : { result: undefined })));
    return { ok: true };
  };

  const describe = async (directory: string) => {
    const hooks = (await store.list()).filter((hook) => hook.directory === directory);
    const base = await relayBase().catch(() => null);
    const serverId = base ? await relay.serverId().catch(() => null) : null;
    return new Map(await Promise.all(hooks.map(async (hook) => {
      const { found } = await scriptOf(directory, hook.name).catch(() => ({ found: null }));
      const provider = found?.trigger.webhook ?? null;
      return [hook.name, {
        provider,
        relayUrl: serverId && isSynced(base, hook.id) ? `${base}/h/${serverId}/${hook.id}` : null,
        directPath: `/api/hooks/${hook.id}`,
        secret: hook.secret,
        secretFromService: provider !== null && needsSecret(provider) && !generatesSecret(provider),
        readOnly: found?.trigger.readOnly === true || forcesReadOnly(),
        github: hook.github ? `${hook.github.owner}/${hook.github.repo}` : null,
        blocked: isBlocked(),
        relayError,
        log: [...hook.log].reverse(),
      }] as const;
    })));
  };

  const start = async () => {
    const queued = new Set<string>();
    for (const entry of await triggerStore.list()) {
      for (const item of entry.queue) {
        const ref = refOf(item.payload);
        if (ref) queued.add(ref);
      }
    }
    for (const id of await store.eventIds()) if (!queued.has(id)) await store.removeEvent(id).catch(() => undefined);
    active = true;
    await startPolling();
  };

  const stop = () => {
    active = false;
    if (pollTimer) timers.clearInterval(pollTimer);
    pollTimer = null;
  };

  return { accept, payloads, poll, onApprovalChanged, rotate, setSecret, registerOnGitHub, describe, start, stop };
};

export type WorkflowWebhooks = ReturnType<typeof createWorkflowWebhooks>;
