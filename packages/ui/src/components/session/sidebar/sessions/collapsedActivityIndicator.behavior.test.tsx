import { describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Session } from '@/lib/opencode/model';
import { replaceGlobalSessionStatusById, setSessionParentResolver } from '@/sync/global-session-status';
import { applyBackgroundShellEvents, resetBackgroundShells } from '@/sync/background-shells';
import { applyGlobalBlockingRequestEvents, resetGlobalBlockingRequests } from '@/sync/global-blocking-requests';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useCollapsedSessionActivityState } from './collapsedActivityState';
import type { SessionNode } from '../types';
import { installHookTestDom } from '../test-utils/testDom';

type ActivityStateCapture = { state: ReturnType<typeof useCollapsedSessionActivityState> };

// SAFETY: the fixture supplies the minimal SDK identity used by the selector.
const node = (id: string): SessionNode => ({ session: { id } as Session, children: [], worktree: null });

const record = (id: string, idle?: number): Session => {
  const session: Session = {
    id, title: id, directory: '/workspace', projectID: 'project', cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: idle ?? 1 },
  };
  if (idle !== undefined) session.time.idle = idle;
  return session;
};

describe('collapsed activity scalar selector', () => {
  test('does not rerender for unrelated updates and rerenders for relevant scalar changes', async () => {
    const dom = installHookTestDom();
    const root = createRoot(dom.container);
    replaceGlobalSessionStatusById(new Map());
    const originalSessions = useGlobalSessionsStore.getState();
    useGlobalSessionsStore.getState().applySnapshot([record('relevant'), record('unrelated')], []);
    type ActivityCapture = { renders: number; state: string | null };
    const capture: ActivityCapture = { renders: 0, state: null };
    const Harness = () => {
      capture.renders += 1;
      capture.state = useCollapsedSessionActivityState({ nodes: [node('relevant')] });
      return null;
    };
    try {
      await act(async () => root.render(React.createElement(Harness)));
      const initialRenders = capture.renders;
      await act(async () => replaceGlobalSessionStatusById(new Map([['unrelated', { status: { type: 'busy' }, directory: '/other' }]])));
      await act(async () => useGlobalSessionsStore.getState().upsertSession(record('unrelated', 2)));
      expect(capture.renders).toBe(initialRenders);

      await act(async () => useGlobalSessionsStore.getState().upsertSession(record('relevant', 3)));
      expect(capture.state).toBe('unread');
      const unreadRenders = capture.renders;
      await act(async () => replaceGlobalSessionStatusById(new Map([['relevant', { status: { type: 'busy' }, directory: '/workspace' }]])));
      expect(capture.state).toBe('active');
      expect(capture.renders).toBe(unreadRenders + 1);

      // A pending request outranks a running turn, and a request elsewhere is ignored.
      const activeRenders = capture.renders;
      await act(async () => applyGlobalBlockingRequestEvents('/other', [{
        type: 'form.created', properties: { form: { id: 'q-other', sessionID: 'unrelated', title: 'Pick', fields: [{ key: 'answer', type: 'boolean' }] } },
      }]));
      expect(capture.state).toBe('active');
      expect(capture.renders).toBe(activeRenders);
      await act(async () => applyGlobalBlockingRequestEvents('/workspace', [{
        type: 'form.created', properties: { form: { id: 'q1', sessionID: 'relevant', title: 'Pick', fields: [{ key: 'answer', type: 'boolean' }] } },
      }]));
      expect(capture.state).toBe('form');
      await act(async () => applyGlobalBlockingRequestEvents('/workspace', [{
        type: 'permission.asked',
        properties: { id: 'p1', sessionID: 'relevant', action: 'bash', resources: [] },
      }]));
      expect(capture.state).toBe('permission');
      await act(async () => applyGlobalBlockingRequestEvents('/workspace', [
        { type: 'permission.replied', properties: { sessionID: 'relevant', requestID: 'p1' } },
        { type: 'form.settled', properties: { sessionID: 'relevant', formID: 'q1' } },
      ]));
      expect(capture.state).toBe('active');

      // An idle parent whose unlisted child waits on a background command still reports active.
      await act(async () => replaceGlobalSessionStatusById(new Map()));
      expect(capture.state).toBe('unread');
      await act(async () => {
        setSessionParentResolver((id) => (id === 'child' ? 'relevant' : undefined));
        applyBackgroundShellEvents('/workspace', [{
          type: 'shell.started',
          properties: { shell: { id: 'sh_child', sessionID: 'child', command: 'sleep 300', file: '/tmp/sh_child.out', startedAt: 1 } },
        }]);
      });
      expect(capture.state).toBe('active');
      await act(async () => applyBackgroundShellEvents('/workspace', [{
        type: 'shell.ended',
        properties: { shellID: 'sh_child', end: { kind: 'exited', status: 'exited', exit: 0 }, endedAt: 2 },
      }]));
      expect(capture.state).toBe('unread');

      // While a child is already busy, starting and ending its shell does not rerender the parent group.
      await act(async () => replaceGlobalSessionStatusById(new Map([['child', { status: { type: 'busy' }, directory: '/workspace' }]])));
      expect(capture.state).toBe('active');
      const busyChildRenders = capture.renders;
      await act(async () => applyBackgroundShellEvents('/workspace', [{
        type: 'shell.started',
        properties: { shell: { id: 'sh_fg', sessionID: 'child', command: 'ls', file: '/tmp/sh_fg.out', startedAt: 3 } },
      }]));
      await act(async () => applyBackgroundShellEvents('/workspace', [{
        type: 'shell.ended',
        properties: { shellID: 'sh_fg', end: { kind: 'exited', status: 'exited', exit: 0 }, endedAt: 4 },
      }]));
      expect(capture.state).toBe('active');
      expect(capture.renders).toBe(busyChildRenders);
    } finally {
      await act(async () => root.unmount());
      setSessionParentResolver(() => undefined);
      resetBackgroundShells();
      replaceGlobalSessionStatusById(new Map());
      resetGlobalBlockingRequests();
      useGlobalSessionsStore.setState(originalSessions);
      dom.restore();
    }
  });

  test("a lead's open question outranks its running turn and yields to a permission", async () => {
    const dom = installHookTestDom();
    const root = createRoot(dom.container);
    const lead: Session = { ...record('lead'), metadata: { openchamber: { lead: {
      at: 1, digest: { questions: [{ id: 'license', title: 'Which license?', about: '', question: '', options: [], at: 7 }], updatedAt: 7 },
    } } } };
    const nodes: SessionNode[] = [{ session: lead, children: [], worktree: null }];
    const capture: ActivityStateCapture = { state: null };
    const Harness = () => {
      capture.state = useCollapsedSessionActivityState({ nodes });
      return null;
    };
    try {
      replaceGlobalSessionStatusById(new Map([['lead', { status: { type: 'busy' }, directory: '/workspace' }]]));
      await act(async () => root.render(React.createElement(Harness)));
      expect(capture.state).toBe('form');
      await act(async () => applyGlobalBlockingRequestEvents('/workspace', [{
        type: 'permission.asked', properties: { id: 'p1', sessionID: 'lead', action: 'bash', resources: [] },
      }]));
      expect(capture.state).toBe('permission');
    } finally {
      await act(async () => root.unmount());
      replaceGlobalSessionStatusById(new Map());
      resetGlobalBlockingRequests();
      dom.restore();
    }
  });

  test('a linked /btw turn makes its owning session read as active', async () => {
    const dom = installHookTestDom();
    const root = createRoot(dom.container);
    replaceGlobalSessionStatusById(new Map());
    const originalSessions = useGlobalSessionsStore.getState();
    const owner: Session = {
      ...record('owner'),
      metadata: { openchamber: { btwSessionID: 'btw' } },
    };
    const capture: ActivityStateCapture = { state: null };
    const Harness = () => {
      capture.state = useCollapsedSessionActivityState({
        nodes: [{ session: owner, children: [], worktree: null }],
      });
      return null;
    };
    try {
      await act(async () => root.render(React.createElement(Harness)));
      expect(capture.state).toBeNull();
      await act(async () => replaceGlobalSessionStatusById(new Map([['btw', { status: { type: 'busy' }, directory: '/workspace' }]])));
      expect(capture.state).toBe('active');
      await act(async () => replaceGlobalSessionStatusById(new Map()));
      expect(capture.state).toBeNull();
    } finally {
      await act(async () => root.unmount());
      replaceGlobalSessionStatusById(new Map());
      useGlobalSessionsStore.setState(originalSessions);
      dom.restore();
    }
  });

  test('counts a request from a session that is listed only as blocking, such as a hidden subagent', async () => {
    const dom = installHookTestDom();
    const root = createRoot(dom.container);
    replaceGlobalSessionStatusById(new Map());
    const capture: ActivityStateCapture = { state: null };
    const Harness = () => {
      capture.state = useCollapsedSessionActivityState({
        nodes: [node('lane')],
        blockingSessionIds: ['lane', 'lane-subagent'],
      });
      return null;
    };
    try {
      await act(async () => root.render(React.createElement(Harness)));
      expect(capture.state).toBeNull();
      await act(async () => applyGlobalBlockingRequestEvents('/workspace', [{
        type: 'permission.asked',
        properties: { id: 'p-sub', sessionID: 'lane-subagent', action: 'bash', resources: [] },
      }]));
      expect(capture.state).toBe('permission');
    } finally {
      await act(async () => root.unmount());
      resetGlobalBlockingRequests();
      dom.restore();
    }
  });
});
