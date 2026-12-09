import { afterEach, describe, expect, it, mock } from 'bun:test';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { parseCommand } from './router.js';
import { createDdStore } from './store.js';
import { createDdRuntime } from './runtime.js';
import type { OpenCodeClient } from '@opencode/client';
import { createOpencodeHttpClient, normalizePromptModel } from './opencode.js';

const isRecord = (value: unknown): value is Record<string, unknown> => (
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)
);

// Test-local stand-in for the notifications runtime's mirrored auto-accept
// state. The notifications module is not part of this dd port; this shim
// reproduces the pieces this test exercises: per-session auto-accept,
// ancestry inheritance learned from session.created, and permission.asked
// dispatch into the injected handler.
const createNotificationTriggerRuntime = ({
  handlePermissionAsked,
}: {
  handlePermissionAsked: (request: unknown, directory?: string) => Promise<boolean>;
}) => {
  const autoAccepting = new Map<string, boolean>();
  const parents = new Map<string, string>();

  const setAutoAcceptSession = (sessionId: string, enabled: boolean): void => {
    if (typeof sessionId !== 'string' || sessionId.length === 0) return;
    autoAccepting.set(sessionId, enabled === true);
  };

  const maybeSendPushForTrigger = async (payload: unknown): Promise<void> => {
    if (!isRecord(payload)) return;
    const type = typeof payload.type === 'string' ? payload.type : '';
    const properties = isRecord(payload.properties) ? payload.properties : {};
    if (type === 'session.created' || type === 'session.updated') {
      const sessionId = typeof properties.sessionID === 'string' ? properties.sessionID : '';
      const info = isRecord(properties.info) ? properties.info : {};
      const parentID = typeof info.parentID === 'string' ? info.parentID : '';
      if (sessionId && parentID) parents.set(sessionId, parentID);
      return;
    }
    if (type === 'permission.asked') {
      await handlePermissionAsked(properties, typeof properties.directory === 'string' ? properties.directory : undefined);
    }
  };

  const isSessionAutoAccepting = async (sessionId: string): Promise<boolean> => {
    let current: string = sessionId;
    const seen = new Set<string>();
    while (current && !seen.has(current)) {
      if (autoAccepting.has(current)) return autoAccepting.get(current) === true;
      seen.add(current);
      const parent = parents.get(current);
      if (!parent) return false;
      current = parent;
    }
    return false;
  };

  return { setAutoAcceptSession, maybeSendPushForTrigger, isSessionAutoAccepting };
};

const tempDirs: string[] = [];
const makeStore = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-dd-test-'));
  tempDirs.push(dir);
  return createDdStore({ filePath: path.join(dir, 'dd-bridge.json') });
};
afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop() as string, { recursive: true, force: true });
  }
});

describe('dd router', () => {
  it('parses core commands', () => {
    expect(parseCommand('/dd help').action).toBe('help');
    expect(parseCommand('/dd status').action).toBe('status');
    expect(parseCommand('/dd ls').action).toBe('list');
    expect(parseCommand('/dd ls full')).toMatchObject({ action: 'list', full: true });
    expect(parseCommand('/dd 1')).toMatchObject({ action: 'select', index: 1 });
    expect(parseCommand('/dd 2 修复构建')).toMatchObject({ action: 'send', index: 2, task: '修复构建' });
    expect(parseCommand('/dd 2 compact')).toMatchObject({ action: 'compact', index: 2 });
    expect(parseCommand('/dd 2 tail 3')).toMatchObject({ action: 'tail', mode: 'count', count: 3 });
    expect(parseCommand('/dd 2 models gpt-5.5')).toMatchObject({ action: 'models', query: 'gpt-5.5' });
    expect(parseCommand('/dd 2 models default')).toMatchObject({ action: 'models', clear: true });
    expect(parseCommand('/dd file ~/a.png')).toMatchObject({ action: 'file' });
    expect(parseCommand('/dd 2 build')).toMatchObject({ action: 'mode', index: 2, mode: 'build' });
    expect(parseCommand('/dd build')).toMatchObject({ action: 'mode', index: null, mode: 'build' });
    expect(parseCommand('/dd plan')).toMatchObject({ action: 'mode', index: null, mode: 'plan' });
  });

  it('parses natural language and rejects other slash commands', () => {
    expect(parseCommand('码多多1，切到 build')).toMatchObject({ action: 'mode', index: 1, mode: 'build' });
    expect(parseCommand('切到 plan')).toMatchObject({ action: 'mode', index: null, mode: 'plan' });
    expect(parseCommand('切换模型为 gpt-5.5')).toMatchObject({ action: 'models', query: 'gpt-5.5' });
    expect(parseCommand('压缩上下文')).toMatchObject({ action: 'compact' });
    expect(parseCommand('汇报进展')).toMatchObject({ action: 'report_progress' });
    expect(parseCommand('/run whoami')).toMatchObject({ action: 'reject_slash' });
    expect(parseCommand('随便一句话')).toMatchObject({ action: 'send', index: null, task: '随便一句话' });
  });
});

describe('dd store', () => {
  it('persists defaults, snapshots and seen events without any model config', () => {
    const store = makeStore();
    store.setDefault('ou_1', 'oc_1', 'ses_1');
    expect(store.getDefault('ou_1', 'oc_1')).toBe('ses_1');

    store.snapshots.set('ou_1', 'oc_1', { sessions: [{ index: 1, sessionId: 'ses_1', name: 'A' }] });
    expect(store.snapshots.resolveIndex('ou_1', 'oc_1', 1)?.sessionId).toBe('ses_1');

    expect((store as unknown as Record<string, unknown>).models).toBeUndefined();
    const raw = JSON.parse(fs.readFileSync(store.getPath(), 'utf8'));
    expect(raw).not.toHaveProperty('modelOverrides');
    expect(raw).not.toHaveProperty('modelDefaults');

    expect(store.markSeen('m1')).toBe(true);
    expect(store.markSeen('m1')).toBe(false);
  });
});

