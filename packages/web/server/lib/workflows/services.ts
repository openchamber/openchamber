import type fs from 'node:fs/promises';
import type pathModule from 'node:path';
import { z } from 'zod';

import type { createExtensionWaitsRuntime } from '../extension-waits/runtime.js';
import type { createPrWatchRuntime } from '../pr-watch/runtime.js';
import { isAutoModel } from '../routing/defaults.js';
import { resolveSessionDefaults } from '../scheduled-tasks/session-defaults.js';
import type { SessionDefaultSettings } from '../scheduled-tasks/session-defaults.js';
import type { AgentModelRef, WorkflowQuestionChange, WorkflowRuntimeOptions } from './contracts.js';
import { createWorkflowAgentRouter } from './machine-agents.js';
import type { MachineAgentPort } from './machine-agents.js';
import { createWorkflowRuntime, lightenWorkflowRun } from './runtime.js';
import { admitRuns, type RefuseRun } from './admission.js';
import { createWorkflowRunStore } from './store.js';
import { PR_EVENT } from './triggers/meta.js';
import { createWorkflowTriggers } from './triggers/runtime.js';
import type { TriggerEvents } from './triggers/runtime.js';
import { createTriggerStore } from './triggers/store.js';
import { createOwnReplies } from './webhooks/own-replies.js';
import { postWebhookReply } from './webhooks/reply-post.js';
import { createWorkflowWebhooks } from './webhooks/runtime.js';
import type { createWebhookServerOptions } from './webhooks/server-options.js';
import { createWebhookStore } from './webhooks/store.js';
import type { GlobalStreamStatus } from '../event-stream/global-hub.js';

const RUN_QUESTION_PREFIX = 'workflow-run:';
const questionSessionOf = (pageId: string) => `${RUN_QUESTION_PREFIX}${pageId.split(':')[2] ?? ''}`;

type QuestionPush =
  | { type: 'openchamber:page-waiting'; properties: { sessionID: string; directory: string | null; page: { id: string; title: string } } }
  | { type: 'openchamber:page-settled'; properties: { sessionID: string; pageID: string } };

interface WorkflowServicesOptions extends Pick<WorkflowRuntimeOptions, 'agentSessions' | 'broadcast' | 'isEnabled' | 'startsWithoutApproval' | 'onWorkChanged'> {
  onQuestionChange: (change: WorkflowQuestionChange & { sessionId: string }) => void;
  pushQuestion: (event: QuestionPush) => Promise<void>;
  dataDir: string;
  fsPromises: typeof fs;
  path: typeof pathModule;
  postSynthetic: WorkflowRuntimeOptions['postSynthetic'];
  readSettings: () => Promise<(SessionDefaultSettings & { projects?: unknown }) | null>;
  extensionWaits: ReturnType<typeof createExtensionWaitsRuntime>;
  prWatch: ReturnType<typeof createPrWatchRuntime>;
  webhooks: ReturnType<typeof createWebhookServerOptions>;
  openCodeHub: {
    subscribeStatus: (subscriber: (status: GlobalStreamStatus) => void) => () => void;
    isConnected?: () => boolean;
  };
  machines?: () => MachineAgentPort | null;
  refuseRun?: RefuseRun | undefined;
}

const projectsSchema = z.array(z.object({ path: z.string(), defaultModel: z.unknown().optional(), defaultVariant: z.unknown().optional(), defaultAgent: z.unknown().optional() })).catch([]);

