import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { resolveProjectAt } from './machineProjectAt';
import { applyNodeMarks, parseNodeMarks, useNodesStore } from './nodes-store';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';

const ID = 'a1b2c3d4e5f6';
const MACHINE_ROOT = `/nodes/${ID}/srv/app`;
const MACHINE_CHECKOUT = `/nodes/${ID}/srv/repo`;
const MACHINE_WORKTREE = `/nodes/${ID}/home/me/.wt/app-fix`;
const HUB_ROOT = '/Users/me/repo';

const marks = () => applyNodeMarks(parseNodeMarks([{
  id: ID, state: 'complete', reach: 'online',
  projects: [
    { directory: MACHINE_ROOT, path: '/srv/app', name: 'app' },
    { directory: MACHINE_CHECKOUT, path: '/srv/repo', name: 'repo', hubProjectDirectory: HUB_ROOT },
  ],
}]));

// SAFETY: the resolver reads only the id, directory and OpenCode project of a session.
const session = (directory: string, projectID = 'oc-app') => ({
  id: `ses-${directory}`, directory, projectID, time: { created: 1, updated: 1 },
}) as never;

beforeEach(() => {
  useProjectsStore.setState({ projects: [{ id: 'hub', path: HUB_ROOT }], activeProjectId: 'hub' });
  useGlobalSessionsStore.getState().applySnapshot([], []);
  marks();
});

afterEach(() => {
  useNodesStore.getState().resetForRuntimeSwitch();
  useGlobalSessionsStore.getState().applySnapshot([], []);
});

describe('resolveProjectAt', () => {
  test('resolves local projects first and falls back to a machine project for its root', () => {
    expect(resolveProjectAt(useProjectsStore.getState().projects, new Map(), HUB_ROOT)?.id).toBe('hub');
    expect(resolveProjectAt(useProjectsStore.getState().projects, new Map(), `${MACHINE_ROOT}/src`)).toMatchObject({ path: MACHINE_ROOT });
  });

  test('resolves a machine worktree under the project that owns its checkout', () => {
    useGlobalSessionsStore.getState().applySnapshot([session(MACHINE_ROOT), session(MACHINE_WORKTREE)], []);
    expect(resolveProjectAt(useProjectsStore.getState().projects, new Map(), MACHINE_WORKTREE)).toMatchObject({ path: MACHINE_ROOT });
  });

  test('returns the registered hub project for a machine checkout that matches one', () => {
    expect(resolveProjectAt(useProjectsStore.getState().projects, new Map(), MACHINE_CHECKOUT)?.id).toBe('hub');
  });
});
