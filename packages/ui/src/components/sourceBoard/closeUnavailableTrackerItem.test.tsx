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
const { applyNodeMarks, parseNodeMarks } = await import('@/lib/locations/nodes-store');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { getZoneView, isZoneShown, zoneOfMode } = await import('@/lib/workspace/zones');
const { closeUnavailableTrackerItem, useShowTrackerItem, wasTrackerItemRequested } = await import('./openTrackerItem');

const ROOT = '/work';
const MACHINE = '0123456789ab';
const MACHINE_ROOT = `/nodes/${MACHINE}/srv/app`;
const MACHINE_WORKTREE = `/nodes/${MACHINE}/home/me/.wt/app-fix`;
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
  applyNodeMarks(parseNodeMarks([{ id: MACHINE, state: 'complete', reach: 'online', projects: [{ directory: MACHINE_ROOT, path: '/srv/app', name: 'app' }] }]));
  useGlobalSessionsStore.getState().applySnapshot([], []);
  useUIStore.setState({ contextPanelByDirectory: {} });
  host = document.createElement('div');
  document.body.append(host);
  renderer = createRoot(host);
  await act(async () => { renderer.render(<Harness />); });
});

afterEach(async () => {
  await act(async () => { renderer.unmount(); });
  host.remove();
  applyNodeMarks(parseNodeMarks([]));
  useGlobalSessionsStore.getState().applySnapshot([], []);
});

const machineLinkTab = (ui: ReturnType<typeof useUIStore.getState>, number: number) => {
  const zone = zoneOfMode(ui.contextSurfaceZones, 'pr');
  const state = ui.contextPanelByDirectory[ROOT];
  return { shown: isZoneShown(state, ui.contextSurfaceZones, zone), tab: state?.tabs.find((entry) => entry.targetPath === link(number)) };
};

test('a pull request link in a machine session opens the board in that machine\'s project', () => {
  expect(show(link(11), MACHINE_ROOT)).toBe(true);
  const opened = machineLinkTab(useUIStore.getState(), 11);
  expect(opened.shown).toBe(true);
  expect(opened.tab).toMatchObject({ mode: 'pr', targetPath: link(11), targetDirectory: MACHINE_ROOT });
});

test('a pull request link in a machine worktree opens the board under its project', () => {
  // SAFETY: the resolver reads only the id, directory and OpenCode project of a session.
  useGlobalSessionsStore.getState().applySnapshot([
    { id: 'ses-machine-root', directory: MACHINE_ROOT, projectID: 'oc-app', time: { created: 1, updated: 1 } } as never,
    { id: 'ses-machine-worktree', directory: MACHINE_WORKTREE, projectID: 'oc-app', time: { created: 1, updated: 1 } } as never,
  ], []);
  expect(show(link(12), MACHINE_WORKTREE)).toBe(true);
  const opened = machineLinkTab(useUIStore.getState(), 12);
  expect(opened.shown).toBe(true);
  expect(opened.tab).toMatchObject({ mode: 'pr', targetPath: link(12), targetDirectory: MACHINE_ROOT });
});

test('a machine checkout matched to a registered hub project uses the registered project id', () => {
  const hubRoot = '/Users/me/app';
  const checkout = `/nodes/${MACHINE}/home/me/repo`;
  useProjectsStore.setState({ projects: [{ id: 'app', path: hubRoot }], activeProjectId: 'app' });
  applyNodeMarks(parseNodeMarks([{ id: MACHINE, state: 'complete', reach: 'online', projects: [{
    directory: checkout, path: '/home/me/repo', name: 'repo', hubProjectDirectory: hubRoot,
  }] }]));
  useDirectoryStore.setState({ currentDirectory: hubRoot });
  useUIStore.setState({ contextPanelByDirectory: {} });
  expect(show(link(13), checkout)).toBe(true);
  const state = useUIStore.getState().contextPanelByDirectory[hubRoot];
  expect(state?.tabs.find((entry) => entry.targetPath === link(13))?.targetDirectory).toBeNull();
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
