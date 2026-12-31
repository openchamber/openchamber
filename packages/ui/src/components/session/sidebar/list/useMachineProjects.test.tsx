import { afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { applyNodeMarks, parseNodeMarks, useNodesStore } from '@/lib/locations/nodes-store';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { PROJECT_ICON_MAP } from '@/lib/projectMeta';
import { installHookTestDom } from '../test-utils/testDom';
import { useMachineProjects, useMergedHubRoots, useMobileSidebarProjects } from './useMachineProjects';
import { useSidebarRemoteWorks } from './useSidebarRemoteWorks';

const ID = 'a1b2c3d4e5f6';
let dom: ReturnType<typeof installHookTestDom>;
let root: Root;
let listed: string[];
let icons: (string | undefined)[];

const NONE: { path: string }[] = [];
const HUB = [{ path: '/Users/me/app' }];
let mobile: ReturnType<typeof useMobileSidebarProjects>;
let mergedRoots: ReadonlySet<string>;
let remoteWorks: ReturnType<typeof useSidebarRemoteWorks>;
const Probe: React.FC<{ registered?: { path: string }[] }> = ({ registered = NONE }) => {
  const projects = useMachineProjects(registered);
  listed = projects.map((project) => project.path);
  icons = projects.map((project) => project.icon && PROJECT_ICON_MAP[project.icon]);
  mobile = useMobileSidebarProjects(registered);
  mergedRoots = useMergedHubRoots(registered);
  remoteWorks = useSidebarRemoteWorks(registered, false);
  return null;
};

beforeEach(() => {
  dom = installHookTestDom();
  root = createRoot(dom.container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  useEnterprisePolicyStore.getState().resetForRuntime();
  useSessionDisplayStore.setState(useSessionDisplayStore.getInitialState());
  useNodesStore.getState().resetForRuntimeSwitch();
  dom.restore();
});

test("a machine's projects leave the sidebar when the administrator turns other machines off", async () => {
  applyNodeMarks(parseNodeMarks([{ id: ID, state: 'complete', reach: 'online', projects: [{ directory: `/nodes/${ID}/srv/notes`, path: '/srv/notes' }] }]));
  await act(async () => root.render(<Probe />));
  expect(listed).toEqual([`/nodes/${ID}/srv/notes`]);

  await act(async () => useEnterprisePolicyStore.setState({ status: 'known', remoteMachines: false }));
  expect(listed).toEqual([]);

  await act(async () => useEnterprisePolicyStore.setState({ remoteMachines: true }));
  expect(listed).toEqual([`/nodes/${ID}/srv/notes`]);
});

test('a machine turned off in its own menu keeps its projects out of the sidebar while the others stay', async () => {
  const OTHER = 'b2c3d4e5f6a1';
  applyNodeMarks(parseNodeMarks([
    { id: ID, state: 'complete', reach: 'online', projects: [{ directory: `/nodes/${ID}/srv/notes`, path: '/srv/notes' }] },
    { id: OTHER, state: 'complete', reach: 'online', projects: [{ directory: `/nodes/${OTHER}/srv/app`, path: '/srv/app' }] },
  ]));
  await act(async () => root.render(<Probe />));
  expect(listed).toEqual([`/nodes/${ID}/srv/notes`, `/nodes/${OTHER}/srv/app`]);

  await act(async () => applyNodeMarks(parseNodeMarks([
    { id: ID, state: 'complete', reach: 'online', showInSidebar: false, projects: [{ directory: `/nodes/${ID}/srv/notes`, path: '/srv/notes' }] },
    { id: OTHER, state: 'complete', reach: 'online', projects: [{ directory: `/nodes/${OTHER}/srv/app`, path: '/srv/app' }] },
  ])));
  expect(listed).toEqual([`/nodes/${OTHER}/srv/app`]);
  expect(remoteWorks.machineNodes.has(ID)).toBe(false);
  expect(remoteWorks.machineNodes.has(OTHER)).toBe(true);
});

test('a hub with only a machine\'s projects is not an empty sidebar', async () => {
  await act(async () => root.render(<Probe />));
  expect(mobile).toEqual({ hasProjects: false, hasMachines: false });

  await act(async () => applyNodeMarks(parseNodeMarks([{ id: ID, state: 'complete', reach: 'online', projects: [{ directory: `/nodes/${ID}/srv/notes`, path: '/srv/notes' }] }])));
  expect(mobile).toEqual({ hasProjects: true, hasMachines: true });

  await act(async () => useSessionDisplayStore.setState({ showOtherMachines: false }));
  expect(mobile).toEqual({ hasProjects: false, hasMachines: true });
  expect(useNodesStore.getState().nodes.has(ID)).toBe(true);

  await act(async () => useSessionDisplayStore.setState({ showOtherMachines: true }));
  expect(listed).toEqual([`/nodes/${ID}/srv/notes`]);
});

test('separating by machine lists the repositories both computers have on the machine too, with the icons set there', async () => {
  applyNodeMarks(parseNodeMarks([{ id: ID, state: 'complete', reach: 'online', projects: [
    { directory: `/nodes/${ID}/srv/app`, path: '/srv/app', icon: 'rocket', hubProjectDirectory: '/Users/me/app' },
    { directory: `/nodes/${ID}/srv/notes`, path: '/srv/notes' },
  ] }]));
  await act(async () => root.render(<Probe registered={HUB} />));
  expect([listed, icons]).toEqual([[`/nodes/${ID}/srv/notes`], ['machine']]);
  expect(remoteWorks.machineWorks.worksByProject.get(HUB[0].path)?.map((work) => work.directory)).toEqual([`/nodes/${ID}/srv/app`]);
  expect(remoteWorks.machineSidebars).toEqual([]);

  await act(async () => useSessionDisplayStore.getState().setSplitByComputer(true));
  expect([listed, icons]).toEqual([[`/nodes/${ID}/srv/app`, `/nodes/${ID}/srv/notes`], ['rocket', undefined]]);
  expect(remoteWorks.machineSidebars.map((sidebar) => sidebar.nodeId)).toEqual([ID]);
  expect(remoteWorks.machineWorks.worksByProject.size).toBe(0);

  await act(async () => useSessionDisplayStore.getState().setShowOtherMachines(false));
  expect(listed).toEqual([]);
  expect(remoteWorks.machineNodes.size).toBe(0);
  expect(remoteWorks.machineSidebars).toEqual([]);
  expect(remoteWorks.machineWorks.worksByProject.size).toBe(0);
  expect(remoteWorks.machineWorks.hiddenFolderScopes.get(HUB[0].path)).toEqual([
    { scopeKey: `/nodes/${ID}/srv/app`, directory: `/nodes/${ID}/srv/app` },
  ]);

  await act(async () => useSessionDisplayStore.getState().setShowOtherMachines(true));
  expect([listed, icons]).toEqual([[`/nodes/${ID}/srv/app`, `/nodes/${ID}/srv/notes`], ['rocket', undefined]]);
  expect(remoteWorks.machineSidebars.map((sidebar) => sidebar.nodeId)).toEqual([ID]);

  await act(async () => useSessionDisplayStore.getState().setSidebarGrouping('time'));
  expect([listed, icons]).toEqual([[`/nodes/${ID}/srv/notes`], ['machine']]);
  expect(remoteWorks.machineWorks.worksByProject.size).toBe(1);

  await act(async () => useSessionDisplayStore.getState().setShowOtherMachines(false));
  expect(listed).toEqual([]);
  expect(remoteWorks.machineWorks.worksByProject.size).toBe(0);
});

test('enterprise off with stored split keeps local roots and drops cached machine works', async () => {
  applyNodeMarks(parseNodeMarks([{ id: ID, state: 'complete', reach: 'online', projects: [
    { directory: `/nodes/${ID}/srv/app`, path: '/srv/app', hubProjectDirectory: '/Users/me/app' },
    { directory: `/nodes/${ID}/srv/notes`, path: '/srv/notes' },
  ] }]));
  useSessionDisplayStore.setState({ splitByComputer: true });
  useEnterprisePolicyStore.setState({ status: 'known', remoteMachines: false });
  await act(async () => root.render(<Probe registered={HUB} />));
  expect(listed).toEqual([]);
  expect([...mergedRoots]).toEqual(['/Users/me/app']);
  expect(remoteWorks.machineNodes.size).toBe(0);
  expect(remoteWorks.machineSidebars).toEqual([]);
  expect(remoteWorks.machineWorks.ownership).toEqual([]);
  expect(remoteWorks.machineWorks.worktrees.size).toBe(0);
  expect(remoteWorks.machineNames.size).toBe(0);
});
