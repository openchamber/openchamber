import { afterEach, beforeEach, describe, expect, jest, mock, setSystemTime, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { z } from 'zod';
import { OpenCode } from '@opencode/client';
import type { Agent, Message, Session } from '@/lib/opencode/model';
import type { SlashRoute } from '@/sync/send-message-options';
import { createMessageQueueTarget, getMessageQueueKey, migrateMessageQueueState, useMessageQueueStore, type QueuedMessage } from '../stores/messageQueueStore';
import { CHAT_DRAFTS_STORAGE_KEY, writeChatDraft } from '@/lib/chatDraftPersistence';
import { claimQueuedDelivery, markQueuedSentByHand } from '../stores/messageQueuePanels';
import { flushDeferredStorage, getSafeStorage } from '../stores/utils/safeStorage';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useSkillsStore } from '@/stores/useSkillsStore';
import { useCommandsStore } from '@/stores/useCommandsStore';
import { normalizeOpencodeError, opencodeClient } from '@/lib/opencode/client';
import { ChildStoreManager } from '@/sync/child-store';
import { SessionMessageLoader } from '@/sync/session-message-loader';
import { SyncRuntimeContext, type SyncRuntime } from '@/sync/sync-runtime-context';
import { setSyncRefs } from '@/sync/sync-refs';
import { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { useSelectionStore } from '@/sync/selection-store';
import { sendQueuedToNewChat } from '@/components/chat/composer/input/sendQueuedToNewChat';
import { toast } from '@/components/ui';

let visibleAgents: Agent[] = [];
const sendMessageCalls: unknown[][] = [];
// `leave` runs the send's requestLeaving, as the real send does right before its request goes out.
type SendResult = (leave: () => Promise<void>) => Promise<void>;
const leaveThenResolve: SendResult = (leave) => leave();
let sendMessageResult: SendResult = leaveThenResolve;
const sendProgressSchema = z.object({ progress: z.object({ requestLeaving: z.custom<() => Promise<void>>((value) => value instanceof Function) }).optional() });
const sendSkillsSchema = z.object({
  skills: z.object({
    names: z.array(z.string()),
    instructionFor: z.custom<(names: readonly string[]) => string | null>((value) => value instanceof Function),
  }),
});

const getVisibleAgentsMock = mock(() => visibleAgents);

mock.module('@/stores/useConfigStore', () => ({
  useConfigStore: {
    getState: () => ({
      getVisibleAgents: getVisibleAgentsMock,
    }),
  },
}));

mock.module('@/sync/session-ui-store', () => ({
  useSessionUIStore: {
    getState: () => ({
      sendMessage: (...args: unknown[]) => {
        sendMessageCalls.push(args);
        const progress = sendProgressSchema.safeParse(args[9]).data?.progress;
        return sendMessageResult(async () => { await progress?.requestLeaving(); });
      },
      sessionAbortFlags: new Map(),
      markSessionAsOpenChamberCreated: () => {},
    }),
  },
}));

import {
  buildQueuedAutoSendPayload,
  createQueuedAutoSendRetryScheduler,
  getQueuedAutoSendRetryDelayMs,
  isQueuedAutoSendBackedOff,
  resolveQueuedSessionStatusType,
  runQueuedAutoSendAction,
  sendQueuedAutoSendPayload,
  shouldDispatchQueuedAutoSend,
  useQueuedMessageAutoSend,
} from './useQueuedMessageAutoSend';

test('a VS Code queued compaction applies its captured model only when the foreground queue dispatches it', async () => {
  const calls: unknown[][] = [];
  const requestLeaving = async () => {};
  const queued: QueuedMessage = {
    id: 'queued-1', content: '/compact', text: '', createdAt: 1, action: 'compact',
    actionId: 'msg_00000000compact',
    actionSelection: 'captured',
    sendConfig: { providerID: 'provider', modelID: 'model', variant: 'high' },
  };
  const payload = buildQueuedAutoSendPayload([queued]);
  if (!payload) throw new Error('queued compaction payload missing');
  await runQueuedAutoSendAction(
    { runtimeKey: getRuntimeKey(), sessionId: 'session', directory: '/repo' },
    payload,
    requestLeaving,
    async (...args) => { calls.push(args); },
  );
  expect(calls).toEqual([[
    'session', { providerID: 'provider', modelID: 'model', variant: 'high' }, '/repo',
    { id: 'msg_00000000compact', mode: 'queue', selection: 'captured', requestLeaving },
  ]]);
});

test('a VS Code queued compaction refuses a stale runtime before switching a model or compacting', async () => {
  const original = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() };
  const calls: unknown[][] = [];
  const payload = buildQueuedAutoSendPayload([{
    id: 'queued-stale', content: '/compact', text: '', createdAt: 1, action: 'compact',
    actionId: 'msg_00000000stale', actionSelection: 'captured',
    sendConfig: { providerID: 'provider', modelID: 'model-b', variant: 'high' },
  }]);
  if (!payload) throw new Error('queued compaction payload missing');
  const target = { runtimeKey: original.runtimeKey, sessionId: 'session', directory: '/repo' };
  useMessageQueueStore.setState({
    queuedMessages: { [getMessageQueueKey(target)]: [{
      id: 'queued-stale', content: '/compact', text: '', createdAt: 1, action: 'compact',
      actionId: 'msg_00000000stale', actionSelection: 'captured',
      sendConfig: { providerID: 'provider', modelID: 'model-b', variant: 'high' },
    }] },
  });
  try {
    switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime-b.test', runtimeKey: 'runtime-b' });
    expect(() => runQueuedAutoSendAction(
      target,
      payload,
      async () => {},
      async (...args) => { calls.push(args); },
    )).toThrow('another runtime');
    expect(calls).toEqual([]);
    expect(useMessageQueueStore.getState().getQueueForTarget(target).map((item) => item.id)).toEqual(['queued-stale']);
    expect(useMessageQueueStore.getState().getQueueForTarget({ ...target, runtimeKey: 'runtime-b' })).toEqual([]);
  } finally {
    useMessageQueueStore.setState({ queuedMessages: {} });
    switchRuntimeEndpoint(original);
  }
});

describe('queued auto-send retry scheduler', () => {
  test('wakes the queue when backoff expires', () => {
    const callbacks = new Map<number, () => void>();
    let nextTimer = 0;
    let wakeups = 0;
    const scheduler = createQueuedAutoSendRetryScheduler(
      () => { wakeups += 1; },
      () => 1_000,
      (callback, delay) => {
        callbacks.set(++nextTimer, callback);
        expect(delay).toBe(500);
        return nextTimer as unknown as ReturnType<typeof setTimeout>;
      },
      (timer) => { callbacks.delete(timer as unknown as number); },
    );

    scheduler.schedule(1_500);
    expect(callbacks.size).toBe(1);
    callbacks.values().next().value?.();
    expect(wakeups).toBe(1);
  });

  test('keeps the earliest retry and cancels it on dispose', () => {
    const callbacks = new Map<number, () => void>();
    let nextTimer = 0;
    const delays: number[] = [];
    const scheduler = createQueuedAutoSendRetryScheduler(
      () => undefined,
      () => 1_000,
      (callback, delay) => {
        callbacks.set(++nextTimer, callback);
        delays.push(delay);
        return nextTimer as unknown as ReturnType<typeof setTimeout>;
      },
      (timer) => { callbacks.delete(timer as unknown as number); },
    );

    scheduler.schedule(3_000);
    scheduler.schedule(4_000);
    scheduler.schedule(2_000);

    expect(delays).toEqual([2_000, 1_000]);
    expect(callbacks.size).toBe(1);
    scheduler.dispose();
    expect(callbacks.size).toBe(0);
  });
});

describe('shouldDispatchQueuedAutoSend', () => {
  test('dispatches only after an active session becomes idle', () => {
    expect(shouldDispatchQueuedAutoSend('busy', 'idle', false)).toBe(true);
    expect(shouldDispatchQueuedAutoSend('retry', 'idle', false)).toBe(true);
  });

  test('does not dispatch when idle is only first seen or status is missing', () => {
    expect(shouldDispatchQueuedAutoSend(undefined, 'idle', false)).toBe(false);
    expect(shouldDispatchQueuedAutoSend('idle', 'idle', false)).toBe(false);
  });

  test('dispatches when idle→idle and queue has items', () => {
    expect(shouldDispatchQueuedAutoSend('idle', 'idle', true)).toBe(true);
  });
});

