import React, { act } from 'react';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { CONTEXT_SURFACES } from '@/lib/surfaces/registry';
import { shownContextModes } from '@/lib/workspace/zones';
import { useUIStore } from '@/stores/useUIStore';
import { useSharedContextPanels } from './useSharedContextPanels';

const store = () => useUIStore.getState();
const shown = (directory: string) => [...shownContextModes(store().contextPanelByDirectory[directory], store().contextSurfaceZones)];

let dom: Window;
let restoreGlobals: () => void;
let unmount: () => Promise<void>;
let enter: (directory: string, ids?: string[]) => Promise<string[]>;

const Rail: React.FC<{ directory: string; ids: string[] }> = ({ directory, ids }) => {
  useSharedContextPanels(directory, CONTEXT_SURFACES.filter((surface) => ids.includes(surface.id)));
  return null;
};

beforeEach(async () => {
  dom = new Window({ url: 'http://shared-panels.test' });
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, IS_REACT_ACT_ENVIRONMENT: true,
  };
  const descriptors = Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis, globals);
  restoreGlobals = () => {
    for (const key of Object.keys(globals)) {
      const descriptor = descriptors[key];
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  };
  useUIStore.setState({
    contextPanelByDirectory: {}, contextSurfaceZones: {}, sharedContextPanels: null,
    agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true,
  });
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.createElement('div'));
  enter = async (directory, ids = ['git', 'notes', 'workflows']) => {
    await act(async () => root.render(<Rail directory={directory} ids={ids} />));
    return shown(directory);
  };
  unmount = () => act(async () => root.unmount());
});

afterEach(async () => {
  await unmount();
  await dom.happyDOM.close();
  restoreGlobals();
});

test('moving to another folder brings the shared panels along, and one that becomes available later opens then', async () => {
  store().openContextSurface('/a', 'git');
  store().setPanelsRememberedPerFolder('/a', false);
  expect(await enter('/b')).toEqual(['git']);
  expect(await enter('/c', ['notes'])).toEqual([]);
  expect(await enter('/c', ['notes', 'git'])).toEqual(['git']);
});

test('a panel closed for room stays closed while its folder is on screen', async () => {
  store().openContextSurface('/a', 'git');
  store().setPanelsRememberedPerFolder('/a', false);
  await enter('/a', ['git']);
  store().closeContextZone('/a', 'right', { onlyHere: true });
  expect(await enter('/a', ['git', 'notes'])).toEqual([]);
  expect(await enter('/b')).toEqual(['git']);
});

test('Workflows comes back when its tool is turned on again, not before', async () => {
  store().openContextSurface('/a', 'workflows');
  store().setPanelsRememberedPerFolder('/a', false);
  await enter('/a');
  await act(async () => store().setAgentWorkflowToolEnabled(false));
  expect(shown('/a')).toEqual([]);
  expect(await enter('/b')).toEqual([]);
  await act(async () => store().setAgentWorkflowToolEnabled(true));
  expect(shown('/b')).toEqual(['workflows']);
});

test('safe start opens nothing by itself, and the next normal launch does', async () => {
  store().openContextSurface('/a', 'git');
  store().setPanelsRememberedPerFolder('/a', false);
  useUIStore.setState({ contextPanelByDirectory: {} });
  window.__OPENCHAMBER_SAFE_START__ = true;
  expect(await enter('/b')).toEqual([]);
  window.__OPENCHAMBER_SAFE_START__ = false;
  expect(await enter('/c')).toEqual(['git']);
});
