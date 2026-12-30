import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HUB_PUSH_DEADLINE_MS, createTurnPushGate } from '../nodes/push-rule.js';
import { createNotificationTriggerRuntime } from './runtime.js';
import { createNotificationTemplateRuntime } from './template-runtime.js';
import { translateWireEvent } from '../event-stream/translate-v2.js';
import { sealPushContent } from './push-seal.js';

/**
 * The "ready" push is built from the translated `message.updated` events.
 * v2 splits a turn: the step start names agent and model, the step end
 * carries the finish. What is pinned here: the finish is announced with the
 * agent and model from the start, a user abort announces nothing, and an
 * active goal (which lives in OpenChamber's own metadata) silences the push.
 */
const makeRuntime = ({ metadata = {}, settings = {}, isInAutoReview, isAnyUiVisible, isAnyInteractiveClientVisible = () => true } = {}) => {
  const emitDesktopNotification = vi.fn(() => true);
  const broadcastUiNotification = vi.fn();
  const sendPushToAllUiSessions = vi.fn(async () => undefined);
  const sendApnsToAllUiSessions = vi.fn(async () => undefined);
  const runtime = createNotificationTriggerRuntime({
    readSettingsFromDisk: async () => ({ nativeNotificationsEnabled: true, notificationMode: 'always', notifyOnCompletion: true, ...settings }),
    prepareNotificationLastMessage: async ({ message }) => message,
    buildTemplateVariables: async () => ({}),
    extractLastMessageText: () => 'done',
    fetchLastAssistantMessageText: async () => 'done',
    resolveNotificationTemplate: () => '',
    shouldApplyResolvedTemplateMessage: () => false,
    emitDesktopNotification,
    broadcastUiNotification,
    sendPushToAllUiSessions,
    sendApnsToAllUiSessions,
    isAnyInteractiveClientVisible,
    isAnyUiVisible,
    buildOpenCodeUrl: (path) => `http://opencode.test${path}`,
    getOpenCodeAuthHeaders: () => ({}),
    readSessionMetadata: async () => metadata,
    isInAutoReview,
  });
  return { runtime, emitDesktopNotification, broadcastUiNotification, sendPushToAllUiSessions, sendApnsToAllUiSessions };
};

const stepStarted = (sessionID, id) => ({
  type: 'message.updated',
  properties: { sessionID, info: { id, sessionID, role: 'assistant', agent: 'build', providerID: 'anthropic', modelID: 'claude-sonnet-5', time: { created: 1 } } },
});
const stepEnded = (sessionID, id) => ({
  type: 'message.updated',
  properties: { sessionID, info: { id, sessionID, role: 'assistant', finish: 'stop', time: { completed: 2 } } },
});

const turnEnded = (sessionID) => ({ type: 'session.idle', properties: { sessionID } });

describe('ready notification on v2 step events', () => {
  it('links to the last published answer even when the lead finishes with a private step', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: [] })));
    try {
      const { runtime, emitDesktopNotification } = makeRuntime();
      runtime.rememberPublication('ses_1', 'msg_published_1', 'First');
      runtime.rememberPublication('ses_1', 'msg_published_2', 'Second');
      await runtime.maybeSendPushForTrigger(stepEnded('ses_1', 'msg_private'));
      expect(runtime.peekTurnReply('ses_1')).toBe('msg_published_2');
      await runtime.maybeSendPushForTrigger(turnEnded('ses_1'));
      expect(emitDesktopNotification.mock.calls[0][0].messageId).toBe('msg_published_2');
      await runtime.maybeSendPushForTrigger(stepEnded('ses_1', 'msg_direct'));
      expect(runtime.peekTurnReply('ses_1')).toBe('msg_direct');
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('still shows the desktop banner in hidden-only mode when an unfocused active desktop silences phones', async () => {
    const { runtime, emitDesktopNotification, sendApnsToAllUiSessions } = makeRuntime({
      settings: { notificationMode: 'hidden-only', suppressMobilePushWhileDesktopActive: true },
      isAnyInteractiveClientVisible: (includeDesktopActivity) => includeDesktopActivity,
      isAnyUiVisible: () => false,
    });
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: [] })));
    try {
      await runtime.maybeSendPushForTrigger(stepStarted('ses_1', 'msg_1'));
      await runtime.maybeSendPushForTrigger(stepEnded('ses_1', 'msg_1'));
      await runtime.maybeSendPushForTrigger(turnEnded('ses_1'));
      expect(emitDesktopNotification).toHaveBeenCalledWith(expect.objectContaining({ kind: 'ready', requireHidden: true }));
      expect(sendApnsToAllUiSessions).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('announces the turn end with the agent and model of its last step', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { runtime, emitDesktopNotification } = makeRuntime();

    await runtime.maybeSendPushForTrigger(stepStarted('ses_1', 'msg_1'));
    expect(emitDesktopNotification).not.toHaveBeenCalled();

    // A step's `stop` is not the end of the turn: the execution may still
    // drain steering input, so only its idle event announces readiness.
    await runtime.maybeSendPushForTrigger(stepEnded('ses_1', 'msg_1'));
    expect(emitDesktopNotification).not.toHaveBeenCalled();

    await runtime.maybeSendPushForTrigger(turnEnded('ses_1'));
    expect(emitDesktopNotification).toHaveBeenCalledTimes(1);
    expect(emitDesktopNotification.mock.calls[0][0]).toMatchObject({
      kind: 'ready',
      title: 'Build is ready',
      body: 'Claude Sonnet 5 completed the task',
    });
  });

  it('announces in the interface language when the templates are left empty', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { runtime, emitDesktopNotification } = makeRuntime({ settings: { locale: 'zh-CN' } });

    await runtime.maybeSendPushForTrigger(stepStarted('ses_1', 'msg_1'));
    await runtime.maybeSendPushForTrigger(turnEnded('ses_1'));

    expect(emitDesktopNotification.mock.calls[0][0]).toMatchObject({
      kind: 'ready',
      title: 'Build 已完成',
      body: 'Claude Sonnet 5 已完成任务',
    });
  });

  it('reaches no open window while another client is in use, unless the mode shows notifications in focus', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const cases = [
      { notificationMode: 'hidden-only', visible: true, shown: false },
      { notificationMode: 'hidden-only', visible: false, shown: true },
      { notificationMode: 'always', visible: true, shown: true },
    ];
    for (const { notificationMode, visible, shown } of cases) {
      const { runtime, emitDesktopNotification, broadcastUiNotification } = makeRuntime({
        settings: { notificationMode },
        isAnyUiVisible: () => visible,
      });
      await runtime.maybeSendPushForTrigger(stepStarted('ses_1', 'msg_1'));
      await runtime.maybeSendPushForTrigger(turnEnded('ses_1'));
      expect(emitDesktopNotification).toHaveBeenCalledTimes(shown ? 1 : 0);
      expect(broadcastUiNotification).toHaveBeenCalledTimes(shown ? 1 : 0);
    }
  });

  it('announces nothing for a user abort', async () => {
    const { runtime, emitDesktopNotification } = makeRuntime();

    await runtime.maybeSendPushForTrigger({
      type: 'session.idle',
      properties: { sessionID: 'ses_2', aborted: true, reason: 'user', error: { name: 'MessageAbortedError', message: 'aborted' } },
    });

    expect(emitDesktopNotification).not.toHaveBeenCalled();
  });

  it('stays quiet while a goal from OpenChamber\'s own metadata is active', async () => {
    const { runtime, emitDesktopNotification } = makeRuntime({
      metadata: { openchamber: { goal: { id: 'g', status: 'active', objective: 'x' } } },
    });

    await runtime.maybeSendPushForTrigger(stepStarted('ses_3', 'msg_3'));
    await runtime.maybeSendPushForTrigger(stepEnded('ses_3', 'msg_3'));
    await runtime.maybeSendPushForTrigger(turnEnded('ses_3'));

    expect(emitDesktopNotification).not.toHaveBeenCalled();
  });

  it('stays quiet for a step of an auto-review and announces the review once when it ends', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { runtime, emitDesktopNotification } = makeRuntime({
      settings: { locale: 'uk' },
      isInAutoReview: (sessionId) => sessionId === 'ses_reviewed',
    });

    await runtime.maybeSendPushForTrigger(stepStarted('ses_reviewed', 'msg_4'));
    await runtime.maybeSendPushForTrigger(turnEnded('ses_reviewed'));
    expect(emitDesktopNotification).not.toHaveBeenCalled();

    await runtime.notifyAutoReviewEnded({ sessionId: 'ses_reviewed', directory: '/repo', status: 'disputed' });
    await runtime.notifyAutoReviewEnded({ sessionId: 'ses_reviewed', directory: '/repo', status: 'failed', error: 'The reviewer session is gone.' });
    expect(emitDesktopNotification.mock.calls.map(([payload]) => payload)).toMatchObject([
      { kind: 'review', sessionId: 'ses_reviewed', title: 'Ревʼю чекає твого рішення', body: 'Щодо деяких зауважень досі суперечка' },
      { kind: 'review', title: 'Ревʼю не вдалося', body: 'The reviewer session is gone.' },
    ]);
  });

  it('announces no review end where a ready notification would not show', async () => {
    for (const settings of [{ notifyOnCompletion: false }, { nativeNotificationsEnabled: false }]) {
      const { runtime, emitDesktopNotification } = makeRuntime({ settings });
      await runtime.notifyAutoReviewEnded({ sessionId: 'ses_reviewed', directory: '/repo', status: 'clean' });
      expect(emitDesktopNotification).not.toHaveBeenCalled();
    }
    const focused = makeRuntime({ settings: { notificationMode: 'hidden-only' } });
    focused.runtime.setGetIsWindowFocused(() => true);
    await focused.runtime.notifyAutoReviewEnded({ sessionId: 'ses_reviewed', directory: '/repo', status: 'clean' });
    expect(focused.emitDesktopNotification).not.toHaveBeenCalled();
  });
});