describe('dd model normalization', () => {
  it('normalizes provider/model strings and objects for prompt_async', () => {
    expect(normalizePromptModel('p/m')).toEqual({ providerID: 'p', modelID: 'm' });
    expect(normalizePromptModel('p/nested/model')).toEqual({ providerID: 'p', modelID: 'nested/model' });
    expect(normalizePromptModel({ providerID: 'p', modelID: 'm' })).toEqual({ providerID: 'p', modelID: 'm' });
    expect(normalizePromptModel('')).toBeNull();
    expect(normalizePromptModel('no-slash')).toBeNull();
    expect(normalizePromptModel(null)).toBeNull();
  });
});

describe('dd opencode client prompt serialization', () => {
  const makeClient = (client: Record<string, unknown>) => createOpencodeHttpClient({
    buildOpenCodeUrl: () => 'http://127.0.0.1:9',
    getOpenCodeAuthHeaders: () => ({ Authorization: 'Basic test' }),
    createClient: () => client as unknown as OpenCodeClient,
  });

  const makeFake = () => {
    const calls = {
      get: [] as unknown[],
      switchModel: [] as unknown[],
      switchAgent: [] as unknown[],
      prompt: [] as unknown[],
    };
    const client = {
      session: {
        get: mock(async (input: unknown) => {
          calls.get.push(input);
          return { id: 'ses_1', model: { providerID: 'prev', id: 'model' } };
        }),
        switchModel: mock(async (input: unknown) => { calls.switchModel.push(input); }),
        switchAgent: mock(async (input: unknown) => { calls.switchAgent.push(input); }),
        prompt: mock(async (input: unknown) => { calls.prompt.push(input); return { ok: true }; }),
      },
    };
    return { client, calls };
  };

  it('switches the session model then prompts with text only', async () => {
    const { client, calls } = makeFake();
    const result = await makeClient(client).promptAsync('ses_1', {
      model: 'p/m',
      parts: [{ type: 'text', text: 'hi' }],
      messageID: 'msg_1',
    });
    expect(result.ok).toBe(true);
    expect(calls.switchModel).toEqual([{ sessionID: 'ses_1', model: { providerID: 'p', id: 'm' } }]);
    expect(calls.prompt).toHaveLength(1);
    expect(calls.prompt[0]).toMatchObject({ sessionID: 'ses_1', id: 'msg_1', text: 'hi' });
  });

  it('rejects a non-empty invalid model instead of silently omitting it', async () => {
    const { client, calls } = makeFake();
    const result = await makeClient(client).promptAsync('ses_1', { model: 'no-slash', parts: [] });
    expect(result.ok).toBe(false);
    expect(result.error).toBe('invalid_model');
    expect(calls.switchModel).toHaveLength(0);
    expect(calls.prompt).toHaveLength(0);
  });

  it('does not switch the model when none is provided', async () => {
    const { client, calls } = makeFake();
    await makeClient(client).promptAsync('ses_1', { parts: [{ type: 'text', text: 'hi' }] });
    expect(calls.switchModel).toHaveLength(0);
    expect(calls.prompt[0]).toMatchObject({ text: 'hi' });
  });

  it('restores the captured session model when asked', async () => {
    const { client, calls } = makeFake();
    const api = makeClient(client);
    await api.promptAsync('ses_1', { model: 'p/m', parts: [] });
    await api.restoreSessionModel('ses_1');
    expect(calls.switchModel[1]).toEqual({ sessionID: 'ses_1', model: { providerID: 'prev', id: 'model' } });
    await api.restoreSessionModel('ses_1');
    expect(calls.switchModel).toHaveLength(2);
  });

  it('scopes permission replies to the request session with the decision', async () => {
    const replies: unknown[] = [];
    const client = {
      permission: { reply: mock(async (input: unknown) => { replies.push(input); }) },
    };
    const api = makeClient(client);
    const result = await api.replyPermission('ses_child', 'req_1', 'once', '/tmp/w');
    expect(result.ok).toBe(true);
    expect(replies[0]).toEqual({ sessionID: 'ses_child', requestID: 'req_1', decision: 'once' });
    const invalid = await api.replyPermission('ses_child', 'req_1', 'maybe', '/tmp/w');
    expect(invalid.ok).toBe(false);
    expect(replies).toHaveLength(1);
  });

  const formClient = () => {
    const replies: unknown[] = [];
    const fields = [
      {
        key: 'choice', type: 'string', title: '选择', description: '请选择',
        options: [{ value: 'a', label: '选项A', description: 'A 描述' }],
      },
      { key: 'tags', type: 'multiselect', options: [{ value: 'x', label: 'X' }, { value: 'y', label: 'Y' }] },
      { key: 'ok', type: 'boolean' },
    ];
    const client = {
      form: { list: mock(async () => ({ location: { directory: '/tmp/w' }, data: [{ id: 'f1', sessionID: 'ses_1', title: '表单', fields }] })) },
      session: {
        form: { reply: mock(async (input: unknown) => { replies.push(input); return undefined; }) },
      },
    };
    return { client, replies };
  };

  it('maps form fields to the legacy question shape', async () => {
    const { client } = formClient();
    const list = await makeClient(client).listQuestions('/tmp/w') as Array<{ questions: Array<Record<string, unknown>> }>;
    expect(list[0]).toMatchObject({ id: 'f1', sessionID: 'ses_1' });
    const questions = list[0].questions;
    expect(questions[0]).toMatchObject({ header: '选择', question: '请选择', multiple: false });
    expect(questions[0].options).toEqual([{ label: '选项A', description: 'A 描述' }]);
    expect(questions[1]).toMatchObject({ multiple: true });
    expect(questions[1].options).toEqual([{ label: 'X' }, { label: 'Y' }]);
    expect(questions[2]).toMatchObject({ multiple: false });
    expect(questions[2].options).toEqual([{ label: '是' }, { label: '否' }]);
  });

  it('maps labels, custom text, multiselect and boolean answers into Form.Answer', async () => {
    const { client, replies } = formClient();
    const api = makeClient(client);
    await api.listQuestions('/tmp/w');
    const result = await api.replyQuestion('ses_1', 'f1', [['选项A'], ['X', 'custom'], ['是']], '/tmp/w');
    expect(result.ok).toBe(true);
    expect(replies[0]).toEqual({
      sessionID: 'ses_1',
      formID: 'f1',
      answer: { choice: 'a', tags: ['x', 'custom'], ok: true },
    });
  });
});