describe('queued auto-send retry backoff', () => {
  test('delay grows exponentially and is capped', () => {
    expect(getQueuedAutoSendRetryDelayMs(1)).toBe(2000);
    expect(getQueuedAutoSendRetryDelayMs(2)).toBe(4000);
    expect(getQueuedAutoSendRetryDelayMs(3)).toBe(8000);
    expect(getQueuedAutoSendRetryDelayMs(10)).toBe(60000);
    expect(getQueuedAutoSendRetryDelayMs(100)).toBe(60000);
  });

  test('backs off only the failed message within its window', () => {
    const failure = { messageId: 'queued-1', failures: 1, nextAttemptAt: 10_000 };

    expect(isQueuedAutoSendBackedOff(failure, 'queued-1', 9_999)).toBe(true);
    expect(isQueuedAutoSendBackedOff(failure, 'queued-1', 10_000)).toBe(false);
    expect(isQueuedAutoSendBackedOff(failure, 'queued-2', 9_999)).toBe(false);
    expect(isQueuedAutoSendBackedOff(undefined, 'queued-1', 0)).toBe(false);
  });
});

describe('resolveQueuedSessionStatusType', () => {
  const DIRECTORY = '/repo';
  const session = (id: string, parentID: string): Session => ({
    id, parentID, projectID: 'project', directory: DIRECTORY, title: id, cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  });

  const assistantMessage = (id: string, completed?: number): Message => ({
    id,
    role: 'assistant',
    sessionID: 'ses_1',
    time: { created: 1, ...(completed !== undefined ? { completed } : {}) },
  } as Message);

  let childStores: ChildStoreManager;

  beforeEach(() => {
    childStores = new ChildStoreManager();
    const store = childStores.ensureChild(DIRECTORY, { bootstrap: false });
    store.setState({ status: 'complete', session_status: {}, message: {} });
    setSyncRefs({} as never, childStores, DIRECTORY);
  });

  test('treats a session with an in-flight assistant turn as busy even when the status entry is missing', () => {
    // The server status map only lists busy/retry sessions, so a missed busy
    // event leaves NO status entry while the turn is still streaming. The
    // queue gate must not read that absence as idle: queued prompts would be
    // dispatched into the running turn and merged into one model response.
    childStores.ensureChild(DIRECTORY, { bootstrap: false }).setState({
      message: { ses_1: [assistantMessage('msg_streaming')] },
    });

    expect(resolveQueuedSessionStatusType('ses_1', DIRECTORY)).toBe('busy');
  });

  test('resolves an explicit busy or retry status entry', () => {
    const store = childStores.ensureChild(DIRECTORY, { bootstrap: false });
    store.setState({ session_status: { ses_1: { type: 'busy' } } });
    expect(resolveQueuedSessionStatusType('ses_1', DIRECTORY)).toBe('busy');
    store.setState({ session_status: { ses_1: { type: 'retry', attempt: 2, message: 'boom', next: 30 } } });
    expect(resolveQueuedSessionStatusType('ses_1', DIRECTORY)).toBe('retry');
  });

  test('resolves idle when the trailing assistant message has completed', () => {
    const store = childStores.ensureChild(DIRECTORY, { bootstrap: false });
    store.setState({ message: { ses_1: [assistantMessage('msg_done', 5)] } });
    expect(resolveQueuedSessionStatusType('ses_1', DIRECTORY)).toBe('idle');
  });

  test('resolves an idle parent as idle while its background subagents run', () => {
    const store = childStores.ensureChild(DIRECTORY, { bootstrap: false });
    store.setState({
      session: [session('ses_child', 'ses_1'), session('ses_grandchild', 'ses_child')],
      session_status: { ses_child: { type: 'busy' }, ses_grandchild: { type: 'busy' } },
    });
    expect(resolveQueuedSessionStatusType('ses_1', DIRECTORY)).toBe('idle');
  });

  test('resolves an explicit idle entry and unknown sessions as idle', () => {
    const store = childStores.ensureChild(DIRECTORY, { bootstrap: false });
    store.setState({ session_status: { ses_1: { type: 'idle' } } });
    expect(resolveQueuedSessionStatusType('ses_1', DIRECTORY)).toBe('idle');
    expect(resolveQueuedSessionStatusType('ses_unknown', DIRECTORY)).toBe('idle');
  });
});

describe('buildQueuedAutoSendPayload', () => {
  beforeEach(() => {
    visibleAgents = [];
    sendMessageCalls.length = 0;
  });

  test('returns only the first queued message for auto-send', () => {
    const queue: QueuedMessage[] = [
      {
        id: 'queued-1',
        content: 'first queued message',
        text: 'first queued message',
        createdAt: 1,
      },
      {
        id: 'queued-2',
        content: 'second queued message',
        text: 'second queued message',
        createdAt: 2,
      },
    ];

    const payload = buildQueuedAutoSendPayload(queue);

    expect(payload).not.toBeNull();
    expect(payload?.queuedMessageId).toBe('queued-1');
    expect(payload?.primaryText).toBe('first queued message');
    expect(payload?.primaryAttachments).toEqual([]);
  });

  test('delivers the captured mention and context instead of re-parsing the content', () => {
    const metadata = { openchamberContext: { kind: 'repository-issue' as const, number: 3, title: 'Bug', url: 'https://x/issues/3' } };
    const queue: QueuedMessage[] = [
      {
        id: 'queued-mention',
        content: '@Builder please take this',
        text: 'please take this',
        agentMention: 'Builder',
        context: [
          { kind: 'context', text: 'issue body', metadata },
          { kind: 'instruction', text: 'use the skill' },
        ],
        createdAt: 1,
      },
    ];

    const payload = buildQueuedAutoSendPayload(queue);

    expect(payload).not.toBeNull();
    expect(payload?.agentMentionName).toBe('Builder');
    expect(payload?.primaryText).toBe('please take this');
    expect(payload?.additionalParts).toEqual([
      { text: 'issue body', synthetic: true, metadata },
      { text: 'use the skill', synthetic: true },
    ]);
  });

  test('preserves attachment-only queued messages as sendable payloads', () => {
    const queue: QueuedMessage[] = [
      {
        id: 'queued-attachments',
        content: '',
        text: '',
        createdAt: 1,
        attachments: [
          {
            id: 'file-1',
            filename: 'notes.txt',
            mimeType: 'text/plain',
            size: 5,
            source: 'local',
            file: new File(['hello'], 'notes.txt', { type: 'text/plain' }),
            dataUrl: 'data:text/plain;base64,aGVsbG8=',
          },
        ],
      },
      {
        id: 'queued-2',
        content: 'later queued message',
        text: 'later queued message',
        createdAt: 2,
      },
    ];

    const payload = buildQueuedAutoSendPayload(queue);

    expect(payload).not.toBeNull();
    expect(payload?.queuedMessageId).toBe('queued-attachments');
    expect(payload?.primaryText).toBe('');
    expect(payload?.primaryAttachments).toHaveLength(1);
    expect(payload?.primaryAttachments[0]?.filename).toBe('notes.txt');
  });

  test('retains raw queued content and attachments for history submissions', async () => {
    const attachment = {
      id: 'file-1',
      filename: 'notes.txt',
      mimeType: 'text/plain',
      size: 5,
      source: 'local' as const,
      file: new File(['hello'], 'notes.txt', { type: 'text/plain' }),
      dataUrl: 'data:text/plain;base64,aGVsbG8=',
    };

    const payload = buildQueuedAutoSendPayload([
      {
        id: 'queued-raw',
        text: '/plan feature from raw queue',
        content: '/plan feature from raw queue',
        createdAt: 1,
        attachments: [attachment],
      },
    ]);

    expect(payload).not.toBeNull();
    expect(payload?.historySubmissions).toEqual([
      {
        text: '/plan feature from raw queue',
        attachmentKeys: ['local|notes.txt|text/plain|5|data'],
        restorableAttachments: [],
      },
    ]);

    await sendQueuedAutoSendPayload({
      runtimeKey: 'runtime-original',
      sessionId: 'session-original',
      directory: '/repo',
    }, {
      ...payload!,
      primaryText: 'sanitized transport text',
    }, {
      providerID: 'provider-1',
      modelID: 'model-1',
      agent: 'agent-1',
      variant: 'variant-1',
    });

    expect(sendMessageCalls[0]?.[0]).toBe('sanitized transport text');
    expect(sendMessageCalls[0]?.[9]).toEqual({
      target: {
        runtimeKey: 'runtime-original',
        sessionId: 'session-original',
        directory: '/repo',
      },
        historySubmissions: [
          {
            text: '/plan feature from raw queue',
            attachmentKeys: ['local|notes.txt|text/plain|5|data'],
            restorableAttachments: [],
          },
        ],
        queuedGoal: null,
    });
  });

  test('auto-send hands the queued skills to the send, which attaches the ones OpenCode knows', async () => {
    const payload = buildQueuedAutoSendPayload([
      { id: 'queued-skill', content: 'go $setup', text: 'go $setup', skills: ['setup'], createdAt: 1 },
    ]);
    await sendQueuedAutoSendPayload({ runtimeKey: 'runtime-original', sessionId: 'session-original', directory: '/repo' }, payload!, {
      providerID: 'provider-1',
      modelID: 'model-1',
    });

    const { skills } = sendSkillsSchema.parse(sendMessageCalls.at(-1)?.[9]);
    expect(skills.names).toEqual(['setup']);
    expect(skills.instructionFor(['setup'])).toContain('$setup');
  });

  test('auto-send targets the queued session explicitly', async () => {
    const payload = buildQueuedAutoSendPayload([
      {
        id: 'queued-1',
        content: 'queued message',
        text: 'queued message',
        createdAt: 1,
      },
    ]);

    expect(payload).not.toBeNull();
    await sendQueuedAutoSendPayload({
      runtimeKey: 'runtime-original',
      sessionId: 'session-original',
      directory: '/repo',
    }, payload!, {
      providerID: 'provider-1',
      modelID: 'model-1',
      agent: 'agent-1',
      variant: 'variant-1',
    });

    expect(sendMessageCalls.length).toBe(1);
    expect(sendMessageCalls[0]).toEqual([
      'queued message',
      'provider-1',
      'model-1',
      'agent-1',
      [],
      undefined,
      undefined,
      'variant-1',
      'normal',
      {
        target: {
          runtimeKey: 'runtime-original',
          sessionId: 'session-original',
          directory: '/repo',
        },
        historySubmissions: [
          {
            text: 'queued message',
            attachmentKeys: [],
            restorableAttachments: [],
          },
        ],
        // Queued without a goal: the composer's armed goal is not this message's.
        queuedGoal: null,
      },
    ]);
  });

  test('a message queued as a goal is sent with that goal', async () => {
    const goal = { objective: 'the whole plan', tokenBudget: 5000 };
    const payload = buildQueuedAutoSendPayload([
      { id: 'queued-goal', content: 'Implement this plan', text: 'Implement this plan', createdAt: 1, goal },
    ]);

    await sendQueuedAutoSendPayload({
      runtimeKey: 'runtime-original',
      sessionId: 'session-original',
      directory: '/repo',
    }, payload!, { providerID: 'provider-1', modelID: 'model-1' });

    expect(sendMessageCalls[0]?.[9]).toMatchObject({ queuedGoal: goal });
  });
});