describe('goal notification', () => {
  const settled = (status, statusReason) => ({ sessionId: 'ses_goal', directory: '/repo', status, goal: { objective: 'Ship it', statusReason } });

  it('announces how a goal ended in the interface language, on the desktop and the phone', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: { id: 'ses_goal', title: 'Release' } })));
    try {
      const made = makeRuntime({ settings: { locale: 'uk', notificationMode: 'hidden-only' }, isAnyInteractiveClientVisible: () => false });
      await made.runtime.notifyGoalSettled(settled('complete', 'verified by audit'));
      await made.runtime.notifyGoalSettled(settled('blocked', 'No access'));
      expect(made.emitDesktopNotification.mock.calls.map(([payload]) => payload)).toMatchObject([
        { kind: 'goal', title: 'Ціль завершена', body: 'Ship it', tag: 'goal-ses_goal', requireHidden: true },
        { kind: 'goal', title: 'Ціль заблокована', body: 'Ship it — No access' },
      ]);
      expect(made.sendApnsToAllUiSessions.mock.calls.map(([payload]) => payload.title)).toEqual(['Ціль завершена', 'Ціль заблокована']);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('holds the goal of a session another agent runs to the subagent switch, and of a squad worker to silence', async () => {
    const ownWork = { kind: 'operator-child', parentID: 'ses_owner' };
    const squad = { kind: 'workflow-agent', parentID: 'ses_owner', poolId: 'pool_1' };
    try {
      for (const [openchamber, notifyOnSubtasks, sent] of [[ownWork, false, 0], [ownWork, true, 1], [squad, true, 0], [undefined, false, 1]]) {
        vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: { id: 'ses_goal', metadata: { openchamber } } })));
        const made = makeRuntime({ settings: { notifyOnSubtasks }, isAnyInteractiveClientVisible: () => false });
        await made.runtime.notifyGoalSettled(settled('complete'));
        expect(made.emitDesktopNotification).toHaveBeenCalledTimes(sent);
        expect(made.sendApnsToAllUiSessions).toHaveBeenCalledTimes(sent);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('follows the switches and focus like a finished turn', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: {} })));
    try {
      for (const [settings, focused, pushes] of [
        [{ notifyOnCompletion: false }, false, 0],
        [{ nativeNotificationsEnabled: false }, false, 1],
        [{ notificationMode: 'hidden-only' }, true, 0],
      ]) {
        const made = makeRuntime({ settings, isAnyInteractiveClientVisible: () => false });
        made.runtime.setGetIsWindowFocused(() => focused);
        await made.runtime.notifyGoalSettled(settled('complete'));
        expect(made.emitDesktopNotification).not.toHaveBeenCalled();
        expect(made.broadcastUiNotification).not.toHaveBeenCalled();
        expect(made.sendApnsToAllUiSessions).toHaveBeenCalledTimes(pushes);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('error notification on v2 step failures', () => {
  const stepFailed = (sessionID, id, error) => translateWireEvent({
    type: 'session.step.failed',
    id: `evt_${id}`,
    created: 3,
    data: { sessionID, assistantMessageID: id, error },
  })[0];

  const wire = (type, sessionID, data = {}) => translateWireEvent({ type, id: `evt_${type}_${sessionID}`, created: 4, data: { sessionID, ...data } });
  const dropped = { type: 'provider.transport', message: 'Timed out waiting for response data' };

  it('announces only the end of a turn whose failed steps OpenCode retried', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { runtime, emitDesktopNotification } = makeRuntime();
    const events = [
      stepFailed('ses_4', 'msg_4', { type: 'aborted', message: 'Step interrupted' }),
      stepFailed('ses_5', 'msg_5a', dropped),
      ...wire('session.retry.scheduled', 'ses_5', { attempt: 1, at: 5, error: dropped }),
      ...wire('session.step.started', 'ses_5', { assistantMessageID: 'msg_5b' }),
      ...wire('session.step.ended', 'ses_5', { assistantMessageID: 'msg_5b', finish: 'stop' }),
      ...wire('session.execution.succeeded', 'ses_5'),
      stepFailed('ses_6', 'msg_6', dropped),
      ...wire('session.execution.failed', 'ses_6', { error: dropped }),
    ];
    for (const event of events) await runtime.maybeSendPushForTrigger(event);

    expect(emitDesktopNotification.mock.calls.map(([payload]) => [payload.kind, payload.sessionId])).toEqual([
      ['ready', 'ses_5'],
      ['error', 'ses_6'],
    ]);
  });

  it('announces exhausted auto-resume attempts and provider execution failures', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { runtime, emitDesktopNotification } = makeRuntime();
    const execution = (sessionID, error) => translateWireEvent({
      type: 'session.execution.failed',
      id: `evt_${sessionID}`,
      created: 4,
      data: { sessionID, error },
    });

    for (const event of execution('ses_6', {
      type: 'aborted',
      message: 'Execution was interrupted repeatedly and will not be resumed automatically.',
    })) {
      await runtime.maybeSendPushForTrigger(event);
    }
    expect(emitDesktopNotification).toHaveBeenCalledTimes(1);
    expect(emitDesktopNotification.mock.calls[0][0]).toMatchObject({ kind: 'error', sessionId: 'ses_6' });

    for (const event of execution('ses_7', { type: 'provider.transport', message: 'Connection reset' })) {
      await runtime.maybeSendPushForTrigger(event);
    }
    expect(emitDesktopNotification).toHaveBeenCalledTimes(2);
    expect(emitDesktopNotification.mock.calls[1][0]).toMatchObject({ kind: 'error', sessionId: 'ses_7' });
  });
});