describe('dd runtime', () => {
  const buildRuntime = ({ allowed = [], defaultModel = 'oc/default', getSession, isSessionAutoAccepting }: {
    allowed?: string[];
    defaultModel?: string;
    getSession?: (sessionId: string, directory?: string) => Promise<unknown>;
    isSessionAutoAccepting?: (sessionId: string, directory?: string) => Promise<boolean>;
  } = {}) => {
    const ddStore = makeStore();
    const sent: Array<{ card?: { header?: { title?: { content?: string } }; elements?: Array<{ tag?: string }> }; text?: string }> = [];
    const feishuClient = {
      sendCard: mock(async (params: { card: unknown }) => { sent.push({ card: params.card as never }); return { ok: true }; }),
      sendText: mock(async (params: { text: string }) => { sent.push({ text: params.text }); return { ok: true }; }),
      addReaction: mock(async () => ({ ok: true })),
      getTenantAccessToken: mock(async () => ({ ok: true, token: 't' })),
      uploadImage: mock(async () => ({ ok: true, key: 'img' })),
      uploadFile: mock(async () => ({ ok: true, key: 'file' })),
      sendImage: mock(async () => ({ ok: true })),
      sendFile: mock(async () => ({ ok: true })),
    };
    const execution = {
      discoverSessions: mock(async () => ({
        sessions: [{ sessionId: 'ses_1', name: '任务一', workspace: '/tmp/w', updatedAtMs: 1, status: 'recent' }],
        total: 1,
      })),
      sessionContext: mock(async () => ({ contextState: 'available', usedTokens: 10, limitTokens: 100, percent: 10 })),
      sessionModel: mock(async () => ''),
      runTask: mock(async () => ({ ok: true, status: 'ok', finalText: '完成', context: { contextState: 'available', usedTokens: 10, limitTokens: 100, percent: 10 } })),
      createEmptySession: mock(async () => ({ ok: true, sessionId: 'ses_new' })),
      compactSession: mock(async () => ({ ok: true, before: { contextState: 'available', percent: 50 }, after: { contextState: 'available', percent: 10 } })),
      tail: mock(async () => ['输出']),
      listModels: mock(async () => ['p/m']),
      isHealthy: mock(async () => true),
      listPermissions: mock(async () => [] as unknown[]),
      replyPermission: mock(async () => ({ ok: true })),
      listQuestions: mock(async () => [] as unknown[]),
      replyQuestion: mock(async () => ({ ok: true })),
      rejectQuestion: mock(async () => ({ ok: true })),
      abortSession: mock(async () => ({ ok: true })),
      sessionBelongsTo: mock(async (sessionId: string, rootSessionId: string) => (
        sessionId === 'ses_child' && rootSessionId === 'ses_1'
      )),
    };
    const feishuStore = {
      read: () => ({ appId: 'cli_x', appSecret: 's', receive: { receiveId: 'oc_1', receiveIdType: 'chat_id' } }),
    };
    const runtime = createDdRuntime({
      ddStore,
      feishuStore,
      feishuClient,
      execution,
      logger: { warn: () => {}, error: () => {} },
      getDefaultModel: async () => defaultModel,
      getSession,
      isSessionAutoAccepting,
    });
    if (allowed.length > 0) {
      runtime.saveConfig({ allowedOpenIds: allowed });
    }
    return { runtime, ddStore, execution, sent };
  };

  const incoming = (text: string, overrides: Record<string, unknown> = {}) => ({
    openId: 'ou_1', chatId: 'oc_1', chatType: 'group', messageId: 'm1', text, ...overrides,
  });

  const textOf = (entry?: { text?: string; card?: { elements?: Array<{ text?: { content?: string } }> } }): string => (
    entry?.text ?? entry?.card?.elements?.[0]?.text?.content ?? ''
  );

  it.each(['ses_1', 'ses_child'])('routes desktop permission %s through the existing card callback', async (sessionID) => {
    const getSession = mock(async (id: string) => ({ id, parentID: id === 'ses_child' ? 'ses_1' : undefined,
      metadata: { openchamber: { feishuReminder: id === 'ses_1' } } }));
    const { runtime, execution, sent } = buildRuntime({ getSession });
    runtime.saveConfig({ cardActionsEnabled: true });
    const request = { id: 'desktop_req', sessionID, permission: 'bash', patterns: ['pwd'] };
    await Promise.all([runtime.handlePermissionAsked(request, '/tmp/project'), runtime.handlePermissionAsked(request, '/tmp/project')]);
    expect(sent).toHaveLength(1);
    expect(execution.replyPermission).not.toHaveBeenCalled();
    expect(getSession).toHaveBeenCalledWith('ses_1', '/tmp/project');
    const action = { operator: { open_id: 'ou_user' }, context: { open_chat_id: 'oc_1' },
      action: { value: { dd_action: 'permission_once', approvalId: `${sessionID}:desktop_req` } } };
    await runtime.handleCardAction(action);
    await runtime.handleCardAction(action);
    expect(execution.replyPermission).toHaveBeenCalledTimes(1);
    expect(execution.replyPermission).toHaveBeenCalledWith(sessionID, 'desktop_req', 'once', '/tmp/project');
  });

  it('actually replies to auto-accepted desktop permissions without cards or reminder metadata', async () => {
    const isSessionAutoAccepting = mock(async () => true);
    const { runtime, execution, sent } = buildRuntime({ isSessionAutoAccepting });
    for (const sessionID of ['ses_1', 'ses_child']) {
      await runtime.handlePermissionAsked({ id: sessionID, sessionID }, '/tmp/project');
      expect(execution.replyPermission).toHaveBeenCalledWith(sessionID, sessionID, 'once', '/tmp/project');
    }
    expect(isSessionAutoAccepting).toHaveBeenCalledWith('ses_child', '/tmp/project');
    expect(sent).toHaveLength(0);
  });

  it('leaves reminder-off desktop permissions and active /dd descendants alone', async () => {
    const getSession = mock(async (id: string) => ({ id, parentID: id === 'ses_child' ? 'ses_1' : undefined }));
    const { runtime, execution, ddStore, sent } = buildRuntime({ getSession });
    expect(await runtime.handlePermissionAsked({ id: 'off', sessionID: 'ses_1' }, '/tmp/project')).toBe(false);
    ddStore.runs.setActiveRun('ses_1', {});
    expect(await runtime.handlePermissionAsked({ id: 'active', sessionID: 'ses_child' }, '/tmp/project')).toBe(true);
    expect(sent).toHaveLength(0);
    expect(execution.replyPermission).not.toHaveBeenCalled();
  });

  it('does not apply the /dd global auto-accept switch to desktop tasks', async () => {
    const { runtime, execution, sent } = buildRuntime({ getSession: async (id: string) => ({ id,
      metadata: { openchamber: { feishuReminder: true } } }) });
    runtime.saveConfig({ autoAcceptPermissions: true, cardActionsEnabled: true });
    await runtime.handlePermissionAsked({ id: 'desktop', sessionID: 'ses_1' }, '/tmp/project');
    expect(sent).toHaveLength(1);
    expect(execution.replyPermission).not.toHaveBeenCalled();
  });

  it('uses the mirrored authoritative ancestry state to reply from the notification event chain', async () => {
    const notifications = createNotificationTriggerRuntime({
      handlePermissionAsked: (request, directory) => runtime.handlePermissionAsked(request, directory),
    });
    const { runtime, execution, sent } = buildRuntime({
      isSessionAutoAccepting: (id) => notifications.isSessionAutoAccepting(id),
    });
    notifications.setAutoAcceptSession('ses_1', true);
    await notifications.maybeSendPushForTrigger({ type: 'session.created', properties: {
      sessionID: 'ses_child', info: { parentID: 'ses_1', directory: '/tmp/project' },
    } });
    for (const sessionID of ['ses_1', 'ses_child']) {
      const payload = { type: 'permission.asked', properties: { id: sessionID, sessionID, directory: '/tmp/project' } };
      await Promise.all([notifications.maybeSendPushForTrigger(payload), notifications.maybeSendPushForTrigger(payload)]);
      expect(execution.replyPermission).toHaveBeenCalledWith(sessionID, sessionID, 'once', '/tmp/project');
    }
    expect(execution.replyPermission).toHaveBeenCalledTimes(2);
    expect(sent).toHaveLength(0);
  });

  it('rejects wrong desktop callback scope and permits retry after a failed OpenCode reply', async () => {
    const { runtime, execution, ddStore } = buildRuntime({ getSession: async (id: string) => ({ id,
      metadata: { openchamber: { feishuReminder: true } } }) });
    runtime.saveConfig({ cardActionsEnabled: true });
    await runtime.handlePermissionAsked({ id: 'retry', sessionID: 'ses_1' }, '/tmp/project');
    const action = { operator: { open_id: 'ou_1' }, context: { open_chat_id: 'wrong' },
      action: { value: { dd_action: 'permission_always', approvalId: 'ses_1:retry' } } };
    await runtime.handleCardAction(action);
    expect(execution.replyPermission).not.toHaveBeenCalled();
    action.context.open_chat_id = 'oc_1';
    execution.replyPermission.mockRejectedValueOnce(new Error('transient'));
    await runtime.handleCardAction(action);
    expect(ddStore.read().permissions['ses_1:retry'].status).toBe('waiting');
    await runtime.handleCardAction(action);
    expect(ddStore.read().permissions['ses_1:retry'].status).toBe('approved_always');
    expect(execution.replyPermission).toHaveBeenLastCalledWith('ses_1', 'retry', 'always', '/tmp/project');
  });

  it('does not double-send cards when /dd polling overlaps a child event', async () => {
    const { runtime, execution, sent } = buildRuntime({ getSession: async (id: string) => ({ id,
      parentID: id === 'ses_child' ? 'ses_1' : undefined, metadata: { openchamber: { feishuReminder: true } } }) });
    runtime.saveConfig({ cardActionsEnabled: true });
    const request = { id: 'overlap', sessionID: 'ses_child', permission: 'bash' };
    execution.listPermissions.mockResolvedValue([request]);
    execution.runTask.mockImplementation(async (args: { sessionId: string; directory?: string; permissions: (sid: string, replied: Set<string>) => Promise<boolean> }) => {
      await Promise.all([
        args.permissions(args.sessionId, new Set()),
        runtime.handlePermissionAsked(request, args.directory),
      ]);
      return { ok: true, finalText: 'done' };
    });
    await runtime.handleIncoming(incoming('/dd ls'));
    await runtime.handleIncoming(incoming('/dd 1 test', { messageId: 'overlap' }));
    const cards = sent.filter((entry) => JSON.stringify(entry).includes('码多多权限审批'));
    expect(cards).toHaveLength(1);
  });

  it('does not reply to desktop permissions when card actions are disabled', async () => {
    const { runtime, execution, sent } = buildRuntime({ getSession: async (id: string) => ({ id,
      metadata: { openchamber: { feishuReminder: true } } }) });
    runtime.saveConfig({ cardActionsEnabled: false });
    expect(await runtime.handlePermissionAsked({ id: 'closed', sessionID: 'ses_1' }, '/tmp/project')).toBe(false);
    expect(execution.replyPermission).not.toHaveBeenCalled();
    expect(sent).toHaveLength(0);
  });

  it('leaves sensitive desktop permissions to the local approval UI', async () => {
    const { runtime, execution, sent } = buildRuntime({ getSession: async (id: string) => ({ id,
      metadata: { openchamber: { feishuReminder: true } } }) });
    runtime.saveConfig({ cardActionsEnabled: true });
    expect(await runtime.handlePermissionAsked(
      { id: 'closed', sessionID: 'ses_1', patterns: ['/tmp/.ssh/key'] },
      '/tmp/project',
    )).toBe(false);
    expect(execution.replyPermission).not.toHaveBeenCalled();
    expect(sent).toHaveLength(0);
  });

  it('reports auto-accepted desktop permissions as handled', async () => {
    const { runtime } = buildRuntime({ isSessionAutoAccepting: async () => true });
    expect(await runtime.handlePermissionAsked({ id: 'handled', sessionID: 'ses_child' }, '/tmp/project')).toBe(true);
  });

  it('keeps a card rejection as reject when auto-accept becomes enabled later', async () => {
    let autoAccept = false;
    const { runtime, execution, ddStore } = buildRuntime({
      isSessionAutoAccepting: async () => autoAccept,
      getSession: async (id: string) => ({ id, metadata: { openchamber: { feishuReminder: true } } }),
    });
    runtime.saveConfig({ cardActionsEnabled: true });
    await runtime.handlePermissionAsked({ id: 'late_auto', sessionID: 'ses_1', patterns: ['pwd'] }, '/tmp/project');
    autoAccept = true;
    await runtime.handleCardAction({
      operator: { open_id: 'ou_user' },
      context: { open_chat_id: 'oc_1' },
      action: { value: { dd_action: 'permission_reject', approvalId: 'ses_1:late_auto' } },
    });
    expect(execution.replyPermission).toHaveBeenCalledTimes(1);
    expect(execution.replyPermission).toHaveBeenCalledWith('ses_1', 'late_auto', 'reject', '/tmp/project');
    expect(ddStore.read().permissions['ses_1:late_auto'].status).toBe('rejected');
  });

  it('retries failed auto-accept replies rather than marking the permission handled', async () => {
    const { runtime, execution } = buildRuntime({ isSessionAutoAccepting: async () => true });
    execution.replyPermission.mockRejectedValueOnce(new Error('transient'));
    const request = { id: 'retry_auto', sessionID: 'ses_child' };
    await expect(runtime.handlePermissionAsked(request, '/tmp/project')).rejects.toThrow('transient');
    expect(await runtime.handlePermissionAsked(request, '/tmp/project')).toBe(true);
    expect(execution.replyPermission).toHaveBeenCalledTimes(2);
  });

  it('leaves desktop permissions available when Feishu card actions are disabled', async () => {
    const getSession = mock(async (id: string) => ({
      id,
      metadata: { openchamber: { feishuReminder: true } },
    }));
    const { runtime, execution, sent } = buildRuntime({ getSession });
    runtime.saveConfig({ cardActionsEnabled: false });
    expect(await runtime.handlePermissionAsked({ id: 'desktop_local', sessionID: 'ses_1' }, '/tmp/project')).toBe(false);
    expect(execution.replyPermission).not.toHaveBeenCalled();
    expect(sent).toHaveLength(0);
  });

  it('prunes approval records long past their TTL', async () => {
    const { ddStore } = buildRuntime();
    const now = Date.now();
    ddStore.update((state) => {
      state.permissions = {
        stale: { approvalId: 'stale', status: 'waiting', expiresAt: now - 25 * 60 * 60 * 1000 },
        recent: { approvalId: 'recent', status: 'waiting', expiresAt: now - 60 * 1000 },
        legacy: { approvalId: 'legacy', status: 'approved' },
      };
      return state;
    });
    const permissions = ddStore.read().permissions;
    expect(Object.keys(permissions).sort()).toEqual(['legacy', 'recent']);
  });

  it('lists sessions and stores a snapshot', async () => {
    const { runtime, ddStore, sent } = buildRuntime();
    await runtime.handleIncoming(incoming('/dd ls'));
    expect(sent.length).toBe(1);
    expect(ddStore.snapshots.resolveIndex('ou_1', 'oc_1', 1)?.sessionId).toBe('ses_1');
  });

  it('selects a session then runs a task', async () => {
    const { runtime, execution } = buildRuntime();
    await runtime.handleIncoming(incoming('/dd ls'));
    await runtime.handleIncoming(incoming('/dd 1', { messageId: 'm2' }));
    await runtime.handleIncoming(incoming('/dd 1 做个任务', { messageId: 'm3' }));
    expect(execution.runTask).toHaveBeenCalledTimes(1);
    expect(execution.runTask.mock.calls[0][0]).toMatchObject({ sessionId: 'ses_1', text: '做个任务' });
  });

  it('forwards an agent question to Feishu and routes the answer back', async () => {
    const { runtime, execution, sent } = buildRuntime({ defaultModel: 'oc/default' });
    execution.listQuestions = mock(async () => ([{
      id: 'q1',
      sessionID: 'ses_1',
      questions: [{ header: '选择', question: '选哪个？', options: [{ label: 'A', description: '' }, { label: 'B', description: '' }] }],
    }]));
    execution.replyQuestion = mock(async () => ({ ok: true }));
    execution.runTask = mock(async (args: { sessionId: string; questions: (sid: string, answered: Set<string>) => Promise<void> }) => {
      await args.questions(args.sessionId, new Set());
      return { ok: true, status: 'ok', finalText: '完成', context: { contextState: 'available', usedTokens: 1, limitTokens: 100, percent: 1 } };
    });

    await runtime.handleIncoming(incoming('/dd ls'));
    await runtime.handleIncoming(incoming('/dd 1 做个任务', { messageId: 'm_question' }));

    const questionCard = sent.find((entry) => entry.card?.header?.title?.content === '码多多提问');
    expect(questionCard).toBeTruthy();
    expect(questionCard?.card?.elements?.some((element) => element.tag === 'action')).toBe(true);

    const result = await runtime.handleCardAction({
      action: { value: { dd_action: 'question_answer', questionId: 'q1', questionIndex: 0, answer: 'A' } },
      operator: { open_id: 'ou_1' },
    });
    expect(execution.replyQuestion.mock.calls[0].slice(0, 3)).toEqual(['ses_1', 'q1', [['A']]]);
    expect(result).toMatchObject({ toast: { type: 'success' } });
  });

  it('forwards a question raised by a child session to Feishu', async () => {
    const { runtime, execution, sent } = buildRuntime({ defaultModel: 'oc/default' });
    execution.listQuestions = mock(async () => ([{
      id: 'q_child',
      sessionID: 'ses_child',
      questions: [{ header: '方向', question: '请选择方向', options: [{ label: 'A', description: '' }] }],
    }]));
    execution.runTask = mock(async (args: { sessionId: string; questions: (sid: string, answered: Set<string>) => Promise<void> }) => {
      await args.questions(args.sessionId, new Set());
      return { ok: true, status: 'ok', finalText: '完成' };
    });

    await runtime.handleIncoming(incoming('/dd ls'));
    await runtime.handleIncoming(incoming('/dd 1 做个任务', { messageId: 'm_child_question' }));

    expect(sent.some((entry) => entry.card?.header?.title?.content === '码多多提问')).toBe(true);
    expect(execution.sessionBelongsTo).toHaveBeenCalledWith('ses_child', 'ses_1', '/tmp/w');
  });

  it('forwards child permissions and replies in the task directory without auto-accept', async () => {
    const { runtime, execution, sent } = buildRuntime();
    runtime.saveConfig({ autoAcceptPermissions: false, cardActionsEnabled: true });
    execution.listPermissions.mockResolvedValue([
      { id: 'req_child', sessionID: 'ses_child', permission: 'bash', patterns: ['echo permission-probe-child'] },
      { id: 'req_other', sessionID: 'ses_other', permission: 'bash', patterns: ['echo other'] },
    ]);
    execution.runTask.mockImplementation(async (args: { sessionId: string; permissions: (sid: string, replied: Set<string>) => Promise<boolean> }) => {
      const replied = new Set<string>();
      await args.permissions(args.sessionId, replied);
      expect(execution.replyPermission).not.toHaveBeenCalled();
      await runtime.handleCardAction({
        operator: { open_id: 'ou_1' },
        action: { value: { dd_action: 'permission_once', approvalId: 'ses_1:req_child' } },
      });
      await args.permissions(args.sessionId, replied);
      return { ok: true, status: 'ok', finalText: '完成' };
    });
    await runtime.handleIncoming(incoming('/dd ls'));
    await runtime.handleIncoming(incoming('/dd 1 测试', { messageId: 'm_child_permission' }));
    expect(execution.listPermissions).toHaveBeenCalledWith('/tmp/w');
    expect(execution.replyPermission).toHaveBeenCalledWith('ses_child', 'req_child', 'once', '/tmp/w');
    expect(execution.replyPermission).toHaveBeenCalledTimes(1);
    expect(sent.filter((entry) => entry.card?.header?.title?.content === '码多多权限审批')).toHaveLength(1);
  });

  it('accepts a custom text answer after the 自定义回答 button', async () => {
    const { runtime, execution } = buildRuntime({ defaultModel: 'oc/default' });
    execution.listQuestions = mock(async () => ([{
      id: 'q2',
      sessionID: 'ses_1',
      questions: [{ header: '描述', question: '请描述', options: [], custom: true }],
    }]));
    execution.replyQuestion = mock(async () => ({ ok: true }));
    execution.runTask = mock(async (args: { sessionId: string; questions: (sid: string, answered: Set<string>) => Promise<void> }) => {
      await args.questions(args.sessionId, new Set());
      return { ok: true, status: 'ok', finalText: '完成', context: { contextState: 'available', usedTokens: 1, limitTokens: 100, percent: 1 } };
    });

    await runtime.handleIncoming(incoming('/dd ls'));
    await runtime.handleIncoming(incoming('/dd 1 做个任务', { messageId: 'm_q2' }));

    const tap = await runtime.handleCardAction({
      action: { value: { dd_action: 'question_custom', questionId: 'q2', questionIndex: 0 } },
      operator: { open_id: 'ou_1' },
    });
    expect(tap).toMatchObject({ toast: { type: 'info' } });

    await runtime.handleIncoming(incoming('这是我的描述内容', { messageId: 'm_answer' }));
    expect(execution.replyQuestion.mock.calls[0].slice(0, 3)).toEqual(['ses_1', 'q2', [['这是我的描述内容']]]);
  });

  it('uses the OpenChamber default model when no override is set', async () => {
    const { runtime, execution } = buildRuntime({ defaultModel: 'oc/default' });
    await runtime.handleIncoming(incoming('/dd ls'));
    await runtime.handleIncoming(incoming('/dd 1 做个任务', { messageId: 'm_def' }));
    expect(execution.runTask.mock.calls[0][0].model).toBe('oc/default');
  });

  it('fails visibly when no model is configured anywhere', async () => {
    const { runtime, execution, sent } = buildRuntime({ defaultModel: '' });
    await runtime.handleIncoming(incoming('/dd ls'));
    await runtime.handleIncoming(incoming('/dd 1 任务', { messageId: 'm_nomodel' }));
    expect(execution.runTask).not.toHaveBeenCalled();
    expect(textOf(sent.at(-1))).toContain('未找到可用模型');
  });

  it('bare /dd models sets the current session override without persisting', async () => {
    const { runtime, execution, ddStore } = buildRuntime({ defaultModel: 'oc/default' });
    await runtime.handleIncoming(incoming('/dd ls'));
    await runtime.handleIncoming(incoming('/dd 1', { messageId: 'm_sel_scope' }));
    await runtime.handleIncoming(incoming('/dd models p/m', { messageId: 'm_scope_only' }));
    await runtime.handleIncoming(incoming('/dd 1 做个任务', { messageId: 'm_scope_task' }));
    expect(execution.runTask.mock.calls.at(-1)?.[0].model).toBe('p/m');
    expect((ddStore as unknown as Record<string, unknown>).models).toBeUndefined();
  });

  it('bare /dd models default clears the current session override', async () => {
    const { runtime, execution } = buildRuntime({ defaultModel: 'oc/default' });
    await runtime.handleIncoming(incoming('/dd ls'));
    await runtime.handleIncoming(incoming('/dd 1', { messageId: 'm_sel_keep' }));
    await runtime.handleIncoming(incoming('/dd models p/m', { messageId: 'm_scope_set' }));
    await runtime.handleIncoming(incoming('/dd models default', { messageId: 'm_scope_clear' }));
    await runtime.handleIncoming(incoming('/dd 1 任务', { messageId: 'm_scope_task2' }));
    expect(execution.runTask.mock.calls.at(-1)?.[0].model).toBe('oc/default');
  });

  it('indexed /dd <n> models default clears that session override', async () => {
    const { runtime, execution } = buildRuntime({ defaultModel: 'oc/default' });
    await runtime.handleIncoming(incoming('/dd ls'));
    await runtime.handleIncoming(incoming('/dd 1 models p/m', { messageId: 'm_idx_set' }));
    await runtime.handleIncoming(incoming('/dd 1 任务', { messageId: 'm_idx_task' }));
    expect(execution.runTask.mock.calls.at(-1)?.[0].model).toBe('p/m');
    await runtime.handleIncoming(incoming('/dd 1 models default', { messageId: 'm_idx_clear' }));
    await runtime.handleIncoming(incoming('/dd 1 任务', { messageId: 'm_idx_task2' }));
    expect(execution.runTask.mock.calls.at(-1)?.[0].model).toBe('oc/default');
  });

  it('indexed mode/models select the session as default', async () => {
    const { runtime, ddStore } = buildRuntime({ defaultModel: 'oc/default' });
    await runtime.handleIncoming(incoming('/dd ls'));
    await runtime.handleIncoming(incoming('/dd 1 build', { messageId: 'm_sel_mode' }));
    expect(ddStore.getDefault('ou_1', 'oc_1')).toBe('ses_1');
    ddStore.clearDefault('ou_1', 'oc_1');
    await runtime.handleIncoming(incoming('/dd 1 models p/m', { messageId: 'm_sel_models' }));
    expect(ddStore.getDefault('ou_1', 'oc_1')).toBe('ses_1');
  });

  it('per-session override wins over the default model', async () => {
    const { runtime, execution } = buildRuntime({ defaultModel: 'oc/default' });
    await runtime.handleIncoming(incoming('/dd ls'));
    await runtime.handleIncoming(incoming('/dd 1 models p/m', { messageId: 'm_set' }));
    await runtime.handleIncoming(incoming('/dd 1 做个任务', { messageId: 'm_send' }));
    expect(execution.runTask.mock.calls.at(-1)?.[0].model).toBe('p/m');
  });

  it('continuing a session keeps the session model when not overridden', async () => {
    const { runtime, execution } = buildRuntime({ defaultModel: 'oc/default' });
    execution.sessionModel.mockResolvedValue('p/session');
    await runtime.handleIncoming(incoming('/dd ls'));
    await runtime.handleIncoming(incoming('/dd 1 做个任务', { messageId: 'm_keep' }));
    expect(execution.runTask.mock.calls.at(-1)?.[0].model).toBe('p/session');
  });

  it('new sessions use the OpenChamber default model', async () => {
    const { runtime, execution } = buildRuntime({ defaultModel: 'oc/default' });
    await runtime.handleIncoming(incoming('/dd new 新任务', { messageId: 'm_new' }));
    const call = execution.runTask.mock.calls.at(-1)?.[0];
    expect(call.sessionId).toBe('ses_new');
    expect(call.model).toBe('oc/default');
  });

  it('rejects non-/dd slash commands', async () => {
    const { runtime, sent } = buildRuntime();
    await runtime.handleIncoming(incoming('/run whoami'));
    expect(textOf(sent[0])).toContain('不直接转发');
  });

  it('deduplicates repeated message ids', async () => {
    const { runtime, sent } = buildRuntime();
    await runtime.handleIncoming(incoming('/dd help'));
    await runtime.handleIncoming(incoming('/dd help'));
    expect(sent.length).toBe(1);
  });

  it('enforces the allowlist once configured', async () => {
    const { runtime, sent } = buildRuntime({ allowed: ['ou_other'] });
    await runtime.handleIncoming(incoming('/dd help'));
    expect(textOf(sent[0])).toContain('未授权');
  });

  it('always replies to a Feishu command inline without granting receipt eligibility', async () => {
    const { runtime, sent } = buildRuntime();
    expect(await runtime.shouldNotifyFeishuSession('ses_local')).toBe(false);
    await runtime.handleIncoming(incoming('/dd ls'));
    await runtime.handleIncoming(incoming('/dd 1 做个任务', { messageId: 'm_origin' }));
    // The /dd execution report is delivered inline to the source chat...
    expect(sent.some((entry) => entry?.card?.header?.title?.content === '码多多执行报告')).toBe(true);
    // ...but a Feishu-driven session is not receipt-eligible without metadata.
    expect(await runtime.shouldNotifyFeishuSession('ses_1')).toBe(false);
  });

  it('reads an explicitly enabled reminder from session metadata with directory', async () => {
    const getSession = mock(async (_sessionId: string, directory?: string) => ({
      ok: true,
      data: { metadata: { openchamber: { feishuReminder: true } }, directory },
    }));
    const { runtime } = buildRuntime({ getSession });

    expect(await runtime.shouldNotifyFeishuSession('ses_local', '/tmp/project')).toBe(true);
    expect(getSession).toHaveBeenCalledWith('ses_local', '/tmp/project');
  });

  it('does not send a receipt when the session reminder is off or missing', async () => {
    const getSession = mock(async (sessionId: string) => ({
      ok: true,
      data: sessionId === 'ses_off'
        ? { metadata: { openchamber: { feishuReminder: false } } }
        : { metadata: {} },
    }));
    const { runtime } = buildRuntime({ getSession });

    expect(await runtime.shouldNotifyFeishuSession('ses_off')).toBe(false);
    expect(await runtime.shouldNotifyFeishuSession('ses_missing')).toBe(false);
  });

  it('handles a permission approval card action', async () => {
    const { runtime, ddStore } = buildRuntime();
    const approvalId = 'ses_1:req_1';
    ddStore.update((state) => {
      state.permissions = {
        [approvalId]: {
          approvalId, sessionId: 'ses_1', requestId: 'req_1', permission: 'bash', patterns: [],
          openId: 'ou_1', chatId: 'oc_1', status: 'waiting', createdAt: Date.now(), expiresAt: Date.now() + 60000,
        },
      };
      return state;
    });
    const result = await runtime.handleCardAction({
      operator: { open_id: 'ou_1' },
      action: { value: { dd_action: 'permission_always', approvalId } },
      context: { open_message_id: 'om_1', open_chat_id: 'oc_1' },
    });
    expect(result).toEqual({ toast: { type: 'success', content: '已允许' } });
    expect(ddStore.read().permissions[approvalId].status).toBe('approved_always');
  });

  it('rejects a permission action from a different operator', async () => {
    const { runtime, ddStore } = buildRuntime();
    const approvalId = 'ses_1:req_2';
    ddStore.update((state) => {
      state.permissions = {
        [approvalId]: {
          approvalId, sessionId: 'ses_1', requestId: 'req_2', permission: 'bash', patterns: [],
          openId: 'ou_1', chatId: 'oc_1', status: 'waiting', createdAt: Date.now(), expiresAt: Date.now() + 60000,
        },
      };
      return state;
    });
    const result = await runtime.handleCardAction({
      operator: { open_id: 'ou_other' },
      action: { value: { dd_action: 'permission_once', approvalId } },
      context: { open_message_id: 'om_2', open_chat_id: 'oc_1' },
    });
    expect(result.toast.type).toBe('error');
    expect(ddStore.read().permissions[approvalId].status).toBe('waiting');
  });

  it('auto-accepts permissions when the switch is on', async () => {
    const { runtime, execution, sent } = buildRuntime();
    runtime.saveConfig({ autoAcceptPermissions: true });
    execution.listPermissions.mockResolvedValue([{ id: 'req_a', sessionID: 'ses_1' }]);
    execution.runTask.mockImplementation(async ({ permissions }: { permissions: (sid: string, replied: Set<string>) => Promise<boolean> }) => {
      await permissions('ses_1', new Set());
      return { ok: true, status: 'ok', finalText: 'done' };
    });
    await runtime.handleIncoming(incoming('/dd ls'));
    await runtime.handleIncoming(incoming('/dd 1 任务', { messageId: 'm_autoaccept' }));
    expect(execution.replyPermission).toHaveBeenCalledWith('ses_1', 'req_a', 'always', '/tmp/w');
    // no permission card must be sent when auto-accepting
    expect(sent.some((entry) => entry?.card?.header?.title?.content === '码多多权限审批')).toBe(false);
  });

  it('rejects sensitive /dd permissions before auto-accept can approve them', async () => {
    const { runtime, execution, sent } = buildRuntime();
    runtime.saveConfig({ autoAcceptPermissions: true, cardActionsEnabled: true });
    execution.listPermissions.mockResolvedValue([
      { id: 'req_sensitive_auto', sessionID: 'ses_1', permission: 'external_directory', patterns: ['C:/Users/test/.ssh/id_rsa'] },
    ]);
    execution.runTask.mockImplementation(async ({ permissions }: { permissions: (sid: string, replied: Set<string>) => Promise<boolean> }) => {
      await permissions('ses_1', new Set());
      return { ok: true, status: 'ok', finalText: 'done' };
    });
    await runtime.handleIncoming(incoming('/dd ls'));
    await runtime.handleIncoming(incoming('/dd 1 任务', { messageId: 'm_sensitive_auto' }));
    expect(execution.replyPermission).toHaveBeenCalledTimes(1);
    expect(execution.replyPermission).toHaveBeenCalledWith('ses_1', 'req_sensitive_auto', 'reject', '/tmp/w');
    expect(sent.some((entry) => entry?.card?.header?.title?.content === '码多多权限审批')).toBe(false);
  });

  it('keeps /dd runs fail-closed when card actions are disabled', async () => {
    const { runtime, execution, sent } = buildRuntime();
    runtime.saveConfig({ cardActionsEnabled: false, autoAcceptPermissions: false });
    execution.listPermissions.mockResolvedValue([{ id: 'req_closed', sessionID: 'ses_1', permission: 'bash' }]);
    execution.runTask.mockImplementation(async ({ permissions }: { permissions: (sid: string, replied: Set<string>) => Promise<boolean> }) => {
      await permissions('ses_1', new Set());
      return { ok: true, status: 'ok', finalText: 'done' };
    });
    await runtime.handleIncoming(incoming('/dd ls'));
    await runtime.handleIncoming(incoming('/dd 1 任务', { messageId: 'm_failclosed' }));
    expect(execution.replyPermission).toHaveBeenCalledWith('ses_1', 'req_closed', 'reject', '/tmp/w');
    expect(sent.some((entry) => entry?.card?.header?.title?.content === '码多多权限审批')).toBe(false);
  });

  it('sets the agent override on /dd 1 plan and uses it for the next task', async () => {
    const { runtime, ddStore, execution } = buildRuntime();
    await runtime.handleIncoming(incoming('/dd ls'));
    await runtime.handleIncoming(incoming('/dd 1 plan', { messageId: 'm_mode' }));
    expect(ddStore.agents.get('ou_1', 'oc_1', 'ses_1')).toBe('plan');
    await runtime.handleIncoming(incoming('/dd 1 做个任务', { messageId: 'm_mode_task' }));
    expect(execution.runTask.mock.calls[0][0].agent).toBe('plan');
  });

  it('suppresses receipts while a /dd run is active', async () => {
    const getSession = mock(async () => ({
      ok: true,
      data: { metadata: { openchamber: { feishuReminder: true } } },
    }));
    const { runtime, execution } = buildRuntime({ getSession });
    let release: () => void;
    execution.runTask.mockImplementation(() => new Promise((resolve) => {
      release = () => resolve({ ok: true, status: 'ok', finalText: 'done' });
    }));
    await runtime.handleIncoming(incoming('/dd ls'));
    const pending = runtime.handleIncoming(incoming('/dd 1 长任务', { messageId: 'm_run' }));
    // Active-run suppression is set synchronously; the task itself starts after
    // the async default-model lookup, so yield before releasing it.
    expect(await runtime.shouldNotifyFeishuSession('ses_1')).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    release!();
    await pending;
    expect(await runtime.shouldNotifyFeishuSession('ses_1')).toBe(true);
  });
});
