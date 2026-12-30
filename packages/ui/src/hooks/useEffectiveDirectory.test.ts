import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import { OpenCode } from '@opencode/client';
import { createRoot } from 'react-dom/client';

import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import type { Session } from '@/lib/opencode/model';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { SyncProvider, useChildStoreManager } from '@/sync/sync-context';
import { resolveEffectiveDirectory, useEffectiveDirectory } from './useEffectiveDirectory';

const SESSION_ID = 'ses_effective';
const HOME = '/home/user';
const CHAT = '/chats/2026-12-16/session-x';
const PROJECT = '/repo';
const WORKTREE = '/worktrees/feature';
const MACHINE = '/nodes/a1b2c3d4e5f6/repo';

type RecordedSession = Omit<Session, 'directory'> & { directory?: string; project?: { worktree: string } };

const record = (location: Pick<RecordedSession, 'directory' | 'project'>): Session => {
  const session: RecordedSession = {
    id: SESSION_ID, title: 'Session', projectID: 'project', cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
    ...location,
  };
  // SAFETY: a stored record can carry only `project.worktree`, which the Session type does not describe.
  return session as Session;
};

// The hook and the imperative resolver answer separately, so every case reads both.
const readBoth = async (live?: Session) => {
  const dom = installHookTestDom();
  const previousSurface = window.__OPENCHAMBER_SURFACE__;
  window.__OPENCHAMBER_SURFACE__ = 'desktop';
  const originalFetch = globalThis.fetch;
  // Bootstrap never settles: only the stores a case sets know the session.
  const pending = () => new Promise<Response>(() => undefined);
  globalThis.fetch = Object.assign(pending, originalFetch);
  const root = createRoot(dom.container);
  let manager: ReturnType<typeof useChildStoreManager> | undefined;
  let hook: string | undefined;
  const Probe = () => {
    manager = useChildStoreManager();
    hook = useEffectiveDirectory();
    return null;
  };
  try {
    const sdk = OpenCode.make({ baseUrl: 'http://directory.test', fetch: pending });
    await act(async () => root.render(React.createElement(SyncProvider, { sdk, directory: HOME, children: React.createElement(Probe) })));
    if (live) {
      await act(async () => manager?.ensureChild(live.directory, { bootstrap: false }).setState({ session: [live] }));
    }
    return { hook, resolver: resolveEffectiveDirectory() };
  } finally {
    await act(async () => root.unmount());
    globalThis.fetch = originalFetch;
    window.__OPENCHAMBER_SURFACE__ = previousSurface;
    dom.restore();
  }
};

const both = (directory: string) => ({ hook: directory, resolver: directory });

const attachWorktree = () => useSessionUIStore.getState().setWorktreeMetadata(SESSION_ID, {
  path: WORKTREE, projectDirectory: PROJECT, branch: 'feature', label: 'feature',
});

const previousDirectory = useDirectoryStore.getState().currentDirectory;
const previousProjects = useProjectsStore.getState().projects;

beforeEach(() => {
  // A session outside every project is closed, so each folder a case opens belongs to one.
  useProjectsStore.setState({ projects: [HOME, CHAT, PROJECT, WORKTREE, MACHINE].map((path) => ({ id: path, path })) });
  useDirectoryStore.setState({ currentDirectory: HOME });
  useSessionUIStore.setState({ currentSessionId: SESSION_ID, currentSessionDirectory: null });
});

afterEach(() => {
  useSessionUIStore.getState().setWorktreeMetadata(SESSION_ID, null);
  useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null });
  useGlobalSessionsStore.getState().removeSessions([SESSION_ID]);
  useDirectoryStore.setState({ currentDirectory: previousDirectory });
  useProjectsStore.setState({ projects: previousProjects });
});

describe('effective directory of the open session', () => {
  test('a session no live store holds uses the folder of its global record, not the global folder', async () => {
    expect(await readBoth()).toEqual(both(HOME));

    useGlobalSessionsStore.getState().upsertSession(record({ directory: CHAT }));
    expect(await readBoth()).toEqual(both(CHAT));
  });

  test('the live session wins over its global record', async () => {
    useGlobalSessionsStore.getState().upsertSession(record({ directory: PROJECT }));
    expect(await readBoth(record({ directory: CHAT }))).toEqual(both(CHAT));
  });

  test('the recorded folder wins over an attached worktree', async () => {
    attachWorktree();
    useGlobalSessionsStore.getState().upsertSession(record({ directory: CHAT }));
    expect(await readBoth()).toEqual(both(CHAT));
  });

  test('a record that names only its project overrides neither a ready worktree nor the selected folder', async () => {
    useGlobalSessionsStore.getState().upsertSession(record({ project: { worktree: PROJECT } }));
    useSessionUIStore.setState({ currentSessionDirectory: CHAT });
    expect(await readBoth()).toEqual(both(CHAT));

    attachWorktree();
    expect(await readBoth()).toEqual(both(WORKTREE));
  });

  test('a session moved to another machine keeps its new folder while the record names the old one', async () => {
    useGlobalSessionsStore.getState().upsertSession(record({ directory: PROJECT }));
    useSessionUIStore.setState({ currentSessionDirectory: MACHINE });
    expect(await readBoth()).toEqual(both(MACHINE));
  });

  test('a Windows session folder uses the normalized path the git store keys by', async () => {
    const windowsDirectory = 'D:\\dev\\repos\\branch-label-demo';
    expect(await readBoth(record({ directory: windowsDirectory })))
      .toEqual(both('D:/dev/repos/branch-label-demo'));
  });
});