describe('subagent error notifications', () => {
  const sessionError = (sessionID) => ({ type: 'session.error', properties: { sessionID, error: { message: 'boom' } } });
  const stubSessionRecord = (record) => {
    const fetchMock = vi.fn(async () => (record ? Response.json({ data: record }) : new Response('down', { status: 503 })));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };

  it('announces child errors when on, even with subagent completions off', async () => {
    stubSessionRecord({ id: 'ses_child', parentID: 'ses_parent' });
    try {
      const { runtime, emitDesktopNotification } = makeRuntime({ settings: { notifyOnSubtasks: false, notifyOnSubagentErrors: true } });
      await runtime.maybeSendPushForTrigger(sessionError('ses_child'));
      expect(emitDesktopNotification).toHaveBeenCalledTimes(1);
      expect(emitDesktopNotification.mock.calls[0][0]).toMatchObject({ kind: 'error', sessionId: 'ses_child' });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('suppresses a confirmed child error by default, before cooldown or dispatch', async () => {
    stubSessionRecord({ id: 'ses_child', parentID: 'ses_parent' });
    const settings = {};
    try {
      const { runtime, emitDesktopNotification, sendPushToAllUiSessions, sendApnsToAllUiSessions } = makeRuntime({
        settings,
        isAnyInteractiveClientVisible: () => false,
      });
      await runtime.maybeSendPushForTrigger(sessionError('ses_child'));
      expect(emitDesktopNotification).not.toHaveBeenCalled();
      expect(sendPushToAllUiSessions).not.toHaveBeenCalled();
      expect(sendApnsToAllUiSessions).not.toHaveBeenCalled();

      settings.notifyOnSubagentErrors = true;
      await runtime.maybeSendPushForTrigger(sessionError('ses_child'));
      expect(emitDesktopNotification).toHaveBeenCalledTimes(1);
      expect(sendPushToAllUiSessions).toHaveBeenCalledTimes(1);
      expect(sendApnsToAllUiSessions).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('filters pushes the same way with pop-ups off, and root errors still reach the phone and browser', async () => {
    const settings = { nativeNotificationsEnabled: false };
    try {
      const { runtime, emitDesktopNotification, sendPushToAllUiSessions, sendApnsToAllUiSessions } = makeRuntime({
        settings,
        isAnyInteractiveClientVisible: () => false,
      });
      stubSessionRecord({ id: 'ses_child', parentID: 'ses_parent' });
      await runtime.maybeSendPushForTrigger(sessionError('ses_child'));
      expect(sendPushToAllUiSessions).not.toHaveBeenCalled();
      expect(sendApnsToAllUiSessions).not.toHaveBeenCalled();

      stubSessionRecord({ id: 'ses_root' });
      await runtime.maybeSendPushForTrigger(sessionError('ses_root'));
      expect(sendPushToAllUiSessions).toHaveBeenCalledTimes(1);
      expect(sendApnsToAllUiSessions).toHaveBeenCalledTimes(1);

      settings.notifyOnSubagentErrors = true;
      await runtime.maybeSendPushForTrigger(sessionError('ses_child'));
      expect(sendPushToAllUiSessions).toHaveBeenCalledTimes(2);
      expect(sendApnsToAllUiSessions).toHaveBeenCalledTimes(2);
      expect(emitDesktopNotification).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps a cached child parent from session events without a session lookup', async () => {
    const fetchMock = stubSessionRecord(null);
    try {
      const { runtime, emitDesktopNotification } = makeRuntime({ settings: { notifyOnSubagentErrors: false } });
      await runtime.maybeSendPushForTrigger({ type: 'session.created', properties: { sessionID: 'ses_child', info: { id: 'ses_child', parentID: 'ses_parent' } } });
      await runtime.maybeSendPushForTrigger(sessionError('ses_child'));
      expect(emitDesktopNotification).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('announces root errors and errors whose parent cannot be confirmed when off', async () => {
    for (const sessionID of ['ses_root', 'ses_unknown']) {
      stubSessionRecord(sessionID === 'ses_root' ? { id: sessionID } : null);
      try {
        const { runtime, emitDesktopNotification } = makeRuntime({ settings: { notifyOnSubagentErrors: false } });
        await runtime.maybeSendPushForTrigger(sessionError(sessionID));
        expect(emitDesktopNotification).toHaveBeenCalledTimes(1);
        expect(emitDesktopNotification.mock.calls[0][0]).toMatchObject({ kind: 'error' });
      } finally {
        vi.unstubAllGlobals();
      }
    }
  });

  it('respects the global error toggle for child errors', async () => {
    const fetchMock = stubSessionRecord({ id: 'ses_child', parentID: 'ses_parent' });
    try {
      const { runtime, emitDesktopNotification } = makeRuntime({ settings: { notifyOnError: false, notifyOnSubagentErrors: true } });
      await runtime.maybeSendPushForTrigger(sessionError('ses_child'));
      expect(emitDesktopNotification).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('sessions agents run for their own work', () => {
  const quiet = { notifyOnSubtasks: false, notifyOnSubagentErrors: false };
  const loud = { notifyOnSubtasks: true, notifyOnSubagentErrors: true, notifyOnQuestion: true };
  const failed = (sessionID) => ({ type: 'session.error', properties: { sessionID, error: { message: 'boom' } } });
  const stubRecord = (openchamber) => vi.stubGlobal('fetch', vi.fn(async (input) => {
    const { pathname } = new URL(String(input));
    if (pathname === '/api/session/ses_worker') return openchamber ? Response.json({ data: { id: 'ses_worker', metadata: { openchamber } } }) : new Response('down', { status: 503 });
    return Response.json({ data: pathname === '/api/session/active' ? {} : [] });
  }));
  const created = (openchamber) => translateWireEvent({
    type: 'session.created', id: 'evt_created', created: 1, data: { sessionID: 'ses_worker', metadata: { openchamber } },
  });
  const sent = ({ emitDesktopNotification, broadcastUiNotification, sendPushToAllUiSessions, sendApnsToAllUiSessions }) => (
    [emitDesktopNotification, broadcastUiNotification, sendPushToAllUiSessions, sendApnsToAllUiSessions].map((send) => send.mock.calls.length)
  );
  const runEverything = async (runtime, options) => {
    await runtime.maybeSendPushForTrigger(turnEnded('ses_worker'), options);
    await runtime.maybeSendPushForTrigger(failed('ses_worker'), options);
    await runtime.maybeSendPushForTrigger({ type: 'permission.asked', properties: { sessionID: 'ses_worker', id: 'per_1', action: 'bash', resources: ['ls'] } }, options);
    await runtime.maybeSendPushForTrigger({ type: 'form.created', properties: { sessionID: 'ses_worker', form: { id: 'frm_1', title: 'Which one?' } } }, options);
    await vi.advanceTimersByTimeAsync(600);
  };

  const squad = { kind: 'workflow-agent', parentID: 'ses_owner', poolId: 'pool_1' };
  const remoteSquad = { ...squad, parentID: 'pool_1', parentKind: 'run', remoteOwner: { hub: 'hub', hubLabel: 'Mac', sessionId: 'pool_1' } };
  const ownWork = { kind: 'operator-child', parentID: 'ses_owner' };
  const remoteOwnWork = { kind: 'operator-child', remoteOwner: { hub: 'hub', hubLabel: 'Mac', sessionId: 'ses_owner' } };

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('says nothing about a squad worker anywhere, whatever the switches, read from its record or its creation', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const link of [squad, remoteSquad]) {
      for (const fromEvent of [true, false]) {
        vi.useFakeTimers();
        stubRecord(fromEvent ? null : link);
        const made = makeRuntime({ settings: loud, isAnyInteractiveClientVisible: () => false });
        if (fromEvent) for (const event of created(link)) await made.runtime.maybeSendPushForTrigger(event);
        await vi.advanceTimersByTimeAsync(fromEvent ? 5 * 60_000 : 0);
        await runEverything(made.runtime);
        expect(sent(made)).toEqual([0, 0, 0, 0]);
      }
    }
  });

  it('holds a session started with ownWork, here or for another computer, to the subagent switches', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const link of [ownWork, remoteOwnWork]) {
      for (const fromEvent of [true, false]) {
        for (const [settings, kinds] of [[quiet, []], [loud, ['ready', 'error']]]) {
          stubRecord(fromEvent ? null : link);
          const made = makeRuntime({ settings, isAnyInteractiveClientVisible: () => false });
          if (fromEvent) for (const event of created(link)) await made.runtime.maybeSendPushForTrigger(event);
          await made.runtime.maybeSendPushForTrigger(turnEnded('ses_worker'));
          await made.runtime.maybeSendPushForTrigger(failed('ses_worker'));
          expect(made.emitDesktopNotification.mock.calls.map(([payload]) => payload.kind)).toEqual(kinds);
          expect(made.sendApnsToAllUiSessions).toHaveBeenCalledTimes(kinds.length);
        }
      }
    }
  });

  it('still announces the questions and permissions of a session started with ownWork', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.useFakeTimers();
    stubRecord(ownWork);
    const made = makeRuntime({ settings: { ...quiet, notifyOnQuestion: true } });
    await runEverything(made.runtime);
    expect(made.emitDesktopNotification.mock.calls.map(([payload]) => payload.kind).sort()).toEqual(['permission', 'question']);
  });
});

describe('ready notification while background subagents run', () => {
  // Without `jobs` it is an OpenCode before 2.2.6, which has no job list.
  const stubOpenCode = ({ active, children, jobs }) => {
    vi.stubGlobal('fetch', vi.fn(async (input) => {
      const url = new URL(String(input));
      if (url.pathname === '/api/experimental/job') {
        return jobs ? Response.json({ data: jobs() }) : new Response(null, { status: 404 });
      }
      if (url.pathname === '/api/session/active') return Response.json({ data: active() });
      const child = children.find((record) => url.pathname === `/api/session/${record.id}`);
      if (child) return Response.json({ data: child });
      return Response.json({});
    }));
  };

  it('stays silent while the job list shows a subagent, and ignores a running command', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const job = (kind, sessionID) => ({ id: `job_${kind}_${sessionID}`, kind, sessionID, status: 'running', time: { started: 1 } });
    let jobs = [job('subagent', 'ses_1'), job('shell', 'ses_child')];
    stubOpenCode({ active: () => ({}), children: [], jobs: () => jobs });
    const { runtime, emitDesktopNotification } = makeRuntime();

    await runtime.maybeSendPushForTrigger(stepStarted('ses_1', 'msg_1'));
    await runtime.maybeSendPushForTrigger(turnEnded('ses_1'));
    expect(emitDesktopNotification).not.toHaveBeenCalled();

    // A dev server the subagent left running must not hold "ready" forever.
    jobs = [job('shell', 'ses_child')];
    await runtime.maybeSendPushForTrigger(turnEnded('ses_1'));
    expect(emitDesktopNotification).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('stays silent while a child session that is no OpenCode job runs', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    stubOpenCode({ active: () => ({ ses_workflow: { type: 'running' } }), children: [{ id: 'ses_workflow', parentID: 'ses_1' }], jobs: () => [] });
    const { runtime, emitDesktopNotification } = makeRuntime();

    await runtime.maybeSendPushForTrigger(stepStarted('ses_1', 'msg_1'));
    await runtime.maybeSendPushForTrigger(turnEnded('ses_1'));
    expect(emitDesktopNotification).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('stays silent on the pause and announces the real turn end', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let active = { ses_child: { type: 'running' } };
    stubOpenCode({ active: () => active, children: [{ id: 'ses_child', parentID: 'ses_1' }] });
    const { runtime, emitDesktopNotification } = makeRuntime();

    await runtime.maybeSendPushForTrigger(stepStarted('ses_1', 'msg_1'));
    await runtime.maybeSendPushForTrigger(turnEnded('ses_1'));
    expect(emitDesktopNotification).not.toHaveBeenCalled();

    // The subagent finished and OpenCode ran the parent again with its result.
    active = {};
    await runtime.maybeSendPushForTrigger(turnEnded('ses_1'));
    expect(emitDesktopNotification).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('announces the idle when the subagent check cannot be made', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })));
    const { runtime, emitDesktopNotification } = makeRuntime();

    await runtime.maybeSendPushForTrigger(stepStarted('ses_1', 'msg_1'));
    await runtime.maybeSendPushForTrigger(turnEnded('ses_1'));
    expect(emitDesktopNotification).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});

describe('a machine\'s turn', () => {
  const NODE = 'a1b2c3d4e5f6';
  const HUB = 'hub-server-id';
  const settle = async () => { for (let index = 0; index < 20; index += 1) await new Promise((resolve) => { setImmediate(resolve); }); };
  const markFor = (messageId, hub = HUB) => ({ hub, messageId, notified: null, turn: null });

  const harness = ({ settings = {}, marks = { msg_1: markFor('msg_1'), msg_2: markFor('msg_2') }, lookupTakes = 0 } = {}) => {
    const clock = { skew: 0 };
    const sendPushToAllUiSessions = vi.fn(async () => true);
    const emitDesktopNotification = vi.fn(() => true);
    const marked = [];
    const announced = [];
    let listener = null;
    const gate = createTurnPushGate({
      ownServerId: async () => HUB,
      readLocalVia: async (_sessionId, messageId) => marks[messageId] ?? null,
      markLocal: async () => undefined,
      readNodeVia: async (_nodeId, _sessionId, messageId) => marks[messageId] ?? null,
      markNode: async (nodeId, sessionId, messageId, turnId) => { marked.push({ nodeId, sessionId, messageId, turnId }); },
      whenAdmitted: async () => undefined,
      announce: (turnEnd) => announced.push(turnEnd),
      wait: async () => undefined,
      now: () => Date.now() + clock.skew,
      logger: { warn: () => undefined },
    });
    const runtime = createNotificationTriggerRuntime({
      readSettingsFromDisk: async () => ({ nativeNotificationsEnabled: true, notificationMode: 'always', notifyOnCompletion: true, ...settings }),
      prepareNotificationLastMessage: async ({ message }) => message,
      buildTemplateVariables: async () => { clock.skew += lookupTakes; return { session_name: 'Remote work' }; },
      extractLastMessageText: () => 'done',
      fetchLastAssistantMessageText: async () => 'done',
      resolveNotificationTemplate: (template) => template,
      shouldApplyResolvedTemplateMessage: () => false,
      emitDesktopNotification,
      broadcastUiNotification: vi.fn(),
      sendPushToAllUiSessions,
      sendApnsToAllUiSessions: vi.fn(async () => false),
      isAnyInteractiveClientVisible: () => false,
      buildOpenCodeUrl: (path) => `http://opencode.test${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      openRemoteFetch: () => async () => Response.json({ data: {} }),
      gateTurnPush: gate,
      subscribeRemoteTurnEnds: (next) => { listener = next; return () => undefined; },
    });
    return { runtime, sendPushToAllUiSessions, emitDesktopNotification, marked, announced, turnEnd: (turnEnd) => listener(turnEnd) };
  };

  const withFetch = async (run) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: {} })));
    try {
      await run();
    } finally {
      vi.unstubAllGlobals();
    }
  };

  it('on the hub: pushes only when the machine asks, ready and error alike, at the reply the machine named, and acknowledges that turn', () => withFetch(async () => {
    const hub = harness();
    await hub.runtime.maybeSendPushForTrigger(turnEnded('ses_m'), { spaceId: `node:${NODE}` });
    expect(hub.emitDesktopNotification).toHaveBeenCalledTimes(1);
    expect(hub.sendPushToAllUiSessions).not.toHaveBeenCalled();

    hub.turnEnd({ nodeId: NODE, sessionId: 'ses_m', messageId: 'msg_1', turnId: 'turn_1', kind: 'ready', replyId: 'msg_reply_1', announcedAt: null });
    await settle();
    expect(hub.sendPushToAllUiSessions).toHaveBeenCalledTimes(1);
    expect(hub.sendPushToAllUiSessions.mock.calls[0][0].data).toMatchObject({ sessionId: 'ses_m', type: 'ready', messageId: 'msg_reply_1' });
    expect(hub.sendPushToAllUiSessions.mock.calls[0][1].deadlineAt).toBeLessThanOrEqual(Date.now() + HUB_PUSH_DEADLINE_MS);
    expect(hub.sendPushToAllUiSessions.mock.calls[0][1].deadlineAt).toBeGreaterThan(Date.now());
    expect(hub.emitDesktopNotification).toHaveBeenCalledTimes(1);
    expect(hub.marked).toEqual([{ nodeId: NODE, sessionId: 'ses_m', messageId: 'msg_1', turnId: 'turn_1' }]);

    hub.turnEnd({ nodeId: NODE, sessionId: 'ses_m', messageId: 'msg_2', turnId: 'turn_2', kind: 'error', replyId: null, announcedAt: null });
    await settle();
    expect(hub.sendPushToAllUiSessions).toHaveBeenCalledTimes(2);
    expect(hub.sendPushToAllUiSessions.mock.calls[1][0].data).toMatchObject({ sessionId: 'ses_m', type: 'error' });
  }));

  it('on the hub: the raw turn end arriving alongside the machine\'s request cancels neither the notice nor the push', () => withFetch(async () => {
    const hub = harness();
    hub.turnEnd({ nodeId: NODE, sessionId: 'ses_m', messageId: 'msg_1', turnId: 'turn_1', kind: 'ready', replyId: 'msg_reply_1', announcedAt: null });
    await hub.runtime.maybeSendPushForTrigger(turnEnded('ses_m'), { spaceId: `node:${NODE}` });
    await settle();
    expect(hub.emitDesktopNotification).toHaveBeenCalledTimes(1);
    expect(hub.sendPushToAllUiSessions).toHaveBeenCalledTimes(1);
    expect(hub.sendPushToAllUiSessions.mock.calls[0][0].data.messageId).toBe('msg_reply_1');
  }));

  it('on the hub: a text lookup that runs past the deadline sends nothing, so the machine\'s own push is the only one', () => withFetch(async () => {
    const hub = harness({ lookupTakes: HUB_PUSH_DEADLINE_MS + 1 });
    hub.turnEnd({ nodeId: NODE, sessionId: 'ses_m', messageId: 'msg_1', turnId: 'turn_1', kind: 'ready', replyId: 'msg_reply_1', announcedAt: Date.now() });
    await settle();
    expect(hub.sendPushToAllUiSessions).not.toHaveBeenCalled();
    expect(hub.marked).toEqual([]);
  }));

  it('on the machine: tells the hub about its turn even when its own notifications are off', () => withFetch(async () => {
    const machine = harness({ settings: { notifyOnCompletion: false, notifyOnError: false } });
    const stamped = (type) => ({ type, properties: { sessionID: 'ses_own', turnMessage: { messageID: 'msg_1', turnID: `turn_${type}` } } });
    await machine.runtime.maybeSendPushForTrigger(stamped('session.idle'));
    await machine.runtime.maybeSendPushForTrigger(stamped('session.error'));
    await settle();
    expect(machine.announced.map((turnEnd) => [turnEnd.kind, turnEnd.turnId])).toEqual([['ready', 'turn_session.idle'], ['error', 'turn_session.error']]);
    expect(machine.sendPushToAllUiSessions).not.toHaveBeenCalled();
  }));
});

describe('push content in enterprise mode', () => {
  const makePushRuntime = ({ readSessionMetadata = async () => ({}), settings = {} } = {}) => {
    const sendPushToAllUiSessions = vi.fn(async () => undefined);
    const sendApnsToAllUiSessions = vi.fn(async () => undefined);
    const runtime = createNotificationTriggerRuntime({
      readSettingsFromDisk: async () => ({ nativeNotificationsEnabled: true, notificationMode: 'always', notifyOnCompletion: true, ...settings }),
      prepareNotificationLastMessage: async ({ message }) => message,
      buildTemplateVariables: async () => ({ session_name: 'Fix the billing export' }),
      extractLastMessageText: () => 'The customer table is migrated',
      fetchLastAssistantMessageText: async () => 'The customer table is migrated',
      resolveNotificationTemplate: (template, variables) => template.replace('{last_message}', variables.last_message ?? ''),
      shouldApplyResolvedTemplateMessage: () => true,
      emitDesktopNotification: vi.fn(() => true),
      broadcastUiNotification: vi.fn(),
      sendPushToAllUiSessions,
      sendApnsToAllUiSessions,
      isAnyInteractiveClientVisible: () => false,
      buildOpenCodeUrl: (path) => `http://opencode.test${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      readSessionMetadata,
    });
    return { runtime, sendPushToAllUiSessions, sendApnsToAllUiSessions };
  };

  it('delivers the opted-in waiting verdict once through web and APNs, even with generic completion on', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: {} })));
    const { runtime, sendPushToAllUiSessions, sendApnsToAllUiSessions } = makePushRuntime({
      settings: {
        notifyOnWaitingOnYou: true, locale: 'uk',
        notificationTemplates: { waitingOnYou: { title: 'Потрібна відповідь', message: '{last_message}' } },
      },
    });
    await runtime.maybeSendPushForTrigger(stepStarted('ses_1', 'msg_1'));
    const verdict = Promise.resolve({ kind: 'waitingOnYou', messageId: 'msg_1', isCurrent: () => true });
    await runtime.maybeSendPushForTrigger(turnEnded('ses_1'), { verdict });
    expect(sendPushToAllUiSessions).toHaveBeenCalledTimes(1);
    expect(sendPushToAllUiSessions.mock.calls[0][0]).toMatchObject({
      title: 'Потрібна відповідь', tag: 'ready-ses_1', data: { messageId: 'msg_1' },
    });
    expect(sendApnsToAllUiSessions.mock.calls[0][0]).toMatchObject({
      title: 'Агент чекає на тебе', sealed: { body: 'Потрібна відповідь: The customer table is migrated' },
    });
  });

  it('drops a classified turn after a disconnected stream, including its generic fallback', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: {} })));
    const { runtime, sendPushToAllUiSessions } = makePushRuntime({ settings: { notifyOnWaitingOnYou: true } });
    await runtime.maybeSendPushForTrigger(stepStarted('ses_1', 'msg_1'));
    const verdict = Promise.withResolvers();
    const delivery = runtime.maybeSendPushForTrigger(turnEnded('ses_1'), { verdict: verdict.promise });
    runtime.forgetTurnReplies();
    verdict.resolve({ kind: 'waitingOnYou', messageId: 'msg_1', isCurrent: () => true });
    await delivery;
    expect(sendPushToAllUiSessions).not.toHaveBeenCalled();
  });

  it('keeps a custom verdict template within the sealed push budget', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: {} })));
    const { runtime, sendApnsToAllUiSessions } = makePushRuntime({
      settings: {
        notifyOnWaitingOnYou: true,
        notificationTemplates: { waitingOnYou: { title: '待'.repeat(1000), message: '{last_message}' } },
      },
    });
    await runtime.maybeSendPushForTrigger(stepStarted('ses_1', 'msg_1'));
    await runtime.maybeSendPushForTrigger(turnEnded('ses_1'), {
      verdict: Promise.resolve({ kind: 'waitingOnYou', messageId: 'msg_1', isCurrent: () => true }),
    });
    const { title, sealed } = sendApnsToAllUiSessions.mock.calls[0][0];
    expect(title).toBe('Waiting on you');
    expect(Buffer.byteLength(sealPushContent(Buffer.alloc(32).toString('base64'), sealed))).toBeLessThan(2_000);
  });

  it('waits the quiet period for work done and drops it if the user resumes first', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: {} })));
    const { runtime, sendPushToAllUiSessions } = makePushRuntime({
      settings: { notifyOnWorkDone: true, notifyOnCompletion: false },
    });
    const verdict = Promise.resolve({ kind: 'workDone', messageId: 'msg_1', isCurrent: () => true });
    for (const id of ['ses_done', 'ses_resumed']) {
      await runtime.maybeSendPushForTrigger(stepStarted(id, 'msg_1'));
      await runtime.maybeSendPushForTrigger(turnEnded(id), { verdict });
    }
    await vi.advanceTimersByTimeAsync(599_999);
    expect(sendPushToAllUiSessions).not.toHaveBeenCalled();
    await runtime.maybeSendPushForTrigger({
      type: 'session.status',
      properties: { sessionID: 'ses_resumed', status: { type: 'busy' }, turnStartedAt: Date.now() },
    });
    await vi.advanceTimersByTimeAsync(1);
    expect(sendPushToAllUiSessions).toHaveBeenCalledTimes(1);
    expect(sendPushToAllUiSessions.mock.calls[0][0]).toMatchObject({
      title: 'Work looks done', data: { sessionId: 'ses_done', messageId: 'msg_1' },
    });
    vi.useRealTimers();
  });

  it('sends only the scenario title and the deep link, on both channels', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: {} })));
    process.env.OPENCHAMBER_ENTERPRISE_MODE = 'true';
    try {
      const { runtime, sendPushToAllUiSessions, sendApnsToAllUiSessions } = makePushRuntime();
      await runtime.maybeSendPushForTrigger(stepStarted('ses_e', 'msg_e'));
      await runtime.maybeSendPushForTrigger(turnEnded('ses_e'));

      const web = sendPushToAllUiSessions.mock.calls[0][0];
      expect(web).toMatchObject({ title: 'Agent response is ready', body: '', data: { sessionId: 'ses_e', type: 'ready' } });
      expect(web.data.sessionName).toBeUndefined();
      expect(sendApnsToAllUiSessions.mock.calls[0][0]).toMatchObject({ title: 'Agent response is ready', body: '' });
      expect(sendApnsToAllUiSessions.mock.calls[0][0].sealed).toBeUndefined();
      expect(JSON.stringify([web, sendApnsToAllUiSessions.mock.calls[0][0]])).not.toMatch(/billing|customer/);
    } finally {
      delete process.env.OPENCHAMBER_ENTERPRISE_MODE;
      vi.unstubAllGlobals();
    }
  });

  it('names the reply it announces, so a tap opens at that message', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: {} })));
    try {
      const { runtime, sendPushToAllUiSessions, sendApnsToAllUiSessions } = makePushRuntime();
      await runtime.maybeSendPushForTrigger(stepStarted('ses_t', 'msg_t'));
      await runtime.maybeSendPushForTrigger(turnEnded('ses_t'));

      const web = sendPushToAllUiSessions.mock.calls[0][0];
      expect(web.data).toMatchObject({ sessionId: 'ses_t', messageId: 'msg_t' });
      // The PWA service worker navigates to this url, so it carries the message too.
      expect(web.data.url).toBe('/?session=ses_t&message=msg_t');
      // A phone reads the field, not the url: APNs payloads carry no url.
      expect(sendApnsToAllUiSessions.mock.calls[0][0].data).toMatchObject({ sessionId: 'ses_t', messageId: 'msg_t' });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('names no reply for a /btw session, so a tap keeps its parent-and-panel landing', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    // The /btw marker sits only in the pending legacy record OpenChamber's metadata
    // read overlays; the raw OpenCode session does not carry it yet.
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: { id: 'ses_b', metadata: {} } })));
    const readSessionMetadata = async (id) => (id === 'ses_b' ? { openchamber: { kind: 'btw', originalSessionID: 'ses_parent' } } : {});
    try {
      const { runtime, sendPushToAllUiSessions, sendApnsToAllUiSessions } = makePushRuntime({ readSessionMetadata });
      await runtime.maybeSendPushForTrigger(stepStarted('ses_b', 'msg_b'));
      await runtime.maybeSendPushForTrigger(turnEnded('ses_b'));

      const web = sendPushToAllUiSessions.mock.calls[0][0];
      expect(web.data).toMatchObject({ sessionId: 'ses_b', type: 'ready' });
      expect(web.data.messageId).toBeUndefined();
      expect(web.data.url).toBe('/?session=ses_b');
      expect(sendApnsToAllUiSessions.mock.calls[0][0].data.messageId).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('names no reply when a new turn fails before its first step', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: {} })));
    // The error comes after the turn start, never in the same millisecond.
    let clock = Date.now();
    const now = vi.spyOn(Date, 'now').mockImplementation(() => (clock += 10));
    try {
      const { runtime, sendPushToAllUiSessions, sendApnsToAllUiSessions } = makePushRuntime();
      await runtime.maybeSendPushForTrigger(stepStarted('ses_f', 'msg_prev'));
      await runtime.maybeSendPushForTrigger(turnEnded('ses_f'));
      expect(sendPushToAllUiSessions.mock.calls[0][0].data).toMatchObject({ messageId: 'msg_prev' });

      await runtime.maybeSendPushForTrigger({ type: 'session.status', properties: { sessionID: 'ses_f', status: { type: 'busy' }, turnStartedAt: 20 } });
      await runtime.maybeSendPushForTrigger({ type: 'session.error', properties: { sessionID: 'ses_f', error: { message: 'Provider rejected the request' } } });

      const web = sendPushToAllUiSessions.mock.calls[1][0];
      expect(web.data).toMatchObject({ sessionId: 'ses_f', type: 'error' });
      expect(web.data.messageId).toBeUndefined();
      expect(web.data.url).toBe('/?session=ses_f');
      expect(sendApnsToAllUiSessions.mock.calls[1][0].data.messageId).toBeUndefined();
    } finally {
      now.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('names no reply for a session whose metadata cannot be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: {} })));
    try {
      const { runtime, sendPushToAllUiSessions } = makePushRuntime({ readSessionMetadata: async () => { throw new Error('offline'); } });
      await runtime.maybeSendPushForTrigger(stepStarted('ses_u', 'msg_u'));
      await runtime.maybeSendPushForTrigger(turnEnded('ses_u'));
      expect(sendPushToAllUiSessions.mock.calls[0][0].data.url).toBe('/?session=ses_u');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('names a reply seen only through its finished step', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: {} })));
    try {
      // Joined mid-turn: the step start (with agent and model) was never seen.
      const { runtime, sendPushToAllUiSessions } = makePushRuntime();
      await runtime.maybeSendPushForTrigger(stepEnded('ses_j', 'msg_j'));
      await runtime.maybeSendPushForTrigger(turnEnded('ses_j'));
      expect(sendPushToAllUiSessions.mock.calls[0][0].data).toMatchObject({ messageId: 'msg_j' });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('names no earlier reply when the next turn start was missed or the stream dropped', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: {} })));
    let clock = Date.now();
    const now = vi.spyOn(Date, 'now').mockImplementation(() => (clock += 10));
    try {
      const { runtime, sendPushToAllUiSessions } = makePushRuntime();
      // The previous turn ended; the next turn's start never arrived.
      await runtime.maybeSendPushForTrigger(stepStarted('ses_m', 'msg_prev'));
      await runtime.maybeSendPushForTrigger(turnEnded('ses_m'));
      await runtime.maybeSendPushForTrigger({ type: 'session.error', properties: { sessionID: 'ses_m', error: { message: 'Provider rejected the request' } } });
      expect(sendPushToAllUiSessions.mock.calls[1][0].data.url).toBe('/?session=ses_m');

      // The stream dropped mid-turn, so neither the end nor the next start was seen.
      await runtime.maybeSendPushForTrigger(stepStarted('ses_g', 'msg_gap'));
      runtime.forgetTurnReplies();
      await runtime.maybeSendPushForTrigger({ type: 'session.error', properties: { sessionID: 'ses_g', error: { message: 'Provider rejected the request' } } });
      expect(sendPushToAllUiSessions.mock.calls[2][0].data.url).toBe('/?session=ses_g');
    } finally {
      now.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('gives a phone with a push key the session name and the reply', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: {} })));
    try {
      const { runtime, sendPushToAllUiSessions, sendApnsToAllUiSessions } = makePushRuntime();
      await runtime.maybeSendPushForTrigger(stepStarted('ses_p', 'msg_p'));
      await runtime.maybeSendPushForTrigger(turnEnded('ses_p'));

      const apns = sendApnsToAllUiSessions.mock.calls[0][0];
      // The clear text stays generic; the reply rides only in `sealed`.
      expect(apns).toMatchObject({ title: 'Agent response is ready', body: 'Fix the billing export' });
      expect(apns.sealed).toEqual({ title: 'Fix the billing export', body: 'The customer table is migrated' });
      expect(sendPushToAllUiSessions.mock.calls[0][0].phoneBody).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('phone text for permissions and questions', () => {
  const makeAskRuntime = () => {
    const sendApnsToAllUiSessions = vi.fn(async () => undefined);
    const emitDesktopNotification = vi.fn(() => true);
    const runtime = createNotificationTriggerRuntime({
      readSettingsFromDisk: async () => ({ nativeNotificationsEnabled: true, notificationMode: 'always', notifyOnQuestion: true }),
      buildTemplateVariables: async () => ({ session_name: 'Fix login redirect loop' }),
      resolveNotificationTemplate: (template, variables) => template.replace('{last_message}', variables.last_message ?? ''),
      shouldApplyResolvedTemplateMessage: () => true,
      emitDesktopNotification,
      broadcastUiNotification: vi.fn(),
      sendPushToAllUiSessions: vi.fn(async () => undefined),
      sendApnsToAllUiSessions,
      isAnyInteractiveClientVisible: () => false,
    });
    return { runtime, sendApnsToAllUiSessions, emitDesktopNotification };
  };

  const permissionAsked = (id, action, resources) => ({
    type: 'permission.asked',
    properties: { sessionID: 'ses_1', id, action, resources },
  });

  it('names the command or file the agent wants, on the phone and on desktop', async () => {
    vi.useFakeTimers();
    const { runtime, sendApnsToAllUiSessions, emitDesktopNotification } = makeAskRuntime();

    await runtime.maybeSendPushForTrigger(permissionAsked('per_1', 'bash', ['git push origin bohdan/dev']));
    await vi.advanceTimersByTimeAsync(600);
    await runtime.maybeSendPushForTrigger(permissionAsked('per_2', 'edit', ['~/.ssh/config']));
    await vi.advanceTimersByTimeAsync(600);
    await runtime.maybeSendPushForTrigger(permissionAsked('per_3', 'webfetch', ['https://example.com']));
    await vi.advanceTimersByTimeAsync(600);
    vi.useRealTimers();

    expect(sendApnsToAllUiSessions.mock.calls.map(([payload]) => payload.sealed)).toEqual([
      { title: 'Fix login redirect loop', body: 'Wants to run: git push origin bohdan/dev' },
      { title: 'Fix login redirect loop', body: 'Wants to edit: ~/.ssh/config' },
      { title: 'Fix login redirect loop', body: 'Wants permission: webfetch: https://example.com' },
    ]);
    expect(emitDesktopNotification.mock.calls[0][0].body).toBe('bash: git push origin bohdan/dev');
  });

  it('names the command, and not the safety net\'s line, for a request the safety net held', async () => {
    vi.useFakeTimers();
    const { runtime, emitDesktopNotification } = makeAskRuntime();
    const held = permissionAsked('per_held', 'shell', ['git push --force origin main']);
    held.properties.message = 'Held by safety net · git_history';
    await runtime.maybeSendPushForTrigger(held);
    await vi.advanceTimersByTimeAsync(600);
    vi.useRealTimers();
    expect(emitDesktopNotification.mock.calls[0][0].body).toBe('shell: git push --force origin main');
  });

  it('puts the question on the phone', async () => {
    vi.useFakeTimers();
    const { runtime, sendApnsToAllUiSessions } = makeAskRuntime();

    await runtime.maybeSendPushForTrigger({
      type: 'form.created',
      properties: {
        sessionID: 'ses_1',
        form: { id: 'frm_1', sessionID: 'ses_1', title: 'Logout', fields: [{ key: 'q', type: 'string', title: 'Should logout also forget the remembered device?' }] },
      },
    });
    await vi.advanceTimersByTimeAsync(600);
    vi.useRealTimers();

    expect(sendApnsToAllUiSessions.mock.calls[0][0].sealed).toEqual({
      title: 'Fix login redirect loop',
      body: 'Question: Should logout also forget the remembered device?',
    });
  });

  it('keeps hook arguments and guard reasons off the lock screen and desktop', async () => {
    vi.useFakeTimers();
    const { runtime, sendApnsToAllUiSessions, emitDesktopNotification } = makeAskRuntime();
    try {
      await runtime.maybeSendPushForTrigger({
        type: 'form.created',
        properties: {
          sessionID: 'ses_1',
          form: { id: 'frm_1', title: 'Approval required',
            metadata: { kind: 'openchamber.hook-consent', tool: 'shell', purpose: 'Read reviews' },
            fields: [{ key: 'approval', title: 'Allow shell?', description: 'Read reviews\n\ngh api graphql · /work\n\nGuard reason' }] },
        },
      });
      await vi.advanceTimersByTimeAsync(600);
      expect(sendApnsToAllUiSessions.mock.calls[0][0].sealed.body).toBe('Question: Allow shell?');
      expect(emitDesktopNotification.mock.calls[0][0].body).toBe('Allow shell?');
    } finally { vi.useRealTimers(); }
  });
});

describe('subagent finish with subagent notifications off', () => {
  const makeSubtaskRuntime = () => {
    const emitDesktopNotification = vi.fn(() => true);
    const runtime = createNotificationTriggerRuntime({
      readSettingsFromDisk: async () => ({ nativeNotificationsEnabled: true, notificationMode: 'always', notifyOnCompletion: true, notifyOnSubtasks: false }),
      prepareNotificationLastMessage: async ({ message }) => message,
      buildTemplateVariables: async () => ({}),
      extractLastMessageText: () => 'done',
      fetchLastAssistantMessageText: async () => 'done',
      resolveNotificationTemplate: () => '',
      shouldApplyResolvedTemplateMessage: () => false,
      emitDesktopNotification,
      broadcastUiNotification: vi.fn(),
      sendPushToAllUiSessions: vi.fn(async () => undefined),
      sendApnsToAllUiSessions: vi.fn(async () => undefined),
      isAnyInteractiveClientVisible: () => true,
      buildOpenCodeUrl: (path) => `http://opencode.test${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      readSessionMetadata: async () => ({}),
    });
    return { runtime, emitDesktopNotification };
  };

  // OpenCode answers `GET /api/session/:id` as `{ data }` with no `location`.
  const stubSessionRecord = () => {
    vi.stubGlobal('fetch', vi.fn(async (input) => {
      const url = new URL(String(input));
      if (url.pathname === '/api/session/active') return Response.json({ data: {} });
      if (url.pathname === '/api/session/ses_child') return Response.json({ data: { id: 'ses_child', parentID: 'ses_parent' } });
      return Response.json({ data: [], cursor: {} });
    }));
  };

  it('reads the parent from the session record envelope', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    stubSessionRecord();
    const { runtime, emitDesktopNotification } = makeSubtaskRuntime();

    await runtime.maybeSendPushForTrigger(stepStarted('ses_child', 'msg_c'));
    await runtime.maybeSendPushForTrigger(turnEnded('ses_child'));
    expect(emitDesktopNotification).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('a partial session update does not erase a known parent', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })));
    const { runtime, emitDesktopNotification } = makeSubtaskRuntime();

    await runtime.maybeSendPushForTrigger({ type: 'session.created', properties: { sessionID: 'ses_child', info: { id: 'ses_child', parentID: 'ses_parent' } } });
    // Usage updates arrive as `session.updated` with a partial record.
    await runtime.maybeSendPushForTrigger({ type: 'session.updated', properties: { sessionID: 'ses_child', info: { id: 'ses_child', cost: 1 } } });
    await runtime.maybeSendPushForTrigger(stepStarted('ses_child', 'msg_c'));
    await runtime.maybeSendPushForTrigger(turnEnded('ses_child'));
    expect(emitDesktopNotification).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe('input-needed notification for a page that waits for an answer', () => {
  it('notifies like a form, with the page title as the ask, and opens its session', async () => {
    vi.useFakeTimers();
    const emitDesktopNotification = vi.fn(() => true);
    const sendApnsToAllUiSessions = vi.fn(async () => undefined);
    const runtime = createNotificationTriggerRuntime({
      readSettingsFromDisk: async () => ({ nativeNotificationsEnabled: true, notificationMode: 'always', notifyOnQuestion: true }),
      buildTemplateVariables: async () => ({ session_name: 'Sidebar cleanup' }),
      resolveNotificationTemplate: (template, variables) => template.replace('{last_message}', variables.last_message ?? ''),
      shouldApplyResolvedTemplateMessage: () => true,
      emitDesktopNotification,
      broadcastUiNotification: vi.fn(),
      sendPushToAllUiSessions: vi.fn(async () => undefined),
      sendApnsToAllUiSessions,
      isAnyInteractiveClientVisible: () => false,
    });

    await runtime.maybeSendPushForTrigger({
      type: 'openchamber:page-waiting',
      properties: { sessionID: 'ses_1', directory: '/repo', page: { id: 'call_1', title: 'Pick a session row layout' } },
    });
    await vi.advanceTimersByTimeAsync(600);
    vi.useRealTimers();

    expect(emitDesktopNotification.mock.calls[0][0]).toMatchObject({
      kind: 'question', title: 'Input needed', body: 'Pick a session row layout', sessionId: 'ses_1', directory: '/repo', tag: 'question-ses_1',
    });
    expect(sendApnsToAllUiSessions.mock.calls[0][0].sealed).toEqual({ title: 'Sidebar cleanup', body: 'Question: Pick a session row layout' });
  });

  it('stays quiet when question notifications are off', async () => {
    vi.useFakeTimers();
    const emitDesktopNotification = vi.fn(() => true);
    const runtime = createNotificationTriggerRuntime({
      readSettingsFromDisk: async () => ({ nativeNotificationsEnabled: true, notificationMode: 'always', notifyOnQuestion: false }),
      buildTemplateVariables: async () => ({}),
      resolveNotificationTemplate: () => '',
      shouldApplyResolvedTemplateMessage: () => false,
      emitDesktopNotification,
      broadcastUiNotification: vi.fn(),
      sendPushToAllUiSessions: vi.fn(async () => undefined),
      sendApnsToAllUiSessions: vi.fn(async () => undefined),
      isAnyInteractiveClientVisible: () => false,
    });

    await runtime.maybeSendPushForTrigger({ type: 'openchamber:page-waiting', properties: { sessionID: 'ses_1', page: { id: 'call_1', title: 'Pick' } } });
    await vi.advanceTimersByTimeAsync(600);
    vi.useRealTimers();

    expect(emitDesktopNotification).not.toHaveBeenCalled();
  });
});

describe('input-needed notification for an MCP elicitation', () => {
  it('opens the app, since the form belongs to no session', async () => {
    vi.useFakeTimers();
    const emitDesktopNotification = vi.fn(() => true);
    const sendPushToAllUiSessions = vi.fn(async () => undefined);
    const buildTemplateVariables = vi.fn(async () => ({}));
    const runtime = createNotificationTriggerRuntime({
      readSettingsFromDisk: async () => ({ nativeNotificationsEnabled: true, notificationMode: 'always', notifyOnQuestion: true }),
      buildTemplateVariables,
      resolveNotificationTemplate: () => '',
      shouldApplyResolvedTemplateMessage: () => false,
      emitDesktopNotification,
      broadcastUiNotification: vi.fn(),
      sendPushToAllUiSessions,
      sendApnsToAllUiSessions: vi.fn(async () => undefined),
      isAnyInteractiveClientVisible: () => false,
    });

    await runtime.maybeSendPushForTrigger({
      type: 'form.created',
      properties: {
        sessionID: 'global',
        form: {
          id: 'frm_1',
          sessionID: 'global',
          title: 'azure-devops is requesting input',
          fields: [{ key: 'project', type: 'string', title: 'Project', description: 'The Azure DevOps project.' }],
        },
      },
    });
    await vi.advanceTimersByTimeAsync(600);
    vi.useRealTimers();

    expect(buildTemplateVariables.mock.calls[0][1]).toBeUndefined();
    expect(emitDesktopNotification.mock.calls[0][0]).toMatchObject({ kind: 'question', title: 'azure-devops is requesting input' });
    expect(emitDesktopNotification.mock.calls[0][0].sessionId).toBeUndefined();
    const push = sendPushToAllUiSessions.mock.calls[0][0];
    expect(push.data.url).toBe('/');
    expect(push.data.sessionId).toBeUndefined();
  });
});

describe('notification project through the trigger runtime', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('names the project of the session, on this server or on a machine, not the active project', async () => {
    const settings = {
      nativeNotificationsEnabled: true,
      notificationMode: 'always',
      notifyOnCompletion: true,
      locale: 'en',
      activeProjectId: 'project-a',
      projects: [
        { id: 'project-a', label: 'Project A', path: '/work/project-a' },
        { id: 'project-b', label: 'Project B', path: '/work/project-b' },
      ],
      notificationTemplates: {
        completion: { title: '{project_name} · {session_name}', message: '{last_message}' },
      },
    };
    const readSettingsFromDisk = async () => settings;
    vi.stubGlobal('fetch', vi.fn(async (input) => {
      const url = new URL(String(input));
      if (url.pathname === '/api/session/active') return Response.json({ data: {} });
      if (url.pathname === '/api/session') return Response.json({ data: [], cursor: {} });
      if (url.pathname === '/api/session/ses_b') {
        return Response.json({ data: { id: 'ses_b', title: 'Session B', parentID: null, location: { directory: '/work/project-b' } } });
      }
      return new Response(null, { status: 404 });
    }));

    const templates = createNotificationTemplateRuntime({
      readSettingsFromDisk,
      buildOpenCodeUrl: (fetchPath) => `http://opencode.test${fetchPath}`,
      getOpenCodeAuthHeaders: () => ({}),
      resolveGitBinaryForSpawn: () => 'git',
    });
    const emitDesktopNotification = vi.fn(() => true);
    const machineFetch = async () => Response.json({ data: { id: 'ses_remote', title: 'Remote work', parentID: null, location: { directory: '/home/me/notes' } } });
    const runtime = createNotificationTriggerRuntime({
      readSettingsFromDisk,
      readSessionMetadata: async () => ({}),
      prepareNotificationLastMessage: async ({ message }) => message,
      buildTemplateVariables: templates.buildTemplateVariables,
      extractLastMessageText: () => 'done',
      fetchLastAssistantMessageText: async () => 'done',
      resolveNotificationTemplate: templates.resolveNotificationTemplate,
      shouldApplyResolvedTemplateMessage: templates.shouldApplyResolvedTemplateMessage,
      emitDesktopNotification,
      broadcastUiNotification: vi.fn(),
      sendPushToAllUiSessions: vi.fn(async () => undefined),
      sendApnsToAllUiSessions: vi.fn(async () => undefined),
      isAnyInteractiveClientVisible: () => true,
      buildOpenCodeUrl: (fetchPath) => `http://opencode.test${fetchPath}`,
      getOpenCodeAuthHeaders: () => ({}),
      openRemoteFetch: (remoteKey) => (remoteKey === 'node:0123456789ab' ? machineFetch : null),
      nameRemoteProject: async (remoteKey, directory) => (remoteKey === 'node:0123456789ab' && directory === '/home/me/notes' ? 'Notes' : 'unexpected'),
    });

    await runtime.maybeSendPushForTrigger(stepStarted('ses_b', 'msg_b'));
    await runtime.maybeSendPushForTrigger(turnEnded('ses_b'));
    await runtime.maybeSendPushForTrigger(turnEnded('ses_remote'), { spaceId: 'node:0123456789ab' });

    expect(emitDesktopNotification).toHaveBeenCalledTimes(2);
    expect(emitDesktopNotification.mock.calls[0][0]).toMatchObject({
      kind: 'ready',
      title: 'Project B · Session B',
    });
    expect(emitDesktopNotification.mock.calls[1][0].title).toBe('Notes · Remote work');
  });

  it('names the machine a session runs on, and none for a session on this computer', async () => {
    const emitDesktopNotification = vi.fn(() => true);
    const settings = {
      nativeNotificationsEnabled: true,
      notificationMode: 'always',
      notifyOnCompletion: true,
      locale: 'en',
      notificationTemplates: { completion: { title: '{session_name} [{machine_name}]', message: '{last_message}' } },
    };
    const readSettingsFromDisk = async () => settings;
    const answers = (sessionId, title) => vi.fn(async (input) => {
      const url = new URL(String(input));
      if (url.pathname === `/api/session/${sessionId}`) return Response.json({ data: { id: sessionId, title, parentID: null } });
      if (url.pathname === '/api/session/active') return Response.json({ data: {} });
      if (url.pathname === '/api/session') return Response.json({ data: [], cursor: {} });
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal('fetch', answers('ses_local', 'Local work'));

    const templates = createNotificationTemplateRuntime({
      readSettingsFromDisk,
      buildOpenCodeUrl: (fetchPath) => `http://opencode.test${fetchPath}`,
      getOpenCodeAuthHeaders: () => ({}),
      resolveGitBinaryForSpawn: () => 'git',
    });
    const runtime = createNotificationTriggerRuntime({
      readSettingsFromDisk,
      readSessionMetadata: async () => ({}),
      prepareNotificationLastMessage: async ({ message }) => message,
      buildTemplateVariables: templates.buildTemplateVariables,
      extractLastMessageText: () => 'done',
      fetchLastAssistantMessageText: async () => 'done',
      resolveNotificationTemplate: templates.resolveNotificationTemplate,
      shouldApplyResolvedTemplateMessage: templates.shouldApplyResolvedTemplateMessage,
      emitDesktopNotification,
      broadcastUiNotification: vi.fn(),
      sendPushToAllUiSessions: vi.fn(async () => undefined),
      sendApnsToAllUiSessions: vi.fn(async () => undefined),
      isAnyInteractiveClientVisible: () => true,
      buildOpenCodeUrl: (fetchPath) => `http://opencode.test${fetchPath}`,
      getOpenCodeAuthHeaders: () => ({}),
      openRemoteFetch: (remoteKey) => (remoteKey === 'node:0123456789ab' ? answers('ses_remote', 'Remote work') : null),
      nameRemoteMachine: async (remoteKey) => (remoteKey === 'node:0123456789ab' ? 'Studio' : 'unexpected'),
    });

    await runtime.maybeSendPushForTrigger(turnEnded('ses_remote'), { spaceId: 'node:0123456789ab' });
    await runtime.maybeSendPushForTrigger(turnEnded('ses_local'));

    expect(emitDesktopNotification.mock.calls.map(([notice]) => notice.title)).toEqual(['Remote work [Studio]', 'Local work []']);
  });
});

describe('notifications for a chat of an isolated space', () => {
  // The chat lives in the OpenCode inside the space; the host's OpenCode answers 404 for it.
  const SPACE = '32aa0c80b805';
  const SESSION = 'ses_space_1';
  const insideAnswers = ({ parentID = null, metadata = {} } = {}) => vi.fn(async (input) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/session/active') return Response.json({ data: {} });
    if (url.pathname === '/api/session') return Response.json({ data: [], cursor: {} });
    if (url.pathname === `/api/session/${SESSION}`) return Response.json({ data: { id: SESSION, title: '2+2 answer', parentID, metadata } });
    if (url.pathname === `/api/session/${SESSION}/message`) {
      return Response.json({ data: [{ id: 'msg_1', type: 'assistant', finish: 'stop', content: [{ type: 'text', text: '2+2 is 4.' }] }], cursor: {} });
    }
    return new Response(null, { status: 404 });
  });

  const makeSpaceRuntime = ({ settings = {}, inside = insideAnswers() } = {}) => {
    const hostFetch = vi.fn(async () => new Response(null, { status: 404 }));
    vi.stubGlobal('fetch', hostFetch);
    const readSettingsFromDisk = async () => ({ nativeNotificationsEnabled: true, notificationMode: 'always', notifyOnCompletion: true, notifyOnQuestion: true, ...settings });
    const templates = createNotificationTemplateRuntime({
      readSettingsFromDisk,
      buildOpenCodeUrl: (path) => `http://opencode.test${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      resolveGitBinaryForSpawn: () => 'git',
    });
    const emitDesktopNotification = vi.fn(() => true);
    const sendApnsToAllUiSessions = vi.fn(async () => undefined);
    // The host's own metadata store reads the host's OpenCode.
    const readSessionMetadata = vi.fn(async () => ({}));
    const runtime = createNotificationTriggerRuntime({
      readSettingsFromDisk,
      readSessionMetadata,
      prepareNotificationLastMessage: async ({ message }) => message,
      buildTemplateVariables: templates.buildTemplateVariables,
      extractLastMessageText: templates.extractLastMessageText,
      fetchLastAssistantMessageText: templates.fetchLastAssistantMessageText,
      resolveNotificationTemplate: templates.resolveNotificationTemplate,
      shouldApplyResolvedTemplateMessage: templates.shouldApplyResolvedTemplateMessage,
      emitDesktopNotification,
      broadcastUiNotification: vi.fn(),
      sendPushToAllUiSessions: vi.fn(async () => undefined),
      sendApnsToAllUiSessions,
      isAnyInteractiveClientVisible: () => false,
      buildOpenCodeUrl: (path) => `http://opencode.test${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      getSpacesHost: () => ({ openCodeFetchFor: (spaceId) => (spaceId === SPACE ? inside : null) }),
    });
    return { runtime, hostFetch, inside, emitDesktopNotification, sendApnsToAllUiSessions, readSessionMetadata };
  };

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('gives the phone the chat name and the reply, read inside the space', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { runtime, hostFetch, inside, emitDesktopNotification, sendApnsToAllUiSessions, readSessionMetadata } = makeSpaceRuntime();

    await runtime.maybeSendPushForTrigger(stepStarted(SESSION, 'msg_1'), { spaceId: SPACE });
    await runtime.maybeSendPushForTrigger(turnEnded(SESSION), { spaceId: SPACE });

    expect(emitDesktopNotification).toHaveBeenCalledTimes(1);
    expect(readSessionMetadata).not.toHaveBeenCalled();
    expect(sendApnsToAllUiSessions.mock.calls[0][0]).toMatchObject({
      body: '2+2 answer',
      sealed: { title: '2+2 answer', body: '2+2 is 4.' },
    });
    expect(inside).toHaveBeenCalled();
    expect(hostFetch).not.toHaveBeenCalled();
  });

  it('announces a main chat of a space with subagent notifications off', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { runtime, hostFetch, emitDesktopNotification } = makeSpaceRuntime({ settings: { notifyOnSubtasks: false } });

    await runtime.maybeSendPushForTrigger(stepStarted(SESSION, 'msg_1'), { spaceId: SPACE });
    await runtime.maybeSendPushForTrigger(turnEnded(SESSION), { spaceId: SPACE });

    expect(emitDesktopNotification).toHaveBeenCalledTimes(1);
    expect(hostFetch).not.toHaveBeenCalled();
  });

  it('stays quiet while a goal in the space\'s own record is active', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { runtime, emitDesktopNotification } = makeSpaceRuntime({
      inside: insideAnswers({ metadata: { openchamber: { goal: { id: 'g', status: 'active', objective: 'x' } } } }),
    });

    await runtime.maybeSendPushForTrigger(stepStarted(SESSION, 'msg_1'), { spaceId: SPACE });
    await runtime.maybeSendPushForTrigger(turnEnded(SESSION), { spaceId: SPACE });

    expect(emitDesktopNotification).not.toHaveBeenCalled();
  });

  it('still stays quiet for a subagent of a space with subagent notifications off', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { runtime, emitDesktopNotification } = makeSpaceRuntime({ settings: { notifyOnSubtasks: false }, inside: insideAnswers({ parentID: 'ses_parent' }) });

    await runtime.maybeSendPushForTrigger(stepStarted(SESSION, 'msg_1'), { spaceId: SPACE });
    await runtime.maybeSendPushForTrigger(turnEnded(SESSION), { spaceId: SPACE });

    expect(emitDesktopNotification).not.toHaveBeenCalled();
  });

  it('asks the host\'s OpenCode nothing about a space\'s request', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { runtime, hostFetch, emitDesktopNotification, sendApnsToAllUiSessions } = makeSpaceRuntime();

    await runtime.maybeSendPushForTrigger({
      type: 'permission.asked',
      properties: { id: 'per_1', sessionID: SESSION, directory: `/spaces/${SPACE}/project`, action: 'read', resources: ['/etc/hostname'] },
    }, { spaceId: SPACE });
    await vi.advanceTimersByTimeAsync(600);

    expect(emitDesktopNotification).toHaveBeenCalledTimes(1);
    expect(sendApnsToAllUiSessions.mock.calls[0][0]).toMatchObject({ body: '2+2 answer' });
    expect(hostFetch).not.toHaveBeenCalled();
  });

  it('falls back to the generic text, without the host\'s OpenCode, when the space cannot be asked', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { runtime, hostFetch, emitDesktopNotification, sendApnsToAllUiSessions } = makeSpaceRuntime({
      inside: vi.fn(async () => { throw new Error('space_not_running'); }),
    });

    await runtime.maybeSendPushForTrigger(stepStarted(SESSION, 'msg_1'), { spaceId: SPACE });
    await runtime.maybeSendPushForTrigger(turnEnded(SESSION), { spaceId: SPACE });

    expect(emitDesktopNotification).toHaveBeenCalledTimes(1);
    expect(sendApnsToAllUiSessions.mock.calls[0][0]).toMatchObject({ body: 'Session', sealed: undefined });
    expect(hostFetch).not.toHaveBeenCalled();
  });
});

