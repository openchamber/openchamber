import { describe, expect, test } from 'bun:test';
import {
  adaptHarnessConversation,
  adaptHarnessSession,
  buildHarnessProviderCatalog,
  createHarnessSessionId,
  harnessIdFromProviderId,
  harnessProviderId,
  isHarnessSessionId,
  toFormRequest,
  toPermissionRequest,
} from './adapt';
import type { HarnessSession, HarnessSnapshot, HarnessTimelineEntry } from './types';

const session = (overrides: Partial<HarnessSession> = {}): HarnessSession => ({
  id: 'hses_test',
  harnessId: 'pi',
  directory: '/repo',
  title: 'Test session',
  status: 'idle',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:05.000Z',
  config: {
    directory: '/repo',
    model: 'fake/model-a',
    thinkingOption: 'high',
    permissionMode: 'ask',
    options: {},
  },
  capabilities: {
    supportsStreaming: true,
    supportsSessionPersistence: true,
    supportsSessionListing: true,
    supportsDynamicModes: false,
    supportsMcpServers: false,
    supportsNativeTools: false,
    supportsAppendSystemPrompt: false,
    supportsReasoningStream: true,
    supportsToolInvocations: true,
    supportsPermissions: false,
    supportsQuestions: true,
    supportsSteering: true,
    supportsCommands: false,
    supportsSkills: false,
    supportsImages: true,
    supportsRewindConversation: false,
    supportsRewindFiles: false,
    supportsRewindBoth: false,
    supportsBackgroundWork: false,
  },
  pendingRequests: [],
  ...overrides,
});

const entry = (seq: number, item: HarnessTimelineEntry['item'], turnId = 'turn_1'): HarnessTimelineEntry => ({
  seq,
  turnId,
  timestamp: `2026-01-01T00:00:0${seq}.000Z`,
  item,
});

