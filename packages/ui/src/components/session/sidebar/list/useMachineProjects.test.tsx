import { afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { applyNodeMarks, parseNodeMarks, useNodesStore } from '@/lib/locations/nodes-store';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { installHookTestDom } from '../test-utils/testDom';
import { useHasSidebarProjects, useMachineProjects } from './useMachineProjects';

const ID = 'a1b2c3d4e5f6';
let dom: ReturnType<typeof installHookTestDom>;
let root: Root;
let listed: string[];
let icons: (string | undefined)[];

const NONE: { path: string }[] = [];
const HUB = [{ path: '/Users/me/app' }];
let hasProjects: boolean;
const Probe: React.FC<{ registered?: { path: string }[] }> = ({ registered = NONE }) => {
  const projects = useMachineProjects(registered);
  listed = projects.map((project) => project.path);
  icons = projects.map((project) => project.icon);
  hasProjects = useHasSidebarProjects(registered);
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

test('a hub with only a machine\'s projects is not an empty sidebar', async () => {
  await act(async () => root.render(<Probe />));
  expect(hasProjects).toBe(false);

  await act(async () => applyNodeMarks(parseNodeMarks([{ id: ID, state: 'complete', reach: 'online', projects: [{ directory: `/nodes/${ID}/srv/notes`, path: '/srv/notes' }] }])));
  expect(hasProjects).toBe(true);
});

test('separating by machine lists the repositories both computers have on the machine too, with the icons set there', async () => {
  applyNodeMarks(parseNodeMarks([{ id: ID, state: 'complete', reach: 'online', projects: [
    { directory: `/nodes/${ID}/srv/app`, path: '/srv/app', icon: 'rocket', hubProjectDirectory: '/Users/me/app' },
    { directory: `/nodes/${ID}/srv/notes`, path: '/srv/notes' },
  ] }]));
  await act(async () => root.render(<Probe registered={HUB} />));
  expect([listed, icons]).toEqual([[`/nodes/${ID}/srv/notes`], ['server']]);

  await act(async () => useSessionDisplayStore.getState().setSplitByComputer(true));
  expect([listed, icons]).toEqual([[`/nodes/${ID}/srv/app`, `/nodes/${ID}/srv/notes`], ['rocket', undefined]]);

  await act(async () => useSessionDisplayStore.getState().setSidebarGrouping('time'));
  expect([listed, icons]).toEqual([[`/nodes/${ID}/srv/notes`], ['server']]);
});