export const createWorkflowServices = ({ dataDir, fsPromises, path, agentSessions: localAgentSessions, machines, readSettings, extensionWaits, prWatch, refuseRun, pushQuestion, onQuestionChange, webhooks: webhookOptions, openCodeHub, ...options }: WorkflowServicesOptions) => {
  const defaultsOf = async (directory: string) => {
    const settings = await readSettings().catch(() => null);
    const project = projectsSchema.parse(settings?.projects).find((entry) => entry.path === directory) ?? null;
    const { providerID, modelID, variant, agent } = resolveSessionDefaults({ settings, project });
    const model: AgentModelRef = { providerID: providerID ?? '', id: modelID ?? '' };
    if (!providerID || !modelID || isAutoModel(model)) return { model: null, agent };
    if (variant) model.variant = variant;
    return { model, agent };
  };

  const ownReplies = createOwnReplies();
  const agentSessions = machines ? createWorkflowAgentRouter({ local: localAgentSessions, machines }) : localAgentSessions;
  const runtime = admitRuns(createWorkflowRuntime({
    ...options,
    webhooksForcedReadOnly: webhookOptions.forcesReadOnly,
    postWebhookReply: ownReplies.wrap(postWebhookReply),
    store: createWorkflowRunStore({ fsPromises, path, dataDir, lighten: lightenWorkflowRun }),
    agentSessions: {
      ...agentSessions,
      start: async (input) => agentSessions.start(input.parentSessionId || input.forkFromSessionId ? input : { ...input, defaults: await defaultsOf(input.directory) }),
    },
    onTriggeredRunEnded: (key) => void triggers.drain(key),
    onQuestionChange: (change) => {
      if (change.sessionId) return onQuestionChange({ ...change, sessionId: change.sessionId });
      if (change.type === 'settled') return void pushQuestion({ type: 'openchamber:page-settled', properties: { sessionID: questionSessionOf(change.callId), pageID: change.callId } });
      if (change.restored) return undefined;
      return void pushQuestion({ type: 'openchamber:page-waiting', properties: { sessionID: questionSessionOf(change.callId), directory: change.directory ?? null, page: { id: change.callId, title: change.title ?? '' } } });
    },
    fsPromises,
    path,
  }), refuseRun);

  const events: TriggerEvents = {
    stopRestored: async (owners) => {
      await Promise.all([prWatch.load(), extensionWaits.load()]);
      for (const { sessionID } of prWatch.snapshot().watches) {
        if (owners.has(sessionID)) await prWatch.unwatch(sessionID);
      }
      for (const { sessionID } of extensionWaits.snapshot().waits) {
        if (owners.has(sessionID)) await extensionWaits.stopWaits(sessionID, undefined, { notify: false });
      }
    },
    has: async (owner, source) => {
      if (source === PR_EVENT) return (await prWatch.listWaits(owner)).length > 0;
      await extensionWaits.load();
      return extensionWaits.snapshot().waits.some((wait) => wait.sessionID === owner);
    },
    start: async (owner, { directory, source, args }) => {
      if (source === PR_EVENT) await prWatch.watch({ sessionID: owner, directory, url: args.url });
      else await extensionWaits.startWait({ sessionID: owner, directory, source, args });
    },
    stop: async (owner, source) => {
      if (source === PR_EVENT) await prWatch.unwatch(owner);
      else await extensionWaits.stopWaits(owner, undefined, { notify: false });
    },
  };

  let triggerStartupReady = false;
  const triggerStore = createTriggerStore({ fsPromises, path, dataDir });
  const triggers = createWorkflowTriggers({
    store: triggerStore,
    webhooksBlocked: webhookOptions.isBlocked,
    webhooksForcedReadOnly: webhookOptions.forcesReadOnly,
    webhookPayloads: {
      expand: (payload) => webhooks.payloads.expand(payload),
      release: (payload) => webhooks.payloads.release(payload),
    },
    saved: runtime.saved,
    startRun: runtime.startTriggered,
    openRuns: runtime.openTriggeredRuns,
    isEnabled: options.isEnabled ?? (async () => true),
    startupReady: () => triggerStartupReady,
    openCodeReady: () => openCodeHub.isConnected?.() ?? true,
    events,
  });

  const isEnabled = options.isEnabled ?? (async () => true);
  const webhooks = createWorkflowWebhooks({
    ...webhookOptions,
    store: createWebhookStore({ fsPromises, path, dataDir }),
    triggerStore,
    saved: runtime.saved,
    fireWebhook: triggers.fireWebhook,
    isEnabled,
    isOwnReply: ownReplies.isOwnReply,
  });

  let markOpenCodeConnected = () => {};
  const openCodeConnected = new Promise<void>((resolve) => { markOpenCodeConnected = resolve; });
  let started = false;
  let stopped = false;
  let startPromise: Promise<void> | null = null;
  let unsubscribeOpenCode: (() => void) | null = null;

  const start = () => {
    if (startPromise) return startPromise;
    if (openCodeHub.isConnected?.()) markOpenCodeConnected();
    unsubscribeOpenCode = openCodeHub.subscribeStatus((status) => {
      if (status.type !== 'connect') return;
      markOpenCodeConnected();
      if (!triggerStartupReady || stopped) return;
      void triggers.start().then(() => triggers.drainAll())
        .catch((error) => console.warn('[workflows] failed to resume triggers:', error?.message ?? error));
      if (started) void webhooks.poll();
    });
    startPromise = runtime.start()
      .catch((error) => console.warn('[workflows] failed to restore runs:', error?.message ?? error))
      .then(() => openCodeConnected)
      .then(async () => {
        if (stopped) return;
        triggerStartupReady = true;
        await triggers.start();
        if (stopped) return;
        started = true;
        await triggers.drainAll();
        if (stopped) return;
        await webhooks.start();
      })
      .catch((error) => console.warn('[workflows] failed to start triggers and webhooks:', error?.message ?? error));
    return startPromise;
  };

  const shutdown = async () => {
    stopped = true;
    markOpenCodeConnected();
    unsubscribeOpenCode?.();
    unsubscribeOpenCode = null;
    webhooks.stop();
    triggers.stop();
    await runtime.shutdown();
  };

  return { ...runtime, start, shutdown, triggers, webhooks };
};

export type WorkflowServices = ReturnType<typeof createWorkflowServices>;
