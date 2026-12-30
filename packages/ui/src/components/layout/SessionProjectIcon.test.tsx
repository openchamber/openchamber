import { afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { ThemeSystemContext } from '@/contexts/theme-system-context';
import { applyNodeMarks, parseNodeMarks, useNodesStore } from '@/lib/locations/nodes-store';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { SessionProjectIcon } from './SessionProjectIcon';

const ID = 'a1b2c3d4e5f6';
const originalProjects = useProjectsStore.getState();
const descriptors = new Map<string, PropertyDescriptor | undefined>();
let win: Window;
let root: Root;
let host: HTMLElement;

beforeEach(() => {
  win = new Window({ url: 'http://localhost/' });
  const globals = { window: win, document: win.document, navigator: win.navigator, Node: win.Node, Element: win.Element, HTMLElement: win.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true };
  for (const key of Object.keys(globals)) descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.assign(globalThis, globals);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  useProjectsStore.setState(originalProjects, true);
  useNodesStore.getState().resetForRuntimeSwitch();
  await win.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

// SAFETY: the icon reads the theme only to draw a custom project image, which these projects do not have.
const theme = {} as React.ContextType<typeof ThemeSystemContext>;
const drawn = async (directory: string): Promise<string | null | undefined> => {
  await act(async () => root.render(<ThemeSystemContext.Provider value={theme}><SessionProjectIcon directory={directory} /></ThemeSystemContext.Provider>));
  return host.querySelector('use')?.getAttribute('href');
};

test("a machine session's tab shows the registered checkout's project when the preferred one is closed, and the server icon before the machine is known", async () => {
  useProjectsStore.setState({ projects: [{ id: 'alt', path: '/Users/me/app-alt', icon: 'code' }] });
  const directory = `/nodes/${ID}/home/me/app/src`;
  expect(await drawn(directory)).toBe('#oc-machine');

  await act(async () => applyNodeMarks(parseNodeMarks([{
    id: ID, name: 'island', state: 'complete', conflicts: 0, reach: 'online', route: 'ssh', slots: null,
    projects: [{ directory: `/nodes/${ID}/home/me/app`, path: '/home/me/app', name: 'app', hubProjectDirectory: '/Users/me/app-closed', hubProjectDirectories: ['/Users/me/app-alt'] }],
  }])));
  expect(await drawn(directory)).toBe('#oc-code-box');
});
