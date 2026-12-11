import { afterAll, beforeEach, expect, mock, test } from 'bun:test';
import React, { act } from 'react';
import { Window } from 'happy-dom';
import type { TodoSendExecution } from '../todoSendExecution';

const dom = new Window();
const descriptors = new Map<string, PropertyDescriptor | undefined>();
for (const [name, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  CustomEvent: dom.CustomEvent,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  descriptors.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

type DirectoryDefaults = { agentName?: string; providerId: string; modelId: string; variant?: string | null };

const sessionDirectory = '/nodes/a1b2c3d4e5f6/repo';
const worktreeDirectory = '/repo/.oc/worktrees/quiet-otter/app';

let directoryDefaults: Record<string, DirectoryDefaults | null> = {};
const resolvedDirectories: string[] = [];
const sends: Array<{ providerID: string; modelID: string; agent?: string; variant?: string | null }> = [];
const savedSelections: string[] = [];
const createdSessions: string[] = [];
// A switch landing while one step of the send is in flight, and what the send
// still did once it had landed.
type SendStep = 'prompts' | 'defaults' | 'create' | 'send';
let switchDuring: { step: SendStep; switchAway: () => void } | null = null;
let afterSwitch: string[] = [];
const step = (name: SendStep) => {
  if (switchDuring?.step !== name) return;
  switchDuring.switchAway();
  switchDuring = null;
  afterSwitch = [];
};
const did = (action: string) => { afterSwitch.push(action); };

const sessionState = {
  currentSessionId: 'session-elsewhere',
  createSession: async (_title: string | undefined, directory: string) => {
    createdSessions.push(directory);
    did('create session');
    if (switchDuring?.step !== 'create') return { id: 'session-plain', directory };
    // The real creation gives nothing back once the server has changed under it.
    step('create');
    return null;
  },
  initializeNewOpenChamberSession: () => undefined,
  sendMessage: async (
    _content: string,
    providerID: string,
    modelID: string,
    agent?: string,
    _attachments?: readonly object[],
    _mention?: string,
    _parts?: readonly object[],
    variant?: string | null,
  ) => {
    sends.push({ providerID, modelID, agent, variant });
    did('send');
    step('send');
  },
  setCurrentSession: () => undefined,
};
const selectFrom = <T,>(state: T) => Object.assign(
  <R,>(selector: (value: T) => R): R => selector(state),
  { getState: () => state },
);

mock.module('@/components/ui', () => ({ toast: { success: (title: string) => did(title), error: (title: string) => did(title) } }));
mock.module('@/lib/git/branchNameGenerator', () => ({ generateBranchName: () => 'quiet-otter' }));
mock.module('@/lib/i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
mock.module('@/lib/magicPrompts', () => ({
  loadMagicPrompts: async () => {
    step('prompts');
    return { render: (key: string) => key };
  },
}));
mock.module('@/lib/worktreeSessionCreator', () => ({
  createWorktreeSessionForNewBranch: async () => {
    did('create worktree session');
    return { id: 'session-worktree', branch: 'quiet-otter', path: '/repo/.oc/worktrees/quiet-otter', directory: worktreeDirectory };
  },
}));
mock.module('@/stores/useConfigStore', () => ({
  useConfigStore: selectFrom({
    agents: [],
    resolveDirectoryDefaultSelection: async (directory: string) => {
      resolvedDirectories.push(directory);
      step('defaults');
      return directoryDefaults[directory] ?? null;
    },
  }),
}));
mock.module('@/stores/useUIStore', () => ({ useUIStore: selectFrom({ setSessionSwitcherOpen: () => undefined }) }));
mock.module('@/sync/input-store', () => ({ useInputStore: selectFrom({ setPendingInputText: () => undefined }) }));
mock.module('@/sync/session-ui-store', () => ({ useSessionUIStore: selectFrom(sessionState) }));
mock.module('@/sync/selection-store', () => ({
  useSelectionStore: {
    getState: () => ({
      saveSessionModelSelection: (sessionId: string, providerId: string, modelId: string) => {
        savedSelections.push(`${sessionId} model ${providerId}/${modelId}`);
        did('save selection');
      },
      saveSessionAgentSelection: (sessionId: string, agent: string) => {
        savedSelections.push(`${sessionId} agent ${agent}`);
      },
      saveAgentModelForSession: () => undefined,
      saveAgentModelVariantForSession: (sessionId: string, agent: string, providerId: string, modelId: string, variant: string | undefined) => {
        savedSelections.push(`${sessionId} variant ${agent} ${providerId}/${modelId} ${variant ?? '-'}`);
      },
    }),
  },
}));

const { createRoot } = await import('react-dom/client');
const { useProjectTodoSend } = await import('./useProjectTodoSend');

type Send = ReturnType<typeof useProjectTodoSend>;

const host = document.createElement('div');
document.body.append(host);
const root = createRoot(host);
let latest: Send | null = null;

function Probe() {
  latest = useProjectTodoSend({ directory: sessionDirectory, canCreateWorktree: true, onActionComplete: () => did('complete') });
  return null;
}

const send = async (kind: 'worktree' | 'session', execution: TodoSendExecution) => {
  await act(async () => root.render(<Probe />));
  await act(async () => {
    if (kind === 'worktree') latest?.sendToNewWorktreeSession('todo-1', 'Fix the bug');
    else latest?.sendToNewSession('todo-1', 'Fix the bug');
  });
  await act(async () => { await latest?.confirmSend(execution); });
};

// What the dialog captured from the composer of another project.
const capturedElsewhere = (picked: TodoSendExecution['picked']): TodoSendExecution => ({
  providerID: 'other', modelID: 'stale-model', variant: 'low', agent: 'build', picked,
});

beforeEach(() => {
  directoryDefaults = {};
  resolvedDirectories.length = 0;
  sends.length = 0;
  savedSelections.length = 0;
  createdSessions.length = 0;
  switchDuring = null;
  afterSwitch = [];
});

afterAll(() => {
  act(() => root.unmount());
  for (const [name, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

test('a new worktree session starts on the defaults of the directory it lands in', async () => {
  directoryDefaults[worktreeDirectory] = { agentName: 'plan', providerId: 'anthropic', modelId: 'claude', variant: 'high' };

  await send('worktree', capturedElsewhere({ model: false, variant: false, agent: false }));

  expect(resolvedDirectories).toEqual([worktreeDirectory]);
  expect(sends).toEqual([{ providerID: 'anthropic', modelID: 'claude', agent: 'plan', variant: 'high' }]);
  expect(savedSelections).toEqual([
    'session-worktree model anthropic/claude',
    'session-worktree agent plan',
    'session-worktree variant plan anthropic/claude high',
  ]);
});

test('a pick made in the dialog wins over the directory defaults', async () => {
  directoryDefaults[worktreeDirectory] = { agentName: 'plan', providerId: 'anthropic', modelId: 'claude', variant: 'high' };

  await send('worktree', capturedElsewhere({ model: true, variant: false, agent: false }));

  // The picked model keeps the effort the dialog chose for it; the agent follows the directory.
  expect(sends).toEqual([{ providerID: 'other', modelID: 'stale-model', agent: 'plan', variant: 'low' }]);
});

test('an agent the directory cannot name yet is left to OpenCode for that directory', async () => {
  directoryDefaults[worktreeDirectory] = { providerId: 'anthropic', modelId: 'claude' };

  await send('worktree', capturedElsewhere({ model: false, variant: false, agent: false }));

  expect(sends).toEqual([{ providerID: 'anthropic', modelID: 'claude', agent: undefined, variant: undefined }]);
  expect(savedSelections).toEqual(['session-worktree model anthropic/claude']);
});

test('a session in the project itself sends what the dialog shows', async () => {
  await send('session', capturedElsewhere({ model: false, variant: false, agent: false }));

  expect(resolvedDirectories).toEqual([]);
  expect(createdSessions).toEqual([sessionDirectory]);
  expect(sends).toEqual([{ providerID: 'other', modelID: 'stale-model', agent: 'build', variant: 'low' }]);
});

// A todo send belongs to the server visit it was asked in: when one of its
// steps answers after a switch away and back, it creates, saves, sends and
// shows nothing more.
const stepNames = { prompts: 'prompt read', defaults: 'model defaults read', create: 'session creation', send: 'message' } satisfies Record<SendStep, string>;
for (const [kind, sendStep] of [['worktree', 'prompts'], ['worktree', 'defaults'], ['session', 'create'], ['session', 'send']] as const) test(`a todo send to a new ${kind} whose ${stepNames[sendStep]} answers after a switch away and back does nothing more`, async () => {
  const { getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
  const homeKey = getRuntimeKey();
  switchDuring = { step: sendStep, switchAway: () => {
    switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'server:other', clientToken: null });
    switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
  } };
  await send(kind, capturedElsewhere({ model: false, variant: false, agent: false }));
  expect({ switched: switchDuring === null, afterSwitch }).toEqual({ switched: true, afterSwitch: [] });
});
