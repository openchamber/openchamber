import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { applyBackgroundShellEvents, resetBackgroundShells } from '@/sync/background-shells';
import { replaceGlobalSessionStatusById, setSessionParentResolver, useFirstSessionWithOpenTurn } from '@/sync/global-session-status';
import { applyPrWatches, resetPrWatchesForRuntimeSwitch } from '@/sync/pr-watch';
import { setWorkflowRunningSessions } from '@/sync/workflow-activity';
import { installHookTestDom } from '../test-utils/testDom';

// A worktree row counts time for this session: an idle one its background work
// holds must read as running, or the row pairs a busy mark with a finished time.
const SESSIONS = ['first', 'second'];

const reset = () => {
  replaceGlobalSessionStatusById(new Map());
  resetBackgroundShells();
  resetPrWatchesForRuntimeSwitch();
  setWorkflowRunningSessions([]);
  setSessionParentResolver(() => undefined);
};

let dom: ReturnType<typeof installHookTestDom>;
let root: ReturnType<typeof createRoot>;
let found: string | null;

const Harness = ({ linkedSessionIds }: { linkedSessionIds?: ReadonlyMap<string, readonly string[]> }) => {
  found = useFirstSessionWithOpenTurn(SESSIONS, linkedSessionIds);
  return null;
};

beforeEach(async () => {
  reset();
  dom = installHookTestDom();
  root = createRoot(dom.container);
  await act(async () => root.render(<Harness />));
  expect(found).toBeNull();
});

afterEach(async () => {
  await act(async () => root.unmount());
  dom.restore();
  reset();
});

test('a session running or holding a running subagent is found', async () => {
  await act(async () => replaceGlobalSessionStatusById(new Map([['second', { directory: '/repo', status: { type: 'busy' } }]])));
  expect(found).toBe('second');

  await act(async () => {
    setSessionParentResolver((id) => (id === 'child' ? 'first' : undefined));
    replaceGlobalSessionStatusById(new Map([['child', { directory: '/repo', status: { type: 'busy' } }]]));
  });
  expect(found).toBe('first');
});

test('an idle session waiting on a command, a workflow or a pull request is found', async () => {
  await act(async () => applyBackgroundShellEvents('/repo', [{
    type: 'shell.started',
    properties: { shell: { id: 'sh_1', sessionID: 'second', command: 'sleep 300', file: '/tmp/sh_1.out', startedAt: 1 } },
  }]));
  expect(found).toBe('second');
  await act(async () => resetBackgroundShells());
  expect(found).toBeNull();

  await act(async () => setWorkflowRunningSessions(['first']));
  expect(found).toBe('first');
  await act(async () => setWorkflowRunningSessions([]));

  await act(async () => applyPrWatches(1, 'second', [{
    sessionID: 'second', directory: '/repo', url: 'https://example.test/pr/1', number: 1, title: 'PR', status: 'pending', startedAt: 1,
  }]));
  expect(found).toBe('second');
  await act(async () => applyPrWatches(2, 'second', []));
  expect(found).toBeNull();
});

test('a parent whose idle child waits on a background command is found', async () => {
  await act(async () => {
    setSessionParentResolver((id) => (id === 'child' ? 'first' : undefined));
    applyBackgroundShellEvents('/repo', [{
      type: 'shell.started',
      properties: { shell: { id: 'sh_child', sessionID: 'child', command: 'sleep 300', file: '/tmp/sh_child.out', startedAt: 1 } },
    }]);
  });
  expect(found).toBe('first');

  await act(async () => resetBackgroundShells());
  expect(found).toBeNull();
});

test('a linked /btw turn is found by its own id', async () => {
  await act(async () => root.render(<Harness linkedSessionIds={new Map([['first', ['btw']]])} />));
  await act(async () => replaceGlobalSessionStatusById(new Map([['btw', { directory: '/repo', status: { type: 'busy' } }]])));
  expect(found).toBe('btw');

  await act(async () => replaceGlobalSessionStatusById(new Map()));
  expect(found).toBeNull();
});

test('an earlier session with a running subagent wins over a later running session', async () => {
  await act(async () => {
    setSessionParentResolver((id) => (id === 'child' ? 'first' : undefined));
    replaceGlobalSessionStatusById(new Map([
      ['second', { directory: '/repo', status: { type: 'busy' } }],
      ['child', { directory: '/repo', status: { type: 'busy' } }],
    ]));
  });
  expect(found).toBe('first');
});

test('a linked /btw turn yields to its own session\'s subagent but not to a later session', async () => {
  await act(async () => root.render(<Harness linkedSessionIds={new Map([['first', ['btw']]])} />));
  await act(async () => {
    setSessionParentResolver((id) => (id === 'child' ? 'first' : undefined));
    replaceGlobalSessionStatusById(new Map([
      ['second', { directory: '/repo', status: { type: 'busy' } }],
      ['btw', { directory: '/repo', status: { type: 'busy' } }],
      ['child', { directory: '/repo', status: { type: 'busy' } }],
    ]));
  });
  expect(found).toBe('first');

  await act(async () => replaceGlobalSessionStatusById(new Map([
    ['second', { directory: '/repo', status: { type: 'busy' } }],
    ['btw', { directory: '/repo', status: { type: 'busy' } }],
  ])));
  expect(found).toBe('btw');
});

test('a linked /btw turn yields to a background command its own session waits on', async () => {
  await act(async () => root.render(<Harness linkedSessionIds={new Map([['first', ['btw']]])} />));
  await act(async () => replaceGlobalSessionStatusById(new Map([['btw', { directory: '/repo', status: { type: 'busy' } }]])));
  expect(found).toBe('btw');

  await act(async () => applyBackgroundShellEvents('/repo', [{
    type: 'shell.started',
    properties: { shell: { id: 'sh_1', sessionID: 'first', command: 'sleep 300', file: '/tmp/sh_1.out', startedAt: 1 } },
  }]));
  expect(found).toBe('first');

  await act(async () => resetBackgroundShells());
  expect(found).toBe('btw');
});