describe('harness OpenCode adapter', () => {
  test('maps harness session identity, model, and status to an OpenCode session', () => {
    const adapted = adaptHarnessSession(session({ status: 'running' }));
    expect(adapted).toMatchObject({
      id: 'hses_test',
      directory: '/repo',
      title: 'Test session',
      model: { providerID: 'harness:pi', id: 'fake/model-a', variant: 'high' },
    });
    expect(adapted.time).toMatchObject({
      created: Date.parse('2026-01-01T00:00:00.000Z'),
      updated: Date.parse('2026-01-01T00:00:05.000Z'),
      busy: Date.parse('2026-01-01T00:00:05.000Z'),
    });
    const providerId = harnessProviderId('pi');
    expect(harnessIdFromProviderId(providerId)).toBe('pi');
    expect(isHarnessSessionId(adapted.id)).toBe(true);
    expect(isHarnessSessionId(createHarnessSessionId())).toBe(true);
  });

  test('adapts timeline items into ordinary OpenCode messages and parts', () => {
    const conversation = adaptHarnessConversation(session(), [
      entry(1, { id: 'user:turn_1', type: 'user_message', text: 'Run it', clientMessageId: 'msg_client' }),
      entry(2, { id: 'reasoning:1', type: 'reasoning', text: 'Thinking' }),
      entry(3, { id: 'tool:call_1', type: 'tool_call', callId: 'call_1', name: 'bash', status: 'completed', input: { command: 'ls' }, output: 'file.txt' }),
      entry(4, { id: 'assistant:1', type: 'assistant_message', text: 'Done' }),
    ]);
    expect(conversation.messages.map((message) => [message.role, message.id])).toEqual([
      ['user', 'msg_client'],
      ['assistant', 'harness-assistant:hses_test:turn_1:2'],
    ]);
    const assistant = conversation.messages[1];
    expect(assistant.role).toBe('assistant');
    if (assistant.role !== 'assistant') throw new Error('expected assistant message');
    expect(assistant.finish).toBe('stop');
    expect(assistant.time.completed).toBeDefined();
    const parts = conversation.partsByMessageId[assistant.id];
    expect(parts.map((part) => part.type)).toEqual(['reasoning', 'tool', 'text']);
    const tool = parts[1];
    expect(tool.type).toBe('tool');
    if (tool.type === 'tool') expect(tool.state).toMatchObject({ status: 'completed', output: 'file.txt' });
  });

  test('maps harness questions and permissions into the shared request shapes', () => {
    const choice = toFormRequest('hses_test', {
      id: 'question:1',
      kind: 'question',
      createdAt: '2026-01-01T00:00:00.000Z',
      title: 'Pick one',
      message: 'Which color?',
      choices: [{ id: 'red', label: 'Red' }, { id: 'blue', label: 'Blue' }],
    });
    expect(choice).toMatchObject({ id: 'question:1', sessionID: 'hses_test', title: 'Pick one' });
    expect(choice.fields[0]).toMatchObject({
      key: 'answer',
      options: [{ value: 'red', label: 'Red' }, { value: 'blue', label: 'Blue' }],
    });
    const permission = toPermissionRequest('hses_test', {
      id: 'permission:1',
      kind: 'permission',
      createdAt: '2026-01-01T00:00:00.000Z',
      title: 'Run command',
      message: 'Allow bash?',
      tool: { name: 'bash', input: { command: 'ls' } },
    });
    expect(permission).toMatchObject({
      id: 'permission:1',
      sessionID: 'hses_test',
      action: 'bash',
      message: 'Allow bash?',
      metadata: { title: 'Run command', command: 'ls' },
    });
  });

  test('builds provider catalog entries from ready harness snapshots', () => {
    const snapshot: HarnessSnapshot = {
      id: 'pi',
      kind: 'pi',
      label: 'Pi',
      source: 'builtin',
      status: 'ready',
      enabled: true,
      capabilities: session().capabilities,
      diagnosticAvailable: true,
      catalog: {
        models: [{
          id: 'fake/model-a',
          label: 'Fake A',
          contextWindowMaxTokens: 1000,
          maxOutputTokens: 2000,
          inputModalities: ['text', 'image'],
          isSelectable: true,
        }],
        modes: [],
        thinkingOptions: [{ id: 'high', label: 'High' }],
        controls: [],
      },
    };
    const catalog = buildHarnessProviderCatalog([snapshot]);
    expect(catalog.providers).toEqual([
      { id: 'harness:pi', name: 'Pi', activation: 'enabled', package: 'harness:pi' },
    ]);
    expect(catalog.models[0]).toMatchObject({
      id: 'fake/model-a',
      modelID: 'fake/model-a',
      providerID: 'harness:pi',
      name: 'Fake A',
      variants: [{ id: 'high' }],
      capabilities: {
        tools: true,
        input: ['text', 'image'],
        output: ['text'],
      },
      limit: { context: 1000, output: 2000 },
      enabled: true,
    });
  });

  test('builds separate provider catalogs for multiple ready harnesses', () => {
    const capabilityFlags = session().capabilities;
    const snapshot = (id: string, label: string, modelId: string): HarnessSnapshot => ({
      id,
      kind: id,
      label,
      source: 'builtin',
      status: 'ready',
      enabled: true,
      capabilities: { ...capabilityFlags, supportsDynamicModes: true, supportsPermissions: true },
      diagnosticAvailable: true,
      catalog: {
        models: [{ id: modelId, label: modelId, isSelectable: true }],
        modes: [{ id: 'auto', label: 'Auto' }],
        thinkingOptions: [{ id: 'high', label: 'High' }],
        controls: [],
        defaultModeId: 'auto',
      },
    });
    const catalog = buildHarnessProviderCatalog([
      snapshot('claude', 'Claude', 'default'),
      snapshot('codex', 'Codex', 'gpt-5'),
      snapshot('antigravity', 'Antigravity', 'gemini'),
    ]);
    expect(catalog.providers.map((provider) => provider.id)).toEqual([
      'harness:claude',
      'harness:codex',
      'harness:antigravity',
    ]);
    expect(catalog.models.map((model) => [model.providerID, model.id])).toEqual([
      ['harness:claude', 'default'],
      ['harness:codex', 'gpt-5'],
      ['harness:antigravity', 'gemini'],
    ]);
  });
});
