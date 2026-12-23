import React, { act } from 'react';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';

import { I18nProvider } from '@/lib/i18n';
import { useNodesStore, type NodeMark } from '@/lib/locations/nodes-store';
import { HeaderPlaceMark } from './HeaderPlaceMark';

const NODE = 'f0f00f5875a1';
const mark: NodeMark = { id: NODE, name: 'studio', serverId: 'server-studio', state: 'complete', conflicts: 0, reach: 'online', route: 'direct', slots: null, projects: [], chatsRoots: [] };

let win: Window;
let root: Root;
let host: HTMLElement;
const descriptors = new Map<string, PropertyDescriptor | undefined>();

beforeEach(() => {
  win = new Window({ url: 'http://localhost/' });
  const globals = { window: win, document: win.document, navigator: win.navigator, HTMLElement: win.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true };
  for (const key of Object.keys(globals)) descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.assign(globalThis, globals);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  useNodesStore.getState().applyMarks([mark]);
});

afterEach(async () => {
  await act(async () => root.unmount());
  useNodesStore.getState().resetForRuntimeSwitch();
  await win.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

const shown = async (directory: string, branch: string | null): Promise<string[]> => {
  await act(async () => root.render(<I18nProvider><HeaderPlaceMark directory={directory} branch={branch} draft={false} /></I18nProvider>));
  return Array.from(host.querySelectorAll('span[dir]')).map((node) => node.textContent ?? '');
};

test("a machine's session names its machine before the branch", async () => {
  expect(await shown(`/nodes/${NODE}/home/me/spoon-knife`, 'curious-engine')).toEqual(['studio', 'curious-engine']);
  expect(await shown(`/nodes/${NODE}/home/me/spoon-knife`, null)).toEqual(['studio']);
});

test('a session on this computer shows only its branch', async () => {
  expect(await shown('/Users/me/spoon-knife', 'main')).toEqual(['main']);
});
