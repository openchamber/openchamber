import { afterEach, beforeEach, expect, test } from 'bun:test';
import { OpenCode } from '@opencode/client';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import type { AssistantMessage, ModelRef, Session, UserMessage } from '@/lib/opencode/model';
import { useMcpConfigStore } from '@/stores/useMcpConfigStore';
import { ChildStoreManager } from '@/sync/child-store';
import { createOptimisticUserMessage } from '@/sync/optimistic';
import { useSelectionStore } from '@/sync/selection-store';
import { SessionMessageLoader } from '@/sync/session-message-loader';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { SyncContext, SyncRuntimeContext, type SyncSystem } from '@/sync/sync-runtime-context';
import { useAssistantStatus } from './useAssistantStatus';

const directory = '/assistant-status-model-test';
const sdk = OpenCode.make({ baseUrl: 'http://assistant-status-model.test' });

const makeSession = (id: string, model: ModelRef): Session => ({
  id,
  cost: 0,
  projectID: 'project',
  directory,
  title: id,
  model,
  time: { created: 0, updated: 0 },
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
});

const userMessage = (id: string, sessionID: string): UserMessage => ({
  id,
  sessionID,
  role: 'user',
  time: { created: 1 },
});

const completedAssistant = (id: string, sessionID: string, providerID: string, modelID: string): AssistantMessage => ({
  id,
  sessionID,
  role: 'assistant',
  agent: 'build',
  providerID,
  modelID,
  time: { created: 2, completed: 3 },
});

const Probe: React.FC = () => {
  const { activeModel } = useAssistantStatus();
  return <span data-id="model">{activeModel ? `${activeModel.providerId}/${activeModel.modelId}` : 'null'}</span>;
};

let browser: Window;
let root: Root;
let container: HTMLElement;
let system: SyncSystem;
let restoreGlobals: () => void;
let originalLoadMcpConfigs: ReturnType<typeof useMcpConfigStore.getState>['loadMcpConfigs'];

const renderedModel = () => container.querySelector('[data-id="model"]')?.textContent ?? null;

beforeEach(() => {
  browser = new Window({ url: 'http://localhost' });
  const globals = {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    Element: browser.Element,
    Node: browser.Node,
    localStorage: browser.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const originals = Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  restoreGlobals = () => {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  };

  originalLoadMcpConfigs = useMcpConfigStore.getState().loadMcpConfigs;
  useMcpConfigStore.setState({ loadMcpConfigs: async () => true });

  const childStores = new ChildStoreManager({ seedSessions: () => [] });
  const runtimeKey = 'assistant-status-model-test';
  system = {
    childStores,
    runtimeKey,
    sdk,
    directory,
    messageLoader: new SessionMessageLoader(childStores, {
      runtimeKey,
      sdk: { getSessionMessages: async () => ({ items: [], cursor: {} }) },
    }),
    currentDirectory: { get: () => directory, subscribe: () => () => {} },
  };

  const store = childStores.ensureChild(directory, { bootstrap: false });
  store.setState({
    session: [
      makeSession('ses_a', { providerID: 'anthropic', id: 'claude-opus-4-1' }),
      makeSession('ses_b', { providerID: 'google', id: 'gemini-2.5-pro' }),
    ],
    message: {
      ses_a: [
        userMessage('user_1', 'ses_a'),
        completedAssistant('asst_1', 'ses_a', 'anthropic', 'claude-opus-4-1'),
        userMessage('user_2', 'ses_a'),
      ],
      ses_b: [
        userMessage('user_b1', 'ses_b'),
        completedAssistant('asst_b1', 'ses_b', 'google', 'gemini-2.5-pro'),
        userMessage('user_b2', 'ses_b'),
      ],
    },
    session_status: { ses_a: { type: 'busy' }, ses_b: { type: 'busy' } },
  });

  useSessionUIStore.setState({ currentSessionId: 'ses_a', currentSessionDirectory: directory });
  useSelectionStore.setState({ sessionPickedModels: new Map() });

  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  useMcpConfigStore.setState({ loadMcpConfigs: originalLoadMcpConfigs });
  system.messageLoader.dispose();
  system.childStores.disposeAll();
  await browser.happyDOM.close();
  restoreGlobals();
});

const mount = () => act(async () => {
  root.render(
    <SyncRuntimeContext.Provider value={system}>
      <SyncContext.Provider value={system}>
        <Probe />
      </SyncContext.Provider>
    </SyncRuntimeContext.Provider>,
  );
});

const previousModel = { providerID: 'anthropic', id: 'claude-opus-4-1' };
const selectedModel = { providerID: 'openai', id: 'gpt-5.6-sol' };
const target = { sessionID: 'ses_a', directory };

const addPrompt = (id: string, model: ModelRef, steer = false) => act(async () => {
  const message = createOptimisticUserMessage(target.sessionID, id, 4, steer, model, previousModel);
  system.messageLoader.optimisticAdd({ ...target, message, parts: [] });
});

test('shows the switched model from the pending prompt until the session record updates', async () => {
  const store = system.childStores.ensureChild(directory, { bootstrap: false });
  store.setState((state) => ({ message: { ...state.message, ses_a: state.message.ses_a.slice(0, 2) } }));
  await mount();
  expect(renderedModel()).toBe('anthropic/claude-opus-4-1');

  await addPrompt('user_2', selectedModel);
  expect(renderedModel()).toBe('openai/gpt-5.6-sol');

  await addPrompt('user_3', { providerID: 'google', id: 'gemini-2.5-pro' }, true);
  expect(renderedModel()).toBe('openai/gpt-5.6-sol');

  await act(async () => {
    system.messageLoader.optimisticRemove({ ...target, messageID: 'user_3' });
    useSessionUIStore.setState({ currentSessionId: 'ses_b' });
  });
  expect(renderedModel()).toBe('google/gemini-2.5-pro');

  await act(async () => {
    useSessionUIStore.setState({ currentSessionId: 'ses_a' });
    store.setState((state) => ({
      session: state.session.map((entry) => entry.id === target.sessionID ? { ...entry, model: selectedModel } : entry),
    }));
    system.messageLoader.optimisticRemove({ ...target, messageID: 'user_2' });
    store.setState((state) => ({
      message: { ...state.message, ses_a: [...state.message.ses_a, userMessage('user_2', 'ses_a')] },
    }));
  });
  expect(renderedModel()).toBe('openai/gpt-5.6-sol');
});

test('an unsent model pick does not change the model of an already sent prompt', async () => {
  useSelectionStore.getState().pickSessionModel('ses_a', selectedModel.providerID, selectedModel.id);
  await mount();
  expect(renderedModel()).toBe('anthropic/claude-opus-4-1');
});