describe('auto-send in VS Code editor panels, which share one stored queue', () => {
  const DIRECTORY = '/repo';
  const SESSION = 'ses_queued';
  const sendConfig = { providerID: 'provider-1', modelID: 'model-1' };
  const storedQueueSchema = z.object({
    state: z.looseObject({ queuedMessages: z.record(z.string(), z.array(z.looseObject({ id: z.string() }))) }),
    version: z.number(),
  });
  const sentIdsSchema = z.object({
    messageIds: z.object({ message: z.string(), context: z.custom<(index: number) => string>((value) => value instanceof Function) }),
    slashRoute: z.object({ kind: z.string() }),
  });
  const skill = (name: string) => ({ id: name, name, scope: 'project' as const, source: 'agents' as const, path: `${DIRECTORY}/skills/${name}/SKILL.md` });
  const knownSkills = (...names: string[]) => useSkillsStore.setState({ skillsByDirectory: { [DIRECTORY]: names.map(skill) } });
  const knownCommands = (...names: string[]) => useCommandsStore.setState({ commandsByDirectory: { [DIRECTORY]: names.map((name) => ({ name, template: `run ${name}` })) } });
  const failFirstSend = () => {
    let call = 0;
    sendMessageResult = (leave) => (call++ === 0 ? Promise.reject(new Error('offline')) : leave());
  };
  // The request left and its acknowledgement never came back.
  const lostAcknowledgement: SendResult = (leave) => leave().then(() => Promise.reject(new TypeError('Failed to fetch')));
  // The request left and OpenCode answered 200 with a body the SDK cannot read.
  const malformedAcknowledgement: SendResult = (leave) => leave().then(async () => {
    const sdk = OpenCode.make({ baseUrl: 'https://local.test', fetch: async () => new Response('{', { status: 200, headers: { 'content-type': 'application/json' } }) });
    try {
      await sdk.session.get({ sessionID: SESSION });
    } catch (failure) {
      throw normalizeOpencodeError('session.prompt', failure);
    }
    throw new Error('expected a malformed response');
  });
  const refused: SendResult = (leave) => leave().then(() => Promise.reject(Object.assign(new Error('Bad Request'), { status: 400 })));
  const retryAfterBackoff = async () => {
    await act(async () => { jest.advanceTimersByTime(2_000); });
    await settle();
  };
  const readStoredQueue = () => {
    flushDeferredStorage();
    return storedQueueSchema.parse(JSON.parse(getSafeStorage().getItem('message-queue-store') ?? 'null'));
  };
  const sent = () => sendMessageCalls.map((call) => {
    const { messageIds, slashRoute } = sentIdsSchema.parse(call[9]);
    return { text: call[0], message: messageIds.message, firstContext: messageIds.context(0), route: slashRoute.kind };
  });
  const deferred = () => {
    let resolve: () => void = () => {};
    const promise = new Promise<void>((done) => { resolve = done; });
    return { promise, resolve: () => resolve() };
  };

  let globals: Map<string, PropertyDescriptor | undefined>;
  let runtime: SyncRuntime;
  let root: Root;
  const { loadSkills } = useSkillsStore.getState();

  const AutoSend = () => {
    useQueuedMessageAutoSend(true);
    return null;
  };
  const settle = () => act(async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve(); });
  const mountAutoSend = async (panels = 1) => {
    const element = React.createElement(SyncRuntimeContext.Provider, { value: runtime }, ...Array.from({ length: panels }, (_, index) => React.createElement(AutoSend, { key: index })));
    await act(async () => root.render(element));
    await settle();
  };
  const finishTurn = async () => {
    const store = runtime.childStores.ensureChild(DIRECTORY, { bootstrap: false });
    await act(async () => store.setState({ session_status: { [SESSION]: { type: 'busy' } } }));
    await act(async () => store.setState({ session_status: { [SESSION]: { type: 'idle' } } }));
    await settle();
  };
  const claimOptions = { resolveRoute: async (): Promise<SlashRoute> => ({ kind: 'prompt' }), isIdle: () => true };
  const deliverElsewhere = async (id: string) => {
    const claim = await claimQueuedDelivery(id, claimOptions);
    if (claim.kind === 'send') await claim.settle('delivered');
    else await markQueuedSentByHand([id]);
  };
  const queue = (content: string) => {
    const target = createMessageQueueTarget(SESSION, DIRECTORY)!;
    void useMessageQueueStore.getState().addToQueue(target, { content, sendConfig, context: [{ kind: 'instruction', text: `context for ${content}` }] });
    return target;
  };

  beforeEach(() => {
    const dom = new Window({ url: 'https://local.test/' });
    Object.assign(dom, { __VSCODE_CONFIG__: { workspaceFolder: DIRECTORY, workspaceFolders: [DIRECTORY] } });
    const tails = new Map<string, Promise<unknown>>();
    const requested = new Map<string, number>();
    type LockRun<T> = (lock: { name: string } | null) => T | PromiseLike<T>;
    // Web Locks as browsers grant them: one holder per name at a time, in request order, and `ifAvailable` gets null
    // while the name is held or requested.
    Object.defineProperty(dom.navigator, 'locks', {
      configurable: true,
      value: {
        request: <T,>(name: string, ...args: [LockRun<T>] | [{ ifAvailable?: boolean }, LockRun<T>]): Promise<T> => {
          const run = args.length === 1 ? args[0] : args[1];
          const ifAvailable = args.length === 2 && args[0].ifAvailable === true;
          if (ifAvailable && (requested.get(name) ?? 0) > 0) return Promise.resolve().then(() => run(null));
          requested.set(name, (requested.get(name) ?? 0) + 1);
          const granted = (tails.get(name) ?? Promise.resolve()).then(() => run({ name })).finally(() => {
            requested.set(name, (requested.get(name) ?? 1) - 1);
          });
          tails.set(name, granted.catch(() => undefined));
          return granted;
        },
      },
    });
    globals = new Map();
    for (const [name, value] of Object.entries({ window: dom, document: dom.document, navigator: dom.navigator, IS_REACT_ACT_ENVIRONMENT: true })) {
      globals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
      Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }
    sendMessageCalls.length = 0;
    sendMessageResult = leaveThenResolve;
    useMessageQueueStore.setState({ queuedMessages: {}, sendingIds: {} });
    useSkillsStore.setState({ skillsByDirectory: {}, loadSkills });
    useCommandsStore.setState({ commandsByDirectory: {} });
    const childStores = new ChildStoreManager();
    childStores.ensureChild(DIRECTORY, { bootstrap: false }).setState({ status: 'complete', session_status: {}, message: {} });
    // SAFETY: auto-send reads only directory state through the sync refs and never calls the SDK.
    setSyncRefs({} as never, childStores, DIRECTORY);
    const runtimeKey = 'queued-auto-send-test';
    runtime = {
      childStores,
      runtimeKey,
      sdk: OpenCode.make({ baseUrl: 'https://local.test', fetch: async () => { throw new Error('not used'); } }),
      messageLoader: new SessionMessageLoader(childStores, {
        sdk: { getSessionMessages: async () => { throw new Error('not used'); } },
        runtimeKey,
      }),
      currentDirectory: { get: () => DIRECTORY, subscribe: () => () => {} },
    };
    useDirectoryStore.setState({ currentDirectory: DIRECTORY });
    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    setSystemTime();
    await act(async () => root.unmount());
    runtime.messageLoader.dispose();
    runtime.childStores.disposeAll();
    for (const [name, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  });

  test('detach leaves a row alone when another panel owns or may have delivered it', async () => {
    const target = queue('one turn');
    const [row] = useMessageQueueStore.getState().getQueueForTarget(target);
    const claim = await claimQueuedDelivery(row.id, claimOptions);
    if (claim.kind !== 'send') throw new Error('Could not start auto-send');
    const move = () => sendQueuedToNewChat({
      delivery: 'detach', target, messageId: row.id, queueSignal: null, selection: sendConfig,
      takeForSend: useMessageQueueStore.getState().takeForSend,
      restoreQueuedToDraft: () => { throw new Error('row already claimed'); },
      openSession: () => { throw new Error('row already claimed'); }, t: (key) => key,
    });
    const notice = spyOn(toast, 'error').mockImplementation(() => 'toast');
    try {
      await move();
      await claim.dispatched();
      await claim.settle('uncertain');
      await move();
      expect(notice.mock.calls.map(([key]) => key)).toEqual(['chat.queuedMessage.transferBusy', 'chat.queuedMessage.transferHeld']);
    } finally {
      notice.mockRestore();
    }
    expect(useMessageQueueStore.getState().getQueueForTarget(target)).toEqual([row]);
    expect(sendMessageCalls).toEqual([]);
  });

  const usePanelStorage = () => {
    const storage = getSafeStorage();
    storage.removeItem('openchamber.queuedDeliveries.v1');
    storage.removeItem('message-queue-store');
    Object.defineProperty(window, 'localStorage', { configurable: true, value: storage });
  };

  const reopen = async (snapshot: string | null, deliveries: string | null) => {
    const saved = storedQueueSchema.parse(JSON.parse(snapshot ?? 'null'));
    const { queuedMessages } = migrateMessageQueueState(saved.state, saved.version);
    if (!deliveries) throw new Error('missing delivery hold');
    window.localStorage.setItem('openchamber.queuedDeliveries.v1', deliveries);
    useMessageQueueStore.setState({ queuedMessages, sendingIds: {} });
    await mountAutoSend();
  };

  test('a panel closing while detach creates the session leaves a recoverable row that cannot auto-send', async () => {
    usePanelStorage();
    const target = queue('move once');
    const [row] = useMessageQueueStore.getState().getQueueForTarget(target);
    let saved: string | null = null;
    let deliveries: string | null = null;
    let editedElsewhere: QueuedMessage | null | undefined;
    const create = spyOn(opencodeClient, 'createSession').mockImplementation(async () => {
      saved = window.localStorage.getItem('message-queue-store');
      deliveries = window.localStorage.getItem('openchamber.queuedDeliveries.v1');
      useMessageQueueStore.setState({ sendingIds: {} });
      editedElsewhere = await useMessageQueueStore.getState().popToInput(target, row.id);
      throw new Error('creation refused');
    });
    const restored: QueuedMessage[] = [];
    try {
      await sendQueuedToNewChat({
        delivery: 'detach', target, messageId: row.id, queueSignal: null, selection: sendConfig,
        takeForSend: useMessageQueueStore.getState().takeForSend,
        restoreQueuedToDraft: (messages) => {
          restored.push(...messages);
          writeChatDraft(target, messages[0].content, []);
        },
        openSession: () => { throw new Error('unexpected navigation'); }, t: (key) => key,
      });
      expect(editedElsewhere).toBeNull();
      expect(restored).toEqual([row]);
      expect(window.localStorage.getItem(CHAT_DRAFTS_STORAGE_KEY)).toContain('move once');
      expect(useMessageQueueStore.getState().getQueueForTarget(target)).toEqual([]);
      await reopen(saved, deliveries);
      expect(sendMessageCalls).toEqual([]);
      expect(useMessageQueueStore.getState().getSendableQueue(target)).toMatchObject([{ id: row.id, content: 'move once', context: row.context }]);
    } finally {
      create.mockRestore();
    }
  });

  test('when the restored draft cannot be saved the original row stays held on reload', async () => {
    usePanelStorage();
    const target = queue('retain on failure');
    const [row] = useMessageQueueStore.getState().getQueueForTarget(target);
    const create = spyOn(opencodeClient, 'createSession').mockRejectedValue(new Error('creation refused'));
    const save = window.localStorage.setItem.bind(window.localStorage);
    const write = spyOn(window.localStorage, 'setItem').mockImplementation((key, value) => {
      if (key !== CHAT_DRAFTS_STORAGE_KEY) save(key, value);
    });
    try {
      await sendQueuedToNewChat({
        delivery: 'detach', target, messageId: row.id, queueSignal: null, selection: sendConfig,
        takeForSend: useMessageQueueStore.getState().takeForSend,
        restoreQueuedToDraft: ([message]) => writeChatDraft(target, message.content, []),
        openSession: () => { throw new Error('unexpected navigation'); }, t: (key) => key,
      });
      expect(create).toHaveBeenCalledTimes(1);
      expect(await useMessageQueueStore.getState().takeForSend(target)).toEqual([]);
      await reopen(window.localStorage.getItem('message-queue-store'), window.localStorage.getItem('openchamber.queuedDeliveries.v1'));
      expect(useMessageQueueStore.getState().getSendableQueue(target)).toMatchObject([{ content: row.content, context: row.context }]);
      expect(sendMessageCalls).toEqual([]);
      await act(async () => {
        expect(await useMessageQueueStore.getState().takeForSend(target, row.id)).toMatchObject([{ id: row.id }]);
      });
    } finally {
      write.mockRestore();
      create.mockRestore();
    }
  });

  for (const blocked of ['message-queue-store', 'openchamber.queuedDeliveries.v1']) test(`detach leaves the row queued if ${blocked} cannot be saved`, async () => {
    usePanelStorage();
    const target = queue('keep queued');
    const [row] = useMessageQueueStore.getState().getQueueForTarget(target);
    const restored: QueuedMessage[] = [];
    const create = spyOn(opencodeClient, 'createSession').mockRejectedValue(new Error('unexpected creation'));
    const save = window.localStorage.setItem.bind(window.localStorage);
    const write = spyOn(window.localStorage, 'setItem').mockImplementation((key, value) => {
      if (key !== blocked) save(key, value);
      else if (key !== 'message-queue-store') throw new Error('quota exceeded');
    });
    try {
      await sendQueuedToNewChat({
        delivery: 'detach', target, messageId: row.id, queueSignal: null, selection: sendConfig,
        takeForSend: useMessageQueueStore.getState().takeForSend,
        restoreQueuedToDraft: (messages) => { restored.push(...messages); },
        openSession: () => { throw new Error('unexpected navigation'); }, t: (key) => key,
      });
      expect(create).not.toHaveBeenCalled();
      expect(restored).toEqual([]);
      expect(useMessageQueueStore.getState().getSendableQueue(target)).toEqual([row]);
    } finally {
      write.mockRestore();
      create.mockRestore();
    }
  });

  test('a failed final storage write cannot auto-send a stale copy after successful detach', async () => {
    usePanelStorage();
    const target = queue('move once');
    const [row] = useMessageQueueStore.getState().getQueueForTarget(target);
    const create = spyOn(opencodeClient, 'createSession').mockResolvedValue({
      id: 'ses_detached', projectID: 'project', directory: DIRECTORY, title: 'Detached', cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 1, updated: 1 },
    });
    const opened: string[] = [];
    let saved: string | null = null;
    let deliveries: string | null = null;
    const write = spyOn(window.localStorage, 'setItem');
    sendMessageResult = async () => {
      saved = window.localStorage.getItem('message-queue-store');
      deliveries = window.localStorage.getItem('openchamber.queuedDeliveries.v1');
      write.mockImplementation(() => { throw new Error('quota exceeded'); });
    };
    try {
      await sendQueuedToNewChat({
        delivery: 'detach', target, messageId: row.id, queueSignal: null, selection: sendConfig,
        takeForSend: useMessageQueueStore.getState().takeForSend,
        restoreQueuedToDraft: () => { throw new Error('already delivered'); },
        openSession: (id) => { opened.push(id); }, t: (key) => key,
      });
    } finally {
      write.mockRestore();
      create.mockRestore();
    }
    expect(opened).toEqual(['ses_detached']);
    expect(useMessageQueueStore.getState().getQueueForTarget(target)).toEqual([]);
    await reopen(saved, deliveries);
    const notice = spyOn(toast, 'error').mockImplementation(() => 'toast');
    try {
      await sendQueuedToNewChat({
        delivery: 'detach', target, messageId: row.id, queueSignal: null, selection: sendConfig,
        takeForSend: useMessageQueueStore.getState().takeForSend,
        restoreQueuedToDraft: () => { throw new Error('already delivered'); },
        openSession: (id) => { opened.push(id); }, t: (key) => key,
      });
      const action = notice.mock.calls.at(-1)?.[1]?.action;
      if (!action || !(action instanceof Object) || !('onClick' in action)) throw new Error('missing destination');
      // SAFETY: the toast handler ignores its click event.
      action.onClick(new Event('click') as never);
      expect(opened).toEqual(['ses_detached', 'ses_detached']);
    } finally {
      notice.mockRestore();
    }
    expect(sendMessageCalls).toHaveLength(1);
  });

  test('sends a message this panel just queued once and takes it out of the stored queue', async () => {
    const target = queue('follow-up');

    await mountAutoSend();

    expect(sent().map(({ text }) => text)).toEqual(['follow-up']);
    expect(readStoredQueue().state.queuedMessages[getMessageQueueKey(target)]).toBeUndefined();
  });

  test('waits for authoritative idle, then claims and delivers a captured queued compaction end to end', async () => {
    const store = runtime.childStores.ensureChild(DIRECTORY, { bootstrap: false });
    const session: Session = {
      id: SESSION,
      projectID: 'project',
      directory: DIRECTORY,
      title: 'Queued compaction fixture',
      model: { providerID: 'provider', id: 'model-a', variant: 'low' },
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 1, updated: 1 },
    };
    await act(async () => store.setState({
      session: [session],
      session_status: { [SESSION]: { type: 'busy' } },
    }));
    useSelectionStore.getState().pickSessionModel(SESSION, 'provider', 'model-c');
    const target = createMessageQueueTarget(SESSION, DIRECTORY)!;
    await useMessageQueueStore.getState().addToQueue(target, {
      action: 'compact',
      actionSelection: 'captured',
      content: '/compact',
      text: '',
      sendConfig: { providerID: 'provider', modelID: 'model-b', variant: 'high' },
    });
    const [queued] = useMessageQueueStore.getState().getQueueForTarget(target);
    if (!queued?.actionId) throw new Error('queued compaction action id missing');
    const switched: unknown[][] = [];
    const compacted: unknown[][] = [];
    const getSession = spyOn(opencodeClient, 'getSession').mockResolvedValue(session);
    const switchModel = spyOn(opencodeClient, 'switchSessionModel').mockImplementation(async (...args) => { switched.push(args); });
    const compact = spyOn(opencodeClient, 'compactSession').mockImplementation(async (...args) => { compacted.push(args); });
    try {
      await mountAutoSend();
      expect(switched).toEqual([]);
      expect(compacted).toEqual([]);
      expect(useMessageQueueStore.getState().getQueueForTarget(target).map(({ id }) => id)).toEqual([queued.id]);

      await act(async () => store.setState({ session_status: { [SESSION]: { type: 'idle' } } }));
      await settle();

      expect(switched).toEqual([[SESSION, { providerID: 'provider', id: 'model-b', variant: 'high' }, DIRECTORY]]);
      expect(compacted).toEqual([[SESSION, DIRECTORY, { id: queued.actionId, delivery: 'queue' }]]);
      expect(useMessageQueueStore.getState().getQueueForTarget(target)).toEqual([]);
      expect((await claimQueuedDelivery(queued.id, claimOptions)).kind).toBe('delivered');
    } finally {
      getSession.mockRestore();
      switchModel.mockRestore();
      compact.mockRestore();
      useSelectionStore.getState().clearSessionSelections(SESSION);
    }
  });

  const queuedSession: Session = {
    id: SESSION, projectID: 'project', directory: DIRECTORY, title: 'Queued compaction fixture',
    model: { providerID: 'provider', id: 'model-a', variant: 'low' }, cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
  };
  const queueCompaction = async () => {
    const target = createMessageQueueTarget(SESSION, DIRECTORY)!;
    await useMessageQueueStore.getState().addToQueue(target, {
      action: 'compact', actionSelection: 'captured', content: '/compact', text: '',
      sendConfig: { providerID: 'provider', modelID: 'model-a', variant: 'high' },
    });
    return target;
  };
  // OpenCode as it treats a compaction id: pending repeats are answered, a repeat after it ran is refused with 409.
  const fakeCompactions = () => {
    const pending = new Set<string>();
    const recorded = new Set<string>();
    const switched: unknown[] = [];
    const state = { posts: 0, runs: 0, switched, loseResponse: false, lookupFails: false, pending };
    const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
    const record = (id: string) => ({ id, sessionID: SESSION, type: 'compaction', time: { created: 1 } });
    const sdk = OpenCode.make({
      baseUrl: 'https://local.test',
      fetch: async (input, init) => {
        const request = new Request(input, init);
        const { pathname } = new URL(request.url);
        if (pathname.endsWith('/model')) {
          state.switched.push(await request.json());
          return new Response(null, { status: 204 });
        }
        if (pathname.endsWith('/compact')) {
          const { id } = z.object({ id: z.string() }).parse(await request.json());
          state.posts += 1;
          if (recorded.has(id)) return json({ _tag: 'ConflictError', message: 'conflict', resource: id }, 409);
          state.runs += 1;
          recorded.add(id);
          if (state.loseResponse) throw new TypeError('Failed to fetch');
          return json({ data: { ...record(id), payload: {}, delivery: 'queue' } });
        }
        if (state.lookupFails) return json({ _tag: 'UnknownError', message: 'unavailable' }, 500);
        if (pathname.endsWith('/inbox')) return json({ data: [...pending].map((id) => ({ ...record(id), payload: {}, delivery: 'queue' })) });
        const id = pathname.split('/').at(-1) ?? '';
        if (pathname.includes('/message/') && recorded.has(id)) return json({ data: { ...record(id), status: 'completed', reason: 'manual', summary: 'done', recent: '' } });
        return json({ _tag: 'MessageNotFoundError', sessionID: SESSION, messageID: id, message: 'missing' }, 404);
      },
    });
    const spies = [
      spyOn(opencodeClient, 'getSession').mockResolvedValue(queuedSession),
      spyOn(opencodeClient, 'getScopedSdkClient').mockReturnValue(sdk),
    ];
    return { state, restore: () => spies.forEach((spy) => spy.mockRestore()) };
  };

  test('a compaction that ran while its response was lost is not repeated, and the next message goes', async () => {
    const { state, restore } = fakeCompactions();
    jest.useFakeTimers();
    try {
      state.loseResponse = true;
      state.lookupFails = true;
      const target = await queueCompaction();
      queue('next follow-up');

      await mountAutoSend();
      expect(sent()).toEqual([]);
      await retryAfterBackoff();
      // OpenCode cannot say what happened: nothing is posted again and the next message is not held.
      expect(sent().map(({ text }) => text)).toEqual(['next follow-up']);
      expect(useMessageQueueStore.getState().getQueueForTarget(target)).toHaveLength(1);

      state.lookupFails = false;
      await finishTurn();
      expect(useMessageQueueStore.getState().getQueueForTarget(target)).toEqual([]);
      expect(state).toMatchObject({ posts: 1, runs: 1, switched: [{ model: { id: 'model-a', variant: 'high' } }] });
    } finally {
      jest.useRealTimers();
      restore();
    }
  });

  for (const where of ['recorded', 'pending'] as const) {
    test(`a panel that closed after its compaction left settles the ${where} compaction without posting or switching the model`, async () => {
      const { state, restore } = fakeCompactions();
      try {
        const target = await queueCompaction();
        queue('next follow-up');
        const [row] = useMessageQueueStore.getState().getQueueForTarget(target);
        if (!row?.actionId) throw new Error('queued compaction action id missing');
        if (where === 'pending') state.pending.add(row.actionId);
        else await opencodeClient.compactSession(SESSION, DIRECTORY, { id: row.actionId, delivery: 'queue' });
        const posts = state.posts;
        window.localStorage.setItem('openchamber.queuedDeliveries.v1', JSON.stringify({
          floor: 0,
          live: { [row.id]: { state: 'dispatched', since: Date.now(), at: Date.now(), key: 'closedpanelkey1', route: { kind: 'prompt' } } },
          settled: [],
        }));

        await mountAutoSend();

        expect(sent().map(({ text }) => text)).toEqual(['next follow-up']);
        expect(useMessageQueueStore.getState().getQueueForTarget(target)).toEqual([]);
        expect(state.posts).toBe(posts);
        expect(state.switched).toEqual([]);
      } finally {
        restore();
      }
    });
  }

  test('a compaction queued at High runs at High and leaves a later unsent Low pick for the next send', async () => {
    const { state, restore } = fakeCompactions();
    const store = runtime.childStores.ensureChild(DIRECTORY, { bootstrap: false });
    const selection = useSelectionStore.getState();
    try {
      await act(async () => store.setState({ session: [queuedSession], session_status: { [SESSION]: { type: 'busy' } } }));
      await queueCompaction();
      selection.pickSessionModel(SESSION, 'provider', 'model-a');
      selection.saveAgentModelVariantForSession(SESSION, 'build', 'provider', 'model-a', 'low');
      const pick = selection.getSessionModelPick(SESSION);
      expect(pick).not.toBeNull();

      await mountAutoSend();
      await act(async () => store.setState({ session_status: { [SESSION]: { type: 'idle' } } }));
      await settle();

      expect(state).toMatchObject({ runs: 1, switched: [{ model: { providerID: 'provider', id: 'model-a', variant: 'high' } }] });
      expect(selection.getSessionModelPick(SESSION)).toEqual(pick);
      expect(selection.getAgentModelVariantForSession(SESSION, 'build', 'provider', 'model-a')).toBe('low');
    } finally {
      selection.clearSessionSelections(SESSION);
      restore();
    }
  });

  test('does not send a message another panel already delivered, and stops listing it', async () => {
    const target = queue('follow-up');
    const [queued] = useMessageQueueStore.getState().getQueueForTarget(target);
    await deliverElsewhere(queued!.id);

    await mountAutoSend();

    expect(sendMessageCalls).toEqual([]);
    expect(useMessageQueueStore.getState().getQueueForTarget(target)).toEqual([]);
  });

  test('a panel whose catalog lookup fails still drops a slash message another panel delivered', async () => {
    const listCommands = spyOn(opencodeClient, 'listCommands').mockRejectedValue(new Error('offline'));
    try {
      const target = queue('/deploy now');
      const [queued] = useMessageQueueStore.getState().getQueueForTarget(target);
      await deliverElsewhere(queued!.id);

      await mountAutoSend();

      expect(sendMessageCalls).toEqual([]);
      expect(useMessageQueueStore.getState().getQueueForTarget(target)).toEqual([]);
    } finally {
      listCommands.mockRestore();
    }
  });

  test('sends the next message after dropping one another panel took out', async () => {
    jest.useFakeTimers();
    try {
      const target = queue('removed in the other panel');
      queue('next follow-up');
      const [first] = useMessageQueueStore.getState().getQueueForTarget(target);
      await deliverElsewhere(first!.id);

      await mountAutoSend();
      await act(async () => { jest.advanceTimersByTime(0); });
      await settle();

      expect(sent().map(({ text }) => text)).toEqual(['next follow-up']);
    } finally {
      jest.useRealTimers();
    }
  });

  test('two panels that start before either send settles send a message once, and the next follows under a new id', async () => {
    for (const panelFirst of [true, false]) {
      await act(async () => root.render(null));
      sendMessageCalls.length = 0;
      useMessageQueueStore.setState({ queuedMessages: {}, sendingIds: {} });
      const pending = deferred();
      let call = 0;
      sendMessageResult = (leave) => leave().then(() => (panelFirst && call++ === 0 ? pending.promise : undefined));
      const target = queue('follow-up');
      queue('next follow-up');
      const [row] = useMessageQueueStore.getState().getQueueForTarget(target);

      // The other panel holds its own copy of the queue, so it is modelled by its claim.
      const claimElsewhere = () => claimQueuedDelivery(row!.id, claimOptions);
      const [other] = panelFirst
        ? await (async () => { await mountAutoSend(); return [await claimElsewhere()]; })()
        : await Promise.all([claimElsewhere(), mountAutoSend()]);
      // The turn takes time, so the next message mints its ids at a later millisecond.
      setSystemTime(Date.now() + 5);

      if (panelFirst) {
        expect(other.kind).toBe('attempting');
        expect(sent().map(({ text }) => text)).toEqual(['follow-up']);
        expect(sent()[0]!.firstContext < sent()[0]!.message).toBe(true);
        pending.resolve();
        await settle();
      } else {
        if (other.kind !== 'send') throw new Error('expected the other panel to claim it');
        expect(sendMessageCalls).toEqual([]);
        await other.dispatched();
        await other.settle('delivered');
      }
      const first = panelFirst ? sent()[0]!.message : (other.kind === 'send' ? other.ids.message : '');
      await finishTurn();
      await settle();
      setSystemTime();

      const next = sent().slice(panelFirst ? 1 : 0);
      expect(next.map(({ text }) => text)).toEqual(['next follow-up']);
      expect(next[0]!.message > first).toBe(true);
      expect(useMessageQueueStore.getState().getQueueForTarget(target).map(({ content }) => content)).toEqual([]);
    }
  });

  test('a send that hangs in another panel after its request left is not sent again, and after a minute the next row goes', async () => {
    jest.useFakeTimers();
    try {
      const target = queue('follow-up');
      queue('next follow-up');
      const [row] = useMessageQueueStore.getState().getQueueForTarget(target);
      const hanging = await claimQueuedDelivery(row!.id, claimOptions);
      if (hanging.kind !== 'send') throw new Error('expected a claim');
      await hanging.dispatched();

      await mountAutoSend();
      expect(sendMessageCalls).toEqual([]);

      await act(async () => { jest.advanceTimersByTime(61_000); });
      await settle();

      expect(sent().map(({ text }) => text)).toEqual(['next follow-up']);
      expect(useMessageQueueStore.getState().getQueueForTarget(target).map(({ content }) => content)).toEqual(['follow-up']);
    } finally {
      jest.useRealTimers();
    }
  });

  test('a failed send is retried under the same ids, a skill invocation too', async () => {
    knownSkills('deploy');
    for (const content of ['follow-up', '/deploy to staging']) {
      sendMessageCalls.length = 0;
      jest.useFakeTimers();
      try {
        failFirstSend();
        const target = queue(content);

        await mountAutoSend();
        await retryAfterBackoff();

        const [failed, retried] = sent();
        expect(retried).toEqual(failed);
        expect(useMessageQueueStore.getState().getQueueForTarget(target)).toEqual([]);
      } finally {
        await act(async () => root.render(null));
        jest.useRealTimers();
      }
    }
  });

  test('a message removed while its claim waits for the lock is not sent, and the next one is', async () => {
    jest.useFakeTimers();
    try {
      let release = () => {};
      const held = navigator.locks.request('openchamber.queuedDeliveries.v1', () => new Promise<void>((done) => { release = done; }));
      const target = queue('removed while waiting');
      queue('next follow-up');
      const [removed] = useMessageQueueStore.getState().getQueueForTarget(target);

      await mountAutoSend();
      await act(async () => useMessageQueueStore.getState().removeFromQueue(target, removed!.id));
      release();
      await held;
      await settle();
      await act(async () => { jest.advanceTimersByTime(0); });
      await settle();

      expect(sent().map(({ text }) => text)).toEqual(['next follow-up']);
    } finally {
      jest.useRealTimers();
    }
  });

  test('a message whose request never left, or that OpenCode refused, is retried on its own; a command too', async () => {
    knownCommands('review');
    for (const content of ['follow-up', '/review the diff']) {
      for (const firstAttempt of [(): Promise<void> => Promise.reject(new TypeError('Failed to fetch')), refused]) {
        await act(async () => root.render(null));
        sendMessageCalls.length = 0;
        useMessageQueueStore.setState({ queuedMessages: {}, sendingIds: {} });
        jest.useFakeTimers();
        try {
          let call = 0;
          sendMessageResult = (leave) => (call++ === 0 ? firstAttempt(leave) : leave());
          const target = queue(content);

          await mountAutoSend(2);
          await retryAfterBackoff();

          const [failed, retried] = sent();
          expect(retried).toEqual(failed);
          expect(sent()).toHaveLength(2);
          expect(useMessageQueueStore.getState().getQueueForTarget(target)).toEqual([]);
        } finally {
          jest.useRealTimers();
        }
      }
    }
  });

  test('a message whose acknowledgement was lost or unreadable is not sent again on its own by any panel, and the rows after it go', async () => {
    knownCommands('review');
    for (const [content, firstAttempt] of [['follow-up', lostAcknowledgement], ['/review the diff', lostAcknowledgement], ['follow-up', malformedAcknowledgement]] as const) {
      await act(async () => root.render(null));
      sendMessageCalls.length = 0;
      useMessageQueueStore.setState({ queuedMessages: {}, sendingIds: {} });
      jest.useFakeTimers();
      try {
        let call = 0;
        sendMessageResult = (leave) => (call++ === 0 ? firstAttempt(leave) : leave());
        const target = queue(content);
        queue('next follow-up');

        await mountAutoSend(2);
        await retryAfterBackoff();
        await act(async () => { jest.advanceTimersByTime(120_000); });
        await settle();

        expect(sent().map(({ text }) => text)).toEqual([content, 'next follow-up']);
        expect(useMessageQueueStore.getState().getQueueForTarget(target).map(({ content: queued }) => queued)).toEqual([content]);
      } finally {
        jest.useRealTimers();
      }
    }
  });

  test('a message whose panel closed after its request left is held, and one whose panel closed before it left is sent', async () => {
    for (const state of ['dispatched', 'claimed']) {
      await act(async () => root.render(null));
      sendMessageCalls.length = 0;
      useMessageQueueStore.setState({ queuedMessages: {}, sendingIds: {} });
      const target = queue('follow-up');
      queue('next follow-up');
      const [row] = useMessageQueueStore.getState().getQueueForTarget(target);
      // What a panel that closed mid-attempt leaves behind: its claim, and no attempt lock.
      window.localStorage.setItem('openchamber.queuedDeliveries.v1', JSON.stringify({
        floor: 0,
        live: { [row!.id]: { state, since: Date.now(), at: Date.now(), key: 'closedpanelkey1', route: { kind: 'prompt' } } },
        settled: [],
      }));

      await mountAutoSend(2);
      await finishTurn();

      expect(sent().map(({ text }) => text)).toEqual(state === 'dispatched' ? ['next follow-up'] : ['follow-up', 'next follow-up']);
    }
  });

  test('a claim that cannot be saved starts no send and keeps the message queued', async () => {
    const target = queue('follow-up');
    const setItem = spyOn(Object.getPrototypeOf(window.localStorage), 'setItem').mockImplementation(() => { throw new Error('quota exceeded'); });
    try {
      await mountAutoSend();
    } finally {
      setItem.mockRestore();
    }

    expect(sendMessageCalls).toEqual([]);
    expect(useMessageQueueStore.getState().getQueueForTarget(target).map(({ content }) => content)).toEqual(['follow-up']);
  });

  test('a cold /skill is resolved from the live catalog and retried under the same ids', async () => {
    const listCommands = spyOn(opencodeClient, 'listCommands').mockResolvedValue([]);
    useSkillsStore.setState({ loadSkills: async () => { knownSkills('deploy'); return true; } });
    jest.useFakeTimers();
    try {
      failFirstSend();
      queue('/deploy to staging');

      await mountAutoSend();
      await retryAfterBackoff();

      const [failed, retried] = sent();
      expect(failed?.route).toBe('skill');
      expect(retried).toEqual(failed);
    } finally {
      jest.useRealTimers();
      listCommands.mockRestore();
    }
  });

  test('a catalog that changes after the claim never reruns a command, turns a message into one, or drops its skill', async () => {
    jest.useFakeTimers();
    try {
      knownCommands('deploy');
      failFirstSend();
      queue('/deploy to staging');
      await mountAutoSend();
      knownCommands();
      knownSkills('deploy');
      await retryAfterBackoff();
      expect(sent().map(({ route }) => route)).toEqual(['command', 'command']);

      await act(async () => root.render(null));
      sendMessageCalls.length = 0;
      useMessageQueueStore.setState({ queuedMessages: {}, sendingIds: {} });
      failFirstSend();
      queue('/deploy to production');
      await mountAutoSend();
      knownCommands('deploy');
      await retryAfterBackoff();
      const [failed, retried] = sent();
      expect(retried).toEqual(failed);
      expect(retried?.route).toBe('skill');

    } finally {
      jest.useRealTimers();
    }
  });

  test('a prompt that picks up a skill on its second attempt keeps it on the third', async () => {
    const listCommands = spyOn(opencodeClient, 'listCommands').mockResolvedValue([]);
    useSkillsStore.setState({ loadSkills: async () => true });
    jest.useFakeTimers();
    try {
      let call = 0;
      sendMessageResult = () => (call++ < 2 ? Promise.reject(new Error('offline')) : Promise.resolve());
      queue('/deploy to review');
      await mountAutoSend();
      knownSkills('deploy');
      await retryAfterBackoff();
      knownSkills();
      await act(async () => { jest.advanceTimersByTime(4_000); });
      await settle();

      expect(sent().map(({ route }) => route)).toEqual(['prompt', 'skill', 'skill']);
      expect(new Set(sent().map(({ message }) => message)).size).toBe(1);
    } finally {
      jest.useRealTimers();
      listCommands.mockRestore();
    }
  });

  test('a catalog lookup that settles after another panel delivered or the session went busy sends nothing', async () => {
    let finishLookup = () => {};
    const listCommands = spyOn(opencodeClient, 'listCommands').mockResolvedValue([]);
    useSkillsStore.setState({ loadSkills: async () => true });
    jest.useFakeTimers();
    try {
      for (const settleElsewhere of [
        (id: string) => deliverElsewhere(id),
        async () => act(async () => runtime.childStores.ensureChild(DIRECTORY, { bootstrap: false }).setState({ session_status: { [SESSION]: { type: 'busy' } } })),
      ]) {
        await act(async () => root.render(null));
        sendMessageCalls.length = 0;
        useMessageQueueStore.setState({ queuedMessages: {}, sendingIds: {} });
        runtime.childStores.ensureChild(DIRECTORY, { bootstrap: false }).setState({ session_status: {} });
        failFirstSend();
        const target = queue('/deploy now');
        const [queued] = useMessageQueueStore.getState().getQueueForTarget(target);
        await mountAutoSend();
        listCommands.mockImplementation(() => new Promise((done) => { finishLookup = () => done([]); }));
        await retryAfterBackoff();
        await settleElsewhere(queued!.id);
        finishLookup();
        await settle();
        listCommands.mockResolvedValue([]);

        expect(sendMessageCalls).toHaveLength(1);
      }
    } finally {
      jest.useRealTimers();
      listCommands.mockRestore();
    }
  });

  // Rows other panels queued after this one and delivered, enough to push this row's own record out of the kept ones.
  let batch = 0;
  const deliverThousandElsewhere = async () => {
    const after = Date.now() + 1;
    batch += 1;
    for (let index = 0; index <= 1000; index += 1) await deliverElsewhere(`queued-${after + index}-elsewhere${batch}`);
  };
  const storedDeliveries = () => z.object({ floor: z.number(), live: z.record(z.string(), z.unknown()), settled: z.array(z.string()) })
    .parse(JSON.parse(window.localStorage.getItem('openchamber.queuedDeliveries.v1') ?? 'null'));
  const busySession = () => act(async () => runtime.childStores.ensureChild(DIRECTORY, { bootstrap: false }).setState({ session_status: { [SESSION]: { type: 'busy' } } }));

  test('a row never attempted is still sent after a thousand later deliveries, also when the stored queue lost it', async () => {
    for (const storedQueueLost of [false, true]) {
      await act(async () => root.render(null));
      sendMessageCalls.length = 0;
      useMessageQueueStore.setState({ queuedMessages: {}, sendingIds: {} });
      await busySession();
      const target = queue('waited a long time');
      await mountAutoSend(2);
      await settle();
      await deliverThousandElsewhere();
      if (storedQueueLost) getSafeStorage().removeItem('message-queue-store');

      await finishTurn();

      expect(sent().map(({ text }) => text)).toEqual(['waited a long time']);
      expect(useMessageQueueStore.getState().getQueueForTarget(target)).toEqual([]);
    }
  });

  test('a panel holding a copy of a delivered or removed row does not send it, also after a thousand later deliveries', async () => {
    for (const settleRow of [
      (id: string) => deliverElsewhere(id),
      async (id: string, target: ReturnType<typeof queue>) => {
        const held = useMessageQueueStore.getState().queuedMessages;
        await act(async () => useMessageQueueStore.getState().removeFromQueue(target, id));
        await navigator.locks.request('openchamber.queuedDeliveries.v1', () => undefined);
        useMessageQueueStore.setState({ queuedMessages: held });
      },
    ]) {
      for (const later of [false, true]) {
        await act(async () => root.render(null));
        sendMessageCalls.length = 0;
        useMessageQueueStore.setState({ queuedMessages: {}, sendingIds: {} });
        await busySession();
        const target = queue('settled elsewhere');
        queue('next follow-up');
        const [row] = useMessageQueueStore.getState().getQueueForTarget(target);
        await mountAutoSend(2);
        await settleRow(row!.id, target);
        if (later) await deliverThousandElsewhere();
        if (later) expect(storedDeliveries().settled.includes(row!.id)).toBe(false);

        await finishTurn();

        expect(sent().map(({ text }) => text)).toEqual(['next follow-up']);
      }
    }
  });

  test('a row that is claimed, fails and is removed leaves no claim behind, however many times it happens', async () => {
    sendMessageResult = () => Promise.reject(new Error('offline'));
    await mountAutoSend(2);
    for (let index = 0; index < 1100; index += 1) {
      const target = queue(`attempt ${index}`);
      await settle();
      const [row] = useMessageQueueStore.getState().getQueueForTarget(target);
      await act(async () => useMessageQueueStore.getState().removeFromQueue(target, row!.id));
      await settle();
    }
    await navigator.locks.request('openchamber.queuedDeliveries.v1', () => undefined);

    const stored = storedDeliveries();
    expect(sendMessageCalls.length).toBeGreaterThan(0);
    expect(Object.keys(stored.live)).toEqual([]);
    expect(stored.settled.length).toBeLessThanOrEqual(1000);
  });

  test('a command whose acknowledgement was lost stays held through a thousand later deliveries', async () => {
    knownCommands('review');
    const target = queue('/review the diff');
    const [command] = useMessageQueueStore.getState().getQueueForTarget(target);
    const claim = await claimQueuedDelivery(command!.id, { ...claimOptions, resolveRoute: async () => ({ kind: 'command', name: 'review' }) });
    if (claim.kind !== 'send') throw new Error('expected a claim');
    await claim.dispatched();
    await claim.settle('uncertain');
    await deliverThousandElsewhere();
    expect(Object.keys(storedDeliveries().live)).toEqual([command!.id]);

    await mountAutoSend();

    expect(sendMessageCalls).toEqual([]);
    expect(useMessageQueueStore.getState().getQueueForTarget(target).map(({ content }) => content)).toEqual(['/review the diff']);
  });

  test('a message delivered after a thousand later deliveries keeps its delivered mark', async () => {
    const target = queue('delivered late');
    const [row] = useMessageQueueStore.getState().getQueueForTarget(target);
    const claim = await claimQueuedDelivery(row!.id, claimOptions);
    if (claim.kind !== 'send') throw new Error('expected a claim');
    await deliverThousandElsewhere();
    await claim.settle('delivered');

    await mountAutoSend();

    expect(sendMessageCalls).toEqual([]);
    expect(useMessageQueueStore.getState().getQueueForTarget(target)).toEqual([]);
  });

  test('a row another panel took by Send or Edit and closed before sending is still sent once by a panel that holds it', async () => {
    const takes = [
      (target: ReturnType<typeof queue>, id: string) => useMessageQueueStore.getState().takeForSend(target, id),
      (target: ReturnType<typeof queue>, id: string) => useMessageQueueStore.getState().popToInput(target, id),
    ];
    for (const take of takes) {
      await act(async () => root.render(null));
      sendMessageCalls.length = 0;
      useMessageQueueStore.setState({ queuedMessages: {}, sendingIds: {} });
      const target = queue('taken elsewhere');
      const [row] = useMessageQueueStore.getState().getQueueForTarget(target);
      const held = useMessageQueueStore.getState().queuedMessages;
      await take(target, row!.id);
      expect(useMessageQueueStore.getState().getQueueForTarget(target)).toEqual([]);
      useMessageQueueStore.setState({ queuedMessages: held });

      await mountAutoSend();

      expect(sent().map(({ text }) => text)).toEqual(['taken elsewhere']);
    }
  });

  test('a panel drops a row another panel sent by hand once OpenCode confirmed that send', async () => {
    const target = queue('sent by hand elsewhere');
    queue('next');
    const [row] = useMessageQueueStore.getState().getQueueForTarget(target);
    const held = useMessageQueueStore.getState().queuedMessages;
    await useMessageQueueStore.getState().takeForSend(target, row!.id);
    await markQueuedSentByHand([row!.id]);
    useMessageQueueStore.setState({ queuedMessages: held });

    await mountAutoSend();

    expect(sent().map(({ text }) => text)).toEqual(['next']);
  });

  test('a manual send leaves out a row another panel delivered', async () => {
    const target = queue('delivered elsewhere');
    queue('still queued');
    const [delivered] = useMessageQueueStore.getState().getQueueForTarget(target);
    await deliverElsewhere(delivered!.id);

    const taken = await useMessageQueueStore.getState().takeForSend(target);

    expect(taken.map(({ content }) => content)).toEqual(['still queued']);
  });

  test('a skill instruction keeps one id per set of missing names across attempts', async () => {
    const [queued] = useMessageQueueStore.getState().getQueueForTarget(queue('follow-up'));
    const first = await claimQueuedDelivery(queued!.id, claimOptions);
    if (first.kind !== 'send') throw new Error('expected the first attempt to send');
    await first.settle('failed');
    const again = await claimQueuedDelivery(queued!.id, claimOptions);
    if (again.kind !== 'send') throw new Error('expected the retry to send');

    expect(again.ids.skillInstruction(['ghost'])).toBe(first.ids.skillInstruction(['ghost']));
    expect(again.ids.skillInstruction(['other', 'ghost'])).toBe(first.ids.skillInstruction(['ghost', 'other']));
    expect(first.ids.skillInstruction(['ghost', 'other'])).not.toBe(first.ids.skillInstruction(['ghost']));
  });
});
