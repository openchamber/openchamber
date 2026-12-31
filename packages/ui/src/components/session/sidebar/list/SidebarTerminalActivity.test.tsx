import { afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import type { TerminalAPI, TerminalServerSession } from '@/lib/api/types';
import { useTerminalStore } from '@/stores/useTerminalStore';
import { createWebAPIs } from '../../../../../browser/src/api/index';
import { SidebarTerminalActivity } from './SidebarTerminalActivity';

class MockEventSource {
  static CLOSED = 2;
  readyState = 1;
  onmessage: ((event: { data: string }) => void) | null = null;
  close() { this.readyState = MockEventSource.CLOSED; }
}

const space = '/spaces/a1b2c3d4e5f6/repo';
const hostRun: TerminalServerSession = { sessionId: 'host-run', cwd: '/repo', status: 'running', createdAt: 1, mode: 'command', purpose: { type: 'project-action', actionId: 'build', executionId: 'host-run' } };
const flush = async () => { for (let turn = 0; turn < 20; turn += 1) await Promise.resolve(); };

let browser: Window;
let root: Root;
const descriptors = new Map<string, PropertyDescriptor | undefined>();
beforeEach(() => {
  browser = new Window({ url: 'http://localhost' });
  for (const [key, value] of Object.entries({ window: browser, document: browser.document, navigator: browser.navigator, EventSource: MockEventSource, IS_REACT_ACT_ENVIRONMENT: true })) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true });
  }
  root = createRoot(document.createElement('div'));
  useTerminalStore.getState().clearAll();
});
afterEach(async () => {
  await act(async () => root.unmount());
  useTerminalStore.getState().clearAll();
  await browser.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

test('the sidebar takes a space\'s action state from the space\'s server, not from this computer\'s', async () => {
  let answerSpace: (sessions: TerminalServerSession[]) => void = () => {};
  const terminal: TerminalAPI = {
    listSessions: async (directory) => (directory === space ? new Promise(resolve => { answerSpace = resolve; }) : [hostRun]),
    createSession: async () => { throw new Error('unused'); },
    connect: () => ({ close() {} }), sendInput: async () => {}, resize: async () => {}, close: async () => {},
  };
  const store = useTerminalStore.getState();
  const tab = store.createTab(space);
  const executionId = store.allocateActionExecution(space, tab, 'dev');
  store.setTabSessionId(space, tab, executionId, { expectedExecutionId: executionId });
  store.setTabLifecycle(space, tab, 'running', { expectedExecutionId: executionId });
  const lifecycles = (directory: string) => useTerminalStore.getState().getDirectoryState(directory)?.tabs.map(entry => entry.lifecycle);

  await act(async () => {
    root.render(<RuntimeAPIContext.Provider value={{ ...createWebAPIs(), terminal }}><SidebarTerminalActivity /></RuntimeAPIContext.Provider>);
    await flush();
  });
  expect(lifecycles('/repo')).toEqual(['running']);
  expect(lifecycles(space)).toEqual(['running']);

  await act(async () => {
    answerSpace([]);
    await flush();
  });
  expect(lifecycles(space)).toEqual(['exited']);
});
