import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { useSessionUIStore } from '@/sync/session-ui-store';
import type { WorktreeMetadata } from '@/types/worktree';
import { useProjectWorktrees } from './useProjectWorktrees';

const project = { id: 'repo', path: '/repo' };
const removed: WorktreeMetadata = { source: 'sdk', name: 'removed', label: 'removed', path: '/repo-removed', projectDirectory: '/repo', branch: 'removed' };
const retained: WorktreeMetadata = { source: 'sdk', name: 'retained', label: 'retained', path: '/repo-retained', projectDirectory: '/repo', branch: 'retained' };

describe('Manage worktrees listing', () => {
  let dom: Window;
  let root: Root;
  let host: HTMLDivElement;
  let serverWorktrees: WorktreeMetadata[];
  let failListing: boolean;
  let sessionsKey: string;
  let listing: { availableWorktrees: WorktreeMetadata[]; isLoadingWorktrees: boolean };

  const listWorktrees = async () => {
    if (failListing) throw new Error('List failed');
    return serverWorktrees;
  };
  const Probe = () => {
    listing = useProjectWorktrees(project, true, sessionsKey, listWorktrees);
    return <div>{listing.availableWorktrees.map((item) => <span key={item.path}>{item.branch}</span>)}</div>;
  };

  beforeEach(async () => {
    dom = new Window({ url: 'http://localhost/' });
    Object.assign(globalThis, {
      window: dom,
      document: dom.document,
      navigator: dom.navigator,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    serverWorktrees = [removed, retained];
    failListing = false;
    sessionsKey = 'before';
    useSessionUIStore.setState({ availableWorktrees: [removed, retained] });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => root.render(<Probe />));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    dom.close();
  });

  test('removes the deleted row after server confirmation, even when session change refreshed before removal', async () => {
    expect(host.textContent).toBe('removedretained');
    expect(listing.availableWorktrees).toHaveLength(2);

    // Archiving linked sessions triggers the existing sessionsKey refresh before git removes the worktree.
    sessionsKey = 'after-archive';
    await act(async () => root.render(<Probe />));
    expect(host.textContent).toBe('removedretained');

    serverWorktrees = [retained];
    await act(async () => {
      useSessionUIStore.setState({ availableWorktrees: [retained] });
    });
    expect(host.textContent).toBe('retained');
    expect(listing.availableWorktrees).toHaveLength(1);
  });

  test('keeps the last known list when the post-deletion listing fails, and corrects it on the next change', async () => {
    serverWorktrees = [retained];
    failListing = true;
    await act(async () => {
      useSessionUIStore.setState({ availableWorktrees: [retained] });
    });
    expect(host.textContent).toBe('removedretained');

    failListing = false;
    await act(async () => {
      useSessionUIStore.setState({ availableWorktrees: [retained, { ...retained }] });
    });
    expect(host.textContent).toBe('retained');
  });

  test('ignores a slow list of the previous project after switching projects', async () => {
    const other = { id: 'other', path: '/other' };
    const otherWorktree: WorktreeMetadata = { ...retained, name: 'other', label: 'other', path: '/other-tree', projectDirectory: '/other', branch: 'other' };
    let finishFirst: (worktrees: WorktreeMetadata[]) => void = () => {};
    const first = new Promise<WorktreeMetadata[]>((resolve) => { finishFirst = resolve; });
    const listByProject = (target: { path: string }) => (target.path === project.path ? first : Promise.resolve([otherWorktree]));
    const SwitchProbe = ({ target }: { target: typeof project }) => {
      const { availableWorktrees } = useProjectWorktrees(target, true, 'sessions', listByProject);
      return <div>{availableWorktrees.map((item) => <span key={item.path}>{item.branch}</span>)}</div>;
    };

    await act(async () => root.render(<SwitchProbe target={project} />));
    await act(async () => root.render(<SwitchProbe target={other} />));
    expect(host.textContent).toBe('other');

    await act(async () => finishFirst([removed, retained]));
    expect(host.textContent).toBe('other');
  });

  test('keeps the previous list when a session-triggered refresh fails without a deletion', async () => {
    failListing = true;
    sessionsKey = 'after-archive';
    await act(async () => root.render(<Probe />));
    expect(host.textContent).toBe('removedretained');
  });
});