describe('clearing a pushed notification once its cause is handled', () => {
  const makeClearRuntime = ({
    desktopVisible = () => false,
    buildTemplateVariables = async () => ({ session_name: 'Login fix' }),
    openPushTagsStore = null,
    spaceFetchFor,
    spaceIdForSession,
  } = {}) => {
    const sendPushToAllUiSessions = vi.fn(async () => undefined);
    const sendApnsToAllUiSessions = vi.fn(async () => undefined);
    const clearApnsNotifications = vi.fn(async () => undefined);
    const runtime = createNotificationTriggerRuntime({
      readSettingsFromDisk: async () => ({ nativeNotificationsEnabled: false, notificationMode: 'always', notifyOnCompletion: true, notifyOnQuestion: true }),
      prepareNotificationLastMessage: async ({ message }) => message,
      buildTemplateVariables,
      extractLastMessageText: () => 'done',
      fetchLastAssistantMessageText: async () => 'done',
      resolveNotificationTemplate: () => '',
      shouldApplyResolvedTemplateMessage: () => false,
      emitDesktopNotification: vi.fn(() => true),
      broadcastUiNotification: vi.fn(),
      sendPushToAllUiSessions,
      sendApnsToAllUiSessions,
      clearApnsNotifications,
      openPushTagsStore,
      isAnyInteractiveClientVisible: desktopVisible,
      getSpacesHost: spaceFetchFor ? () => ({
        openCodeFetchFor: spaceFetchFor,
        index: { claimedBy: spaceIdForSession ?? (() => null) },
      }) : undefined,
      buildOpenCodeUrl: (path) => `http://opencode.test${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      readSessionMetadata: async () => ({}),
    });
    return { runtime, sendPushToAllUiSessions, sendApnsToAllUiSessions, clearApnsNotifications };
  };

  const entryOf = (tag) => expect.stringMatching(new RegExp(`^${tag}@\\d+$`));
  const translated = (type, data) => translateWireEvent({ type, id: `evt_${type}`, created: 10, data });
  const formCreated = (id) => ({ type: 'form.created', properties: { sessionID: 'ses_1', form: { id, sessionID: 'ses_1', title: 'Pick', fields: [] } } });
  const permissionAsked = (id) => ({ type: 'permission.asked', properties: { sessionID: 'ses_1', id, action: 'bash', resources: ['ls'] } });

  const readyFor = async (runtime, sessionID) => {
    // No running subagents or jobs, so the idle announces.
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: [] })));
    await runtime.maybeSendPushForTrigger(stepStarted(sessionID, `msg_${sessionID}`));
    await runtime.maybeSendPushForTrigger(turnEnded(sessionID));
  };

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: [] })));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('tags each phone push so a clearing push can find it', async () => {
    const { runtime, sendApnsToAllUiSessions } = makeClearRuntime();
    await readyFor(runtime, 'ses_1');
    expect(sendApnsToAllUiSessions.mock.calls[0][0]).toMatchObject({ tag: 'ready-ses_1', data: { sessionId: 'ses_1', tag: 'ready-ses_1', nid: expect.stringMatching(/^\d+$/) } });
  });

  it('clears the session notifications on the phones when its next turn starts', async () => {
    const { runtime, clearApnsNotifications } = makeClearRuntime();
    await readyFor(runtime, 'ses_1');
    await readyFor(runtime, 'ses_2');

    // A later busy status of a running turn is no new turn.
    await runtime.maybeSendPushForTrigger({ type: 'session.status', properties: { sessionID: 'ses_1', status: { type: 'busy' } } });
    expect(clearApnsNotifications).not.toHaveBeenCalled();

    for (const event of translated('session.execution.started', { sessionID: 'ses_1' })) {
      await runtime.maybeSendPushForTrigger(event);
    }
    expect(clearApnsNotifications).toHaveBeenCalledTimes(1);
    expect(clearApnsNotifications.mock.calls[0][0]).toEqual({ tags: [entryOf('ready-ses_1')], badge: 1 });
  });

  it('clears a question when its form is answered, and never notifies one answered within the debounce', async () => {
    vi.useFakeTimers();
    const { runtime, sendApnsToAllUiSessions, clearApnsNotifications } = makeClearRuntime();

    await runtime.maybeSendPushForTrigger(formCreated('frm_1'));
    await vi.advanceTimersByTimeAsync(600);
    expect(sendApnsToAllUiSessions).toHaveBeenCalledTimes(1);

    for (const event of translated('form.replied', { sessionID: 'ses_1', id: 'frm_1' })) {
      await runtime.maybeSendPushForTrigger(event);
    }
    expect(clearApnsNotifications.mock.calls[0][0].tags).toEqual([entryOf('question-ses_1')]);

    await runtime.maybeSendPushForTrigger(formCreated('frm_2'));
    await runtime.maybeSendPushForTrigger({ type: 'form.settled', properties: { sessionID: 'ses_1', formID: 'frm_2' } });
    await vi.advanceTimersByTimeAsync(600);
    expect(sendApnsToAllUiSessions).toHaveBeenCalledTimes(1);
  });

  it('keeps a permission notification while it shows a request still waiting', async () => {
    vi.useFakeTimers();
    const { runtime, clearApnsNotifications } = makeClearRuntime();

    await runtime.maybeSendPushForTrigger(permissionAsked('per_1'));
    await vi.advanceTimersByTimeAsync(600);
    await runtime.maybeSendPushForTrigger(permissionAsked('per_2'));
    await vi.advanceTimersByTimeAsync(600);

    // The phone shows per_2 under the session's permission tag; per_1's reply leaves it.
    await runtime.maybeSendPushForTrigger({ type: 'permission.replied', properties: { sessionID: 'ses_1', requestID: 'per_1' } });
    expect(clearApnsNotifications).not.toHaveBeenCalled();
    await runtime.maybeSendPushForTrigger({ type: 'permission.replied', properties: { sessionID: 'ses_1', requestID: 'per_2' } });
    expect(clearApnsNotifications.mock.calls[0][0].tags).toEqual([entryOf('permission-ses_1')]);
  });

  it('clears every notification of a session the user viewed, and only once', async () => {
    vi.useFakeTimers();
    const { runtime, clearApnsNotifications } = makeClearRuntime();
    await runtime.maybeSendPushForTrigger(formCreated('frm_1'));
    await runtime.maybeSendPushForTrigger(permissionAsked('per_1'));
    await vi.advanceTimersByTimeAsync(600);

    await runtime.clearSessionPushNotifications('ses_1');
    await runtime.clearSessionPushNotifications('ses_1');
    expect(clearApnsNotifications).toHaveBeenCalledTimes(1);
    expect(clearApnsNotifications.mock.calls[0][0].tags.sort()).toEqual([entryOf('permission-ses_1'), entryOf('question-ses_1')]);
  });

  it('clears nested native and metadata-linked child notifications after restart without touching unrelated sessions', async () => {
    const entry = (id, nid) => [`question-${id}`, { sessionId: id, cause: id, native: true, nid }];
    const write = vi.fn(async () => {});
    const openPushTagsStore = {
      read: async () => ({
        open: [entry('ses_1', '11'), entry('ses_nested', '12'), entry('ses_operator', '15'), entry('ses_other', '13'), entry('ses_missing', '14')],
      }),
      write,
    };
    const { runtime, clearApnsNotifications } = makeClearRuntime({ openPushTagsStore });
    const records = {
      ses_1: { id: 'ses_1', metadata: { openchamber: { kind: 'workflow-agent', parentID: 'ses_parent' } } },
      ses_nested: { id: 'ses_nested', parentID: 'ses_1' },
      ses_operator: { id: 'ses_operator', metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_nested' } } },
      ses_other: { id: 'ses_other' },
    };
    const fetchRecord = vi.fn(async (url) => {
      const id = new URL(url).pathname.split('/').at(-1);
      return records[id] ? Response.json({ data: records[id] }) : new Response(null, { status: 503 });
    });
    vi.stubGlobal('fetch', fetchRecord);
    await runtime.clearSessionPushNotifications('ses_parent', { turnStart: true });
    expect(fetchRecord).not.toHaveBeenCalled();
    await runtime.clearSessionPushNotifications('ses_parent', { viewed: true });
    expect(clearApnsNotifications.mock.calls[0][0].tags).toEqual(['question-ses_1@11', 'question-ses_nested@12', 'question-ses_operator@15']);
    expect(write).toHaveBeenLastCalledWith(expect.objectContaining({
      open: [entry('ses_other', '13'), entry('ses_missing', '14')].map(([tag, claim]) => [tag, { ...claim, skipTurnStart: false }]),
    }));
    expect(fetchRecord).toHaveBeenCalledTimes(5);
  });

  it('drops the tag of a session OpenCode says is gone, and keeps one whose lookup failed', async () => {
    const entry = (id, nid) => [`ready-${id}`, { sessionId: id, cause: null, native: true, nid }];
    const write = vi.fn(async () => {});
    const openPushTagsStore = {
      read: async () => ({ open: [entry('ses_gone', '11'), entry('ses_unavailable', '12'), entry('ses_other', '13')] }),
      write,
    };
    const { runtime, clearApnsNotifications } = makeClearRuntime({ openPushTagsStore });
    const records = { ses_other: { id: 'ses_other' } };
    const fetchRecord = vi.fn(async (url) => {
      const id = new URL(url).pathname.split('/').at(-1);
      if (id === 'ses_gone') return new Response(null, { status: 404 });
      if (id === 'ses_unavailable') return new Response(null, { status: 503 });
      return records[id] ? Response.json({ data: records[id] }) : new Response(null, { status: 404 });
    });
    vi.stubGlobal('fetch', fetchRecord);
    await runtime.clearSessionPushNotifications('ses_parent', { viewed: true });
    expect(clearApnsNotifications.mock.calls[0][0].tags).toEqual([entryOf('ready-ses_gone')]);
    const remaining = () => write.mock.lastCall[0].open.map(([tag]) => tag).sort();
    expect(remaining()).toEqual(['ready-ses_other', 'ready-ses_unavailable']);

    // The gone tag is out of the store, so the next view does not ask for it again.
    fetchRecord.mockClear();
    await runtime.clearSessionPushNotifications('ses_parent', { viewed: true });
    expect(fetchRecord.mock.calls.map(([url]) => new URL(url).pathname.split('/').at(-1))).not.toContain('ses_gone');
  });

  it('clears only a deleted session\'s own notifications, and a subagent\'s on its own deletion', async () => {
    const entry = (id, nid) => [`question-${id}`, { sessionId: id, cause: id, native: true, nid }];
    const write = vi.fn(async () => {});
    const openPushTagsStore = {
      read: async () => ({ open: [entry('ses_1', '11'), entry('ses_subagent', '12'), entry('ses_operator', '13')] }),
      write,
    };
    const { runtime, clearApnsNotifications } = makeClearRuntime({ openPushTagsStore });
    const records = {
      ses_subagent: { id: 'ses_subagent', parentID: 'ses_1' },
      ses_operator: { id: 'ses_operator', metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_1' } } },
    };
    const fetchRecord = vi.fn(async (url) => {
      const id = new URL(url).pathname.split('/').at(-1);
      return records[id] ? Response.json({ data: records[id] }) : new Response(null, { status: 404 });
    });
    vi.stubGlobal('fetch', fetchRecord);
    const deleteSession = async (sessionID) => {
      for (const event of translated('session.deleted', { sessionID })) await runtime.maybeSendPushForTrigger(event);
    };
    const openTags = () => write.mock.lastCall[0].open.map(([tag]) => tag);

    await deleteSession('ses_1');
    expect(clearApnsNotifications.mock.lastCall[0].tags).toEqual(['question-ses_1@11']);
    expect(openTags()).toEqual(['question-ses_subagent', 'question-ses_operator']);

    await deleteSession('ses_subagent');
    expect(clearApnsNotifications.mock.lastCall[0].tags).toEqual(['question-ses_subagent@12']);
    expect(openTags()).toEqual(['question-ses_operator']);
    expect(fetchRecord).not.toHaveBeenCalled();
  });

  it('uses the space session records to clear a subagent push', async () => {
    vi.useFakeTimers();
    const host = vi.fn();
    vi.stubGlobal('fetch', host);
    const inside = vi.fn(async () => Response.json({ data: { id: 'ses_1', parentID: 'ses_parent' } }));
    const { runtime, clearApnsNotifications } = makeClearRuntime({
      spaceFetchFor: (spaceId) => spaceId === 'space-a' ? inside : null,
      spaceIdForSession: (id) => id === 'ses_parent' ? 'space-a' : null,
    });
    await runtime.maybeSendPushForTrigger(formCreated('frm_1'), { spaceId: 'space-a' });
    await vi.advanceTimersByTimeAsync(600);
    await runtime.clearSessionPushNotifications('ses_parent', { viewed: true });
    expect(clearApnsNotifications.mock.calls[0][0].tags).toEqual([entryOf('question-ses_1')]);
    expect(host).not.toHaveBeenCalled();
  });

  it('leaves a saved space child until the viewed session has a known source', async () => {
    const host = vi.fn();
    vi.stubGlobal('fetch', host);
    let parentSpace = null;
    const inside = vi.fn(async (url) => {
      const id = new URL(url).pathname.split('/').at(-1);
      return Response.json({ id, parentID: id === 'ses_child' ? 'ses_parent' : null });
    });
    const { runtime, clearApnsNotifications } = makeClearRuntime({
      openPushTagsStore: {
        read: async () => ({
          open: [['question-ses_child', { sessionId: 'ses_child', spaceId: 'space-a', native: true, nid: '11' }]],
        }),
        write: vi.fn(async () => {}),
      },
      spaceFetchFor: (spaceId) => spaceId === 'space-a' ? inside : null,
      spaceIdForSession: (id) => id === 'ses_parent' ? parentSpace : null,
    });
    await runtime.clearSessionPushNotifications('ses_parent', { viewed: true });
    expect(inside).not.toHaveBeenCalled();
    expect(host).not.toHaveBeenCalled();
    expect(clearApnsNotifications).not.toHaveBeenCalled();
    parentSpace = 'space-a';
    await runtime.clearSessionPushNotifications('ses_parent', { viewed: true });
    expect(clearApnsNotifications.mock.calls[0][0].tags).toEqual(['question-ses_child@11']);
  });

  it('clears the old banner while a newer question is being prepared during the view', async () => {
    vi.useFakeTimers();
    const record = Promise.withResolvers();
    const nextQuestion = Promise.withResolvers();
    const buildTemplateVariables = vi.fn().mockResolvedValueOnce({}).mockReturnValueOnce(nextQuestion.promise);
    const { runtime, sendApnsToAllUiSessions, clearApnsNotifications } = makeClearRuntime({ buildTemplateVariables });
    vi.stubGlobal('fetch', vi.fn(() => record.promise).mockResolvedValueOnce(Response.json({ data: { id: 'ses_1', parentID: 'ses_parent' } })));
    await runtime.maybeSendPushForTrigger(formCreated('frm_1'));
    await vi.advanceTimersByTimeAsync(600);
    const oldId = sendApnsToAllUiSessions.mock.calls[0][0].data.nid;
    const viewing = runtime.clearSessionPushNotifications('ses_parent', { viewed: true });
    await runtime.maybeSendPushForTrigger(formCreated('frm_2'));
    await vi.advanceTimersByTimeAsync(600);
    record.resolve(Response.json({ id: 'ses_1', parentID: 'ses_parent' }));
    await viewing;
    expect(clearApnsNotifications.mock.calls[0][0].tags).toEqual([`question-ses_1@${oldId}`]);
    nextQuestion.resolve({});
    await vi.advanceTimersByTimeAsync(1);
    expect(sendApnsToAllUiSessions).toHaveBeenCalledTimes(2);
    expect(Number(sendApnsToAllUiSessions.mock.calls[1][0].data.nid)).toBeGreaterThan(Number(oldId));
  });

  it.each([false, true])('clears only the banner open at view time when a replacement is sent (web only: %s)', async (webOnly) => {
    vi.useFakeTimers();
    const record = Promise.withResolvers();
    const nextQuestion = Promise.withResolvers();
    const buildTemplateVariables = vi.fn().mockResolvedValueOnce({}).mockReturnValueOnce(nextQuestion.promise);
    let desktopVisible = false;
    const { runtime, sendApnsToAllUiSessions, sendPushToAllUiSessions, clearApnsNotifications } = makeClearRuntime({
      buildTemplateVariables, desktopVisible: () => desktopVisible,
    });
    vi.stubGlobal('fetch', vi.fn(() => record.promise).mockResolvedValueOnce(Response.json({ data: { id: 'ses_1', parentID: 'ses_parent' } })));
    await runtime.maybeSendPushForTrigger(formCreated('frm_1'));
    await vi.advanceTimersByTimeAsync(600);
    const oldId = sendApnsToAllUiSessions.mock.calls[0][0].data.nid;
    await runtime.maybeSendPushForTrigger(formCreated('frm_2'));
    await vi.advanceTimersByTimeAsync(600);
    const viewing = runtime.clearSessionPushNotifications('ses_parent', { viewed: true });
    desktopVisible = webOnly;
    nextQuestion.resolve({});
    await vi.advanceTimersByTimeAsync(1);
    expect(sendPushToAllUiSessions).toHaveBeenCalledTimes(2);
    const newId = sendPushToAllUiSessions.mock.calls[1][0].data.nid;
    record.resolve(Response.json({ id: 'ses_1', parentID: 'ses_parent' }));
    await viewing;
    expect(clearApnsNotifications.mock.calls[0][0].tags).toEqual([`question-ses_1@${oldId}`]);

    await runtime.clearSessionPushNotifications('ses_1');
    expect(clearApnsNotifications.mock.calls.flatMap(([request]) => request.tags))
      .toEqual(webOnly ? [`question-ses_1@${oldId}`] : [`question-ses_1@${oldId}`, `question-ses_1@${newId}`]);
  });

  it('repeats the phone clear after restart while a newer web-only banner remains open', async () => {
    vi.useFakeTimers();
    const record = Promise.withResolvers();
    let saved = { open: [['question-ses_1', { sessionId: 'ses_1', native: true, nid: '11' }]] };
    const openPushTagsStore = {
      read: async () => saved,
      write: async (state) => { saved = state; },
    };
    const { runtime, clearApnsNotifications } = makeClearRuntime({ openPushTagsStore, desktopVisible: () => true });
    vi.stubGlobal('fetch', vi.fn(() => record.promise));
    const viewing = runtime.clearSessionPushNotifications('ses_parent', { viewed: true });
    await vi.advanceTimersByTimeAsync(0);
    await runtime.maybeSendPushForTrigger(formCreated('frm_2'));
    await vi.advanceTimersByTimeAsync(600);
    record.resolve(Response.json({ id: 'ses_1', parentID: 'ses_parent' }));
    await viewing;
    await vi.advanceTimersByTimeAsync(0);
    expect(clearApnsNotifications.mock.calls[0][0].tags).toEqual(['question-ses_1@11']);

    const restarted = makeClearRuntime({ openPushTagsStore });
    await readyFor(restarted.runtime, 'ses_other');
    expect(restarted.sendApnsToAllUiSessions.mock.calls[0][0].data.clear).toBe('question-ses_1@11');
  });

  it('clears a snapshotted child banner even if other notifications evict its tag', async () => {
    vi.useFakeTimers();
    const record = Promise.withResolvers();
    const open = [['question-ses_1', { sessionId: 'ses_1', native: true, nid: '11' }]];
    for (let n = 0; n < 499; n++) {
      open.push([`question-ses_filler_${n}`, { sessionId: `ses_filler_${n}`, spaceId: 'space-other', native: true, nid: '12' }]);
    }
    const { runtime, clearApnsNotifications } = makeClearRuntime({
      openPushTagsStore: { read: async () => ({ open }), write: async () => {} },
    });
    vi.stubGlobal('fetch', vi.fn(() => record.promise));
    const viewing = runtime.clearSessionPushNotifications('ses_parent', { viewed: true });
    await vi.advanceTimersByTimeAsync(0);
    await runtime.maybeSendPushForTrigger({ ...formCreated('frm_other'), properties: { sessionID: 'ses_other', form: { id: 'frm_other' } } });
    await vi.advanceTimersByTimeAsync(600);
    record.resolve(Response.json({ id: 'ses_1', parentID: 'ses_parent' }));
    await viewing;
    expect(clearApnsNotifications.mock.calls[0]?.[0].tags).toEqual(['question-ses_1@11']);
  });

  it('sends no clearing push for a notification the phones never got, but still drops it in browsers', async () => {
    const { runtime, sendPushToAllUiSessions, clearApnsNotifications } = makeClearRuntime({ desktopVisible: () => true });
    await readyFor(runtime, 'ses_1');
    await runtime.clearSessionPushNotifications('ses_1');
    expect(clearApnsNotifications).not.toHaveBeenCalled();

    // The next push carries the handled tag for devices that missed the clearing.
    await readyFor(runtime, 'ses_2');
    expect(sendPushToAllUiSessions.mock.calls[1][0].clear).toEqual([entryOf('ready-ses_1')]);
  });

  it('lists recently cleared tags on later pushes, but never the push own tag', async () => {
    const { runtime, sendApnsToAllUiSessions } = makeClearRuntime();
    await readyFor(runtime, 'ses_1');
    await runtime.clearSessionPushNotifications('ses_1');
    await readyFor(runtime, 'ses_2');
    expect(sendApnsToAllUiSessions.mock.calls[1][0].data.clear).toEqual(entryOf('ready-ses_1'));

    // ses_1 notifies again, past the ready cooldown: its new notification must
    // not be dropped by its own push.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 10_000);
    await readyFor(runtime, 'ses_1');
    expect(sendApnsToAllUiSessions.mock.calls[2][0].data.clear).toBeUndefined();
  });

  it('names the push a clearing covers, so a newer one under the tag stays on the phone', async () => {
    vi.useFakeTimers();
    const { runtime, sendApnsToAllUiSessions, clearApnsNotifications } = makeClearRuntime();
    await runtime.maybeSendPushForTrigger(permissionAsked('per_1'));
    await vi.advanceTimersByTimeAsync(600);
    const firstId = sendApnsToAllUiSessions.mock.calls[0][0].data.nid;
    await runtime.maybeSendPushForTrigger({ type: 'permission.replied', properties: { sessionID: 'ses_1', requestID: 'per_1' } });
    expect(clearApnsNotifications.mock.calls[0][0].tags).toEqual([`permission-ses_1@${firstId}`]);

    await vi.advanceTimersByTimeAsync(5);
    await runtime.maybeSendPushForTrigger(permissionAsked('per_2'));
    await vi.advanceTimersByTimeAsync(600);
    expect(Number(sendApnsToAllUiSessions.mock.calls[1][0].data.nid)).toBeGreaterThan(Number(firstId));
  });

  it('sends nothing for a question answered while its text was prepared', async () => {
    vi.useFakeTimers();
    let release;
    const prepared = new Promise((resolve) => { release = resolve; });
    const buildTemplateVariables = async () => { await prepared; return { session_name: 'Login fix' }; };
    const { runtime, sendApnsToAllUiSessions, sendPushToAllUiSessions } = makeClearRuntime({ buildTemplateVariables });

    await runtime.maybeSendPushForTrigger(formCreated('frm_1'));
    await vi.advanceTimersByTimeAsync(600);
    await runtime.maybeSendPushForTrigger({ type: 'form.settled', properties: { sessionID: 'ses_1', formID: 'frm_1' } });
    release();
    await vi.advanceTimersByTimeAsync(10);

    expect(sendApnsToAllUiSessions).not.toHaveBeenCalled();
    expect(sendPushToAllUiSessions).not.toHaveBeenCalled();
  });

  it('sends no ready for a turn the session moved on from while it was prepared', async () => {
    vi.useFakeTimers();
    let release;
    const prepared = new Promise((resolve) => { release = resolve; });
    const buildTemplateVariables = async () => { await prepared; return {}; };
    const { runtime, sendApnsToAllUiSessions } = makeClearRuntime({ buildTemplateVariables });
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: [] })));
    await runtime.maybeSendPushForTrigger(stepStarted('ses_1', 'msg_1'));
    const ready = runtime.maybeSendPushForTrigger(turnEnded('ses_1'));
    await vi.advanceTimersByTimeAsync(20);
    for (const event of translated('session.execution.started', { sessionID: 'ses_1' })) {
      await runtime.maybeSendPushForTrigger(event);
    }
    release();
    await ready;
    expect(sendApnsToAllUiSessions).not.toHaveBeenCalled();
  });

  it('clears after a restart what the earlier run pushed, saved before the push left', async () => {
    let saved = null;
    const store = { read: async () => saved, write: async (state) => { saved = JSON.parse(JSON.stringify(state)); } };
    const first = makeClearRuntime({ openPushTagsStore: store });
    await pushReadyFor(first.runtime);
    expect(saved.open.map(([tag]) => tag)).toEqual(['ready-ses_1']);

    const second = makeClearRuntime({ openPushTagsStore: store });
    await second.runtime.clearSessionPushNotifications('ses_1');
    expect(second.clearApnsNotifications.mock.calls[0][0].tags).toEqual([entryOf('ready-ses_1')]);
  });

  it('sends no question or permission for a session viewed during the debounce', async () => {
    vi.useFakeTimers();
    const { runtime, sendApnsToAllUiSessions } = makeClearRuntime();
    await runtime.maybeSendPushForTrigger(formCreated('frm_1'));
    await runtime.maybeSendPushForTrigger(permissionAsked('per_1'));
    await vi.advanceTimersByTimeAsync(100);
    await runtime.clearSessionPushNotifications('ses_1');
    await vi.advanceTimersByTimeAsync(600);
    expect(sendApnsToAllUiSessions).not.toHaveBeenCalled();
  });

  // A ready push with fake timers: the subagent check reads no running work.
  const pushReadyFor = async (runtime) => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: [] })));
    await runtime.maybeSendPushForTrigger(stepStarted('ses_1', 'msg_1'));
    await runtime.maybeSendPushForTrigger(turnEnded('ses_1'));
    vi.unstubAllGlobals();
  };
});
