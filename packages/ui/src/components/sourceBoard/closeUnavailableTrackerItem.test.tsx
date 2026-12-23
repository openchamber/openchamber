import React, { act } from 'react';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { createRoot, type Root } from 'react-dom/client';

const dom = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
  Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node,
  Event: dom.Event, CustomEvent: dom.CustomEvent, IS_REACT_ACT_ENVIRONMENT: true,
});
globalThis.fetch = Object.assign(() => new Promise<Response>(() => {}), globalThis.fetch);

const { useDirectoryStore } = await import('@/stores/useDirectoryStore');
const { useProjectsStore } = await import('@/stores/useProjectsStore');
const { useUIStore } = await import('@/stores/useUIStore');
const { useSourceControlProviderRegistry } = await import('@/lib/source-control/providers/registry');
const { githubLikeDescriptor } = await import('@/lib/source-control/providers/descriptor.fixture');
const { getZoneView, isZoneShown, zoneOfMode } = await import('@/lib/workspace/zones');
const { closeUnavailableTrackerItem, useShowTrackerItem, wasTrackerItemRequested } = await import('./openTrackerItem');

const ROOT = '/work';
const link = (number: number) => `https://github.com/acme/sdk/pull/${number}`;
let renderer: Root;
let host: HTMLDivElement;
let show: ReturnType<typeof useShowTrackerItem>;
function Harness() {
  show = useShowTrackerItem();
  return null;
}

const panel = () => {
  const ui = useUIStore.getState();
  const zone = zoneOfMode(ui.contextSurfaceZones, 'pr');
  const state = ui.contextPanelByDirectory[ROOT];
  return { shown: isZoneShown(state, ui.contextSurfaceZones, zone), activeTabId: state ? getZoneView(state, zone).activeTabId : null, tabs: state?.tabs.map((tab) => tab.id) ?? [] };
};
const open = (number: number): string => {
  expect(show(link(number), ROOT)).toBe(true);
  const { activeTabId } = panel();
  if (!activeTabId) throw new Error('The link opened no tab');
  return activeTabId;
};

beforeEach(async () => {
  const descriptor = githubLikeDescriptor();
  useSourceControlProviderRegistry.setState({ ordered: [descriptor], byId: new Map([[descriptor.id, descriptor]]), status: 'ready', holdsList: true });
  useDirectoryStore.setState({ currentDirectory: ROOT });
  useProjectsStore.setState({ projects: [{ id: 'work', path: ROOT }], activeProjectId: 'work' });
  useUIStore.setState({ contextPanelByDirectory: {} });
  host = document.createElement('div');
  document.body.append(host);
  renderer = createRoot(host);
  await act(async () => { renderer.render(<Harness />); });
});

afterEach(async () => {
  await act(async () => { renderer.unmount(); });
  host.remove();
});

test('a link sent to the browser closes the panel its click opened', () => {
  const tab = open(1);
  expect(panel().shown).toBe(true);
  closeUnavailableTrackerItem(ROOT, tab);
  expect(panel().shown).toBe(false);
  expect(panel().tabs).not.toContain(tab);
  expect(wasTrackerItemRequested(ROOT, tab)).toBe(false);
});

test('a panel that was already open stays open', () => {
  const first = open(1);
  const second = open(2);
  closeUnavailableTrackerItem(ROOT, second);
  expect(panel().shown).toBe(true);
  expect(panel().tabs).toContain(first);
});

test('a panel moved on to another item stays open', () => {
  const first = open(1);
  const second = open(2);
  closeUnavailableTrackerItem(ROOT, first);
  expect(panel()).toMatchObject({ shown: true, activeTabId: second });
});
