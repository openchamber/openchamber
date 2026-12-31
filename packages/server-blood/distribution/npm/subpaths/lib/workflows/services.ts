import { z } from 'zod';
import { isAutoModel } from '../routing/defaults.js';
import { resolveSessionDefaults } from '../scheduled-tasks/session-defaults.js';
import { createWorkflowAgentRouter } from './machine-agents.js';
import { createWorkflowRuntime, lightenWorkflowRun } from './runtime.js';
import { createWorkflowRunStore } from './store.js';
import { PR_EVENT } from './triggers/meta.js';
import { createWorkflowTriggers } from './triggers/runtime.js';
import type { TriggerEvents } from './triggers/runtime.js';
import { createTriggerStore } from './triggers/store.js';
import { createOwnReplies } from './webhooks/own-replies.js';
import { postWebhookReply } from './webhooks/reply-post.js';
import { createWorkflowWebhooks } from './webhooks/runtime.js';
import { createWebhookStore } from './webhooks/store.js';
import type * as API from '../../../contracts/lib/workflows/services.js';
import type { AgentModelRef, WorkflowQuestionChange } from '../../../contracts/lib/workflows/contracts.js';

export type WorkflowServices = ReturnType<typeof createWorkflowServices>;
type Options = Parameters<typeof API.createWorkflowServices>[0];
const projects = z.array(z.object({
  path: z.string(), defaultModel: z.unknown().optional(), defaultVariant: z.unknown().optional(), defaultAgent: z.unknown().optional(),
})).catch([]);
const failed = (what: string) => (error: { message?: string } | undefined) => console.warn(`[workflows] failed to ${what}:`, error?.message ?? error);

function defaultsReader(readSettings: Options['readSettings']) {
  return async (directory: string) => {
    const settings = await readSettings().catch(() => null);
    const project = projects.parse(settings?.projects).find(({ path }) => path === directory) ?? null;
    const { providerID, modelID, variant, agent } = resolveSessionDefaults({ settings, project });
    const model: AgentModelRef = { providerID: providerID ?? '', id: modelID ?? '', ...(variant && { variant }) };
    return { model: !providerID || !modelID || isAutoModel(model) ? null : model, agent };
  };
}

function questionRouter({ onQuestionChange, pushQuestion }: Pick<Options, 'onQuestionChange' | 'pushQuestion'>) {
  return ({ sessionId, ...change }: WorkflowQuestionChange) => {
    if (sessionId) return onQuestionChange({ ...change, sessionId });
    const sessionID = `workflow-run:${change.callId.split(':')[2] ?? ''}`;
    if (change.type === 'settled') void pushQuestion({ type: 'openchamber:page-settled', properties: { sessionID, pageID: change.callId } });
    else if (!change.restored) {
      void pushQuestion({ type: 'openchamber:page-waiting', properties: {
        sessionID, directory: change.directory ?? null, page: { id: change.callId, title: change.title ?? '' },
      } });
    }
  };
}

function triggerEvents(prWatch: Options['prWatch'], waits: Options['extensionWaits']): TriggerEvents {
  return {
    async stopRestored(owners) {
      await Promise.all([prWatch.load(), waits.load()]);
      for (const { sessionID } of prWatch.snapshot().watches) if (owners.has(sessionID)) await prWatch.unwatch(sessionID);
      for (const { sessionID } of waits.snapshot().waits) {
        if (owners.has(sessionID)) await waits.stopWaits(sessionID, undefined, { notify: false });
      }
    },
    async has(owner, source) {
      if (source === PR_EVENT) return (await prWatch.listWaits(owner)).length > 0;
      await waits.load();
      return waits.snapshot().waits.some(({ sessionID }) => sessionID === owner);
    },
    async start(sessionID, { directory, source, args }) {
      if (source === PR_EVENT) await prWatch.watch({ sessionID, directory, url: args.url });
      else await waits.startWait({ sessionID, directory, source, args });
    },
    async stop(owner, source) {
      if (source === PR_EVENT) await prWatch.unwatch(owner);
      else await waits.stopWaits(owner, undefined, { notify: false });
    },
  };
}

export const createWorkflowServices: typeof API.createWorkflowServices = ({
  dataDir, fsPromises, path, agentSessions: local, machines, readSettings, extensionWaits, prWatch, pushQuestion, onQuestionChange,
  webhooks: hookOptions, openCodeHub, ...options
}) => {
  const files = { fsPromises, path, dataDir };
  const isEnabled = options.isEnabled ?? (async () => true);
  const defaultsOf = defaultsReader(readSettings);
  const ownReplies = createOwnReplies();
  const sessions = machines ? createWorkflowAgentRouter({ local, machines }) : local;
  const runtime = createWorkflowRuntime({
    ...options, fsPromises, path,
    webhooksForcedReadOnly: hookOptions.forcesReadOnly,
    postWebhookReply: ownReplies.wrap(postWebhookReply),
    store: createWorkflowRunStore({ ...files, lighten: lightenWorkflowRun }),
    agentSessions: {
      ...sessions,
      start: async input => sessions.start(input.parentSessionId || input.forkFromSessionId ? input : { ...input, defaults: await defaultsOf(input.directory) }),
    },
    onTriggeredRunEnded: key => void triggers.drain(key),
    onQuestionChange: questionRouter({ onQuestionChange, pushQuestion }),
  });

  let ready = false;
  const triggerStore = createTriggerStore(files);
  const triggers = createWorkflowTriggers({
    store: triggerStore, saved: runtime.saved, startRun: runtime.startTriggered, openRuns: runtime.openTriggeredRuns, isEnabled,
    webhooksBlocked: hookOptions.isBlocked, webhooksForcedReadOnly: hookOptions.forcesReadOnly,
    webhookPayloads: { expand: payload => webhooks.payloads.expand(payload), release: payload => webhooks.payloads.release(payload) },
    startupReady: () => ready,
    openCodeReady: () => openCodeHub.isConnected?.() ?? true,
    events: triggerEvents(prWatch, extensionWaits),
  });
  const webhooks = createWorkflowWebhooks({
    ...hookOptions, store: createWebhookStore(files), triggerStore, saved: runtime.saved,
    fireWebhook: triggers.fireWebhook, isEnabled, isOwnReply: ownReplies.isOwnReply,
  });

  let markConnected = () => {};
  const connected = new Promise<void>(resolve => { markConnected = resolve; });
  let started = false;
  let stopped = false;
  let starting: Promise<void> | null = null;
  let unsubscribe: (() => void) | null = null;

  async function startSources() {
    if (stopped) return;
    ready = true;
    await triggers.start();
    if (stopped) return;
    started = true;
    await triggers.drainAll();
    if (!stopped) await webhooks.start();
  }
  function start() {
    if (starting) return starting;
    if (openCodeHub.isConnected?.()) markConnected();
    unsubscribe = openCodeHub.subscribeStatus(({ type }) => {
      if (type !== 'connect') return;
      markConnected();
      if (!ready || stopped) return;
      void triggers.start().then(() => triggers.drainAll()).catch(failed('resume triggers'));
      if (started) void webhooks.poll();
    });
    starting = runtime.start().catch(failed('restore runs')).then(() => connected).then(startSources).catch(failed('start triggers and webhooks'));
    return starting;
  }
  async function shutdown() {
    stopped = true;
    markConnected();
    unsubscribe?.();
    unsubscribe = null;
    webhooks.stop();
    triggers.stop();
    await runtime.shutdown();
  }
  return { ...runtime, start, shutdown, triggers, webhooks };
};
