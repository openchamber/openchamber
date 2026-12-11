import { afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { applyNodeMarks, parseNodeMarks, useNodesStore } from '@/lib/locations/nodes-store';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { installHookTestDom } from '../test-utils/testDom';
import { useHasSidebarProjects, useMachineProjects } from './useMachineProjects';

const ID = 'a1b2c3d4e5f6';
let dom: ReturnType<typeof installHookTestDom>;
let root: Root;
let listed: string[];

const NONE: { path: string }[] = [];
let hasProjects: boolean;
const Probe: React.FC = () => {
  listed = useMachineProjects(NONE).map((project) => project.path);
  hasProjects = useHasSidebarProjects(NONE);
  return null;
};

beforeEach(() => {
  dom = installHookTestDom();
  root = createRoot(dom.container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  useEnterprisePolicyStore.getState().resetForRuntime();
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
