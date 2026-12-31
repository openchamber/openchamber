import { afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import type { TerminalAPI } from '@/lib/api/types';
import { useTerminalStore } from '@/stores/useTerminalStore';
import { createWebAPIs } from '../../browser/src/api/index';
import { useOwnServerActionDiscovery } from './useOwnServerActionDiscovery';

class MockEventSource {
  static CLOSED = 2;
  readyState = 1;
  onmessage: ((event: { data: string }) => void) | null = null;
  close() { this.readyState = MockEventSource.CLOSED; }
}

const space = '/spaces/a1b2c3d4e5f6/repo';
const flush = async () => { for (let turn = 0; turn < 20; turn += 1) await Promise.resolve(); };
const Probe = () => {
  useOwnServerActionDiscovery();
  return null;
};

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

test('terminal output walks no directories and keeps the space\'s observer in place', async () => {
  const reads: string[] = [];
  const store = useTerminalStore.getState();
  const tab = store.createTab(space);
  const executionId = store.allocateActionExecution(space, tab, 'dev');
  if (!executionId) throw new Error('missing execution');
  store.setTabSessionId(space, tab, executionId, { expectedExecutionId: executionId });
  store.setTabLifecycle(space, tab, 'running', { expectedExecutionId: executionId });
  const terminal: TerminalAPI = {
    listSessions: async (directory) => {
      reads.push(directory);
      return [{ sessionId: executionId, cwd: space, status: 'running', createdAt: 1, mode: 'command', purpose: { type: 'project-action', actionId: 'dev', executionId } }];
    },
    createSession: async () => { throw new Error('unused'); },
    connect: () => ({ close() {} }), sendInput: async () => {}, resize: async () => {}, close: async () => {},
  };
  await act(async () => {
    root.render(<RuntimeAPIContext.Provider value={{ ...createWebAPIs(), terminal }}><Probe /></RuntimeAPIContext.Provider>);
    await flush();
  });
  expect(reads).toEqual([space]);

  let walks = 0;
  class CountingMap<K, V> extends Map<K, V> {
    [Symbol.iterator]() { walks += 1; return super[Symbol.iterator](); }
    entries() { walks += 1; return super.entries(); }
    keys() { walks += 1; return super.keys(); }
    values() { walks += 1; return super.values(); }
  }
  await act(async () => { useTerminalStore.setState({ sessions: new CountingMap(useTerminalStore.getState().sessions) }); });
  walks = 0;
  await act(async () => {
    for (let index = 0; index < 500; index += 1) useTerminalStore.getState().appendToBuffer(space, tab, 'output\n', index + 1);
    await flush();
  });

  expect(useTerminalStore.getState().getBuffer(space, tab).lastSequence).toBe(500);
  expect(walks).toBe(0);
  expect(reads).toEqual([space]);

  await act(async () => {
    browser.dispatchEvent(new browser.Event('focus'));
    await flush();
  });
  expect(reads).toEqual([space, space]);
});
