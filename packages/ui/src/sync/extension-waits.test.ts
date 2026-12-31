import { beforeEach, describe, expect, spyOn, test } from 'bun:test';
import './sync-context';
import { parseNodeMarks, useNodesStore } from '@/lib/locations/nodes-store';
import { dispatchToolViewEvent } from '@/lib/openchamberEvents';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { stopExtensionWaits, subscribeExtensionWaitsSync } from './extension-waits-sync';
import {
  applyExtensionWaits,
  applyExtensionWaitsSnapshot,
  resetExtensionWaitsForRuntimeSwitch,
  restoreExtensionWaits,
  takeExtensionWaits,
  useExtensionWaitsStore,
  type ExtensionWait,
} from './extension-waits';

const wait = (sessionID: string, extra: Partial<ExtensionWait> = {}): ExtensionWait => ({
  waitId: `wait_${sessionID}`, sessionID, directory: '/repo', source: 'wait-kit/timer', extension: 'Wait Kit',
  title: 'Timer', label: '10 s', startedAt: 1, status: 'waiting', ...extra,
});

const statusesOf = (sessionID: string) => useExtensionWaitsStore.getState().bySession.get(sessionID)?.map((entry) => entry.status) ?? null;
const idsOf = (sessionID: string) => useExtensionWaitsStore.getState().bySession.get(sessionID)?.map((entry) => entry.waitId) ?? null;

describe('extension wait projection', () => {
  beforeEach(() => resetExtensionWaitsForRuntimeSwitch());

  test('an older update never undoes a newer one, from an event or a snapshot', () => {
    applyExtensionWaits(5, 'ses_a', [wait('ses_a', { status: 'waking' })]);
    applyExtensionWaits(4, 'ses_a', [wait('ses_a')]);
    expect(statusesOf('ses_a')).toEqual(['waking']);

    applyExtensionWaitsSnapshot({ revision: 3, waits: [] });
    expect(statusesOf('ses_a')).toEqual(['waking']);

    // A snapshot groups a session's waits, oldest first, as the server lists them.
    applyExtensionWaitsSnapshot({ revision: 6, waits: [wait('ses_b'), wait('ses_b', { waitId: 'wait_2', status: 'waking' })] });
    expect(statusesOf('ses_a')).toBeNull();
    expect(statusesOf('ses_b')).toEqual(['waiting', 'waking']);

    applyExtensionWaits(7, 'ses_b', []);
    expect(useExtensionWaitsStore.getState().bySession.size).toBe(0);
  });

  test('a stop the server refused puts the row back, unless the server said something newer', () => {
    applyExtensionWaits(1, 'ses_a', [wait('ses_a')]);
    const taken = takeExtensionWaits('ses_a');
    expect(statusesOf('ses_a')).toBeNull();
    restoreExtensionWaits(taken!);
    expect(statusesOf('ses_a')).toEqual(['waiting']);

    const again = takeExtensionWaits('ses_a');
    // The removal arrived; the response to the stop did not.
    applyExtensionWaits(2, 'ses_a', []);
    restoreExtensionWaits(again!);
    expect(statusesOf('ses_a')).toBeNull();

    applyExtensionWaits(3, 'ses_b', [wait('ses_b')]);
    const other = takeExtensionWaits('ses_b');
    resetExtensionWaitsForRuntimeSwitch();
    restoreExtensionWaits(other!);
    expect(statusesOf('ses_b')).toBeNull();
  });

  test('each machine reconciles its own waits, including stops in flight', () => {
    const node = 'a1b2c3d4e5f6';
    const other = 'bbbbbbbbbbbb';
    const remote = wait('ses_remote', { directory: null });
    applyExtensionWaitsSnapshot({ revision: 100, waits: [wait('ses_local')] });
    const local = useExtensionWaitsStore.getState().bySession.get('ses_local');
    applyExtensionWaitsSnapshot({ revision: 3, waits: [remote] }, node);
    applyExtensionWaitsSnapshot({ revision: 200, waits: [wait('ses_other')] }, other);
    expect(useExtensionWaitsStore.getState().bySession.get('ses_local')).toBe(local);
    const taken = takeExtensionWaits('ses_remote');
    expect(taken?.nodeId).toBe(node);
    if (!taken) throw new Error('Missing remote wait');

    applyExtensionWaitsSnapshot({ revision: 101, waits: [] });
    restoreExtensionWaits(taken);
    expect(statusesOf('ses_remote')).toEqual(['waiting']);
    expect(statusesOf('ses_local')).toBeNull();
    expect(statusesOf('ses_other')).toEqual(['waiting']);
  });

  test('a remote removal survives a delayed snapshot and a stale event', () => {
    const node = 'a1b2c3d4e5f6';
    const remote = wait('ses_remote');
    applyExtensionWaitsSnapshot({ revision: 10, waits: [remote] }, node);
    applyExtensionWaitsSnapshot({ revision: 10, waits: [] }, node);
    expect(statusesOf(remote.sessionID)).toBeNull();
    applyExtensionWaits(11, remote.sessionID, [remote], node);
    applyExtensionWaits(12, remote.sessionID, [], node);
    applyExtensionWaitsSnapshot({ revision: 11, waits: [remote] }, node);
    expect(statusesOf(remote.sessionID)).toBeNull();
    applyExtensionWaitsSnapshot({ revision: 15, waits: [] }, node);
    applyExtensionWaits(14, remote.sessionID, [remote], node);
    expect(statusesOf(remote.sessionID)).toBeNull();
    applyExtensionWaits(1, 'ses_local', [wait('ses_local')]);
    expect(statusesOf('ses_local')).toEqual(['waiting']);
  });

  test('discovery, reconnect and a refused stop read the machine that owns the wait', async () => {
    const nodeId = 'a1b2c3d4e5f6';
    const directory = encodeURIComponent(`/nodes/${nodeId}`);
    const remote = wait('ses_remote', { directory: null });
    const original = useNodesStore.getState();
    const sessions = useGlobalSessionsStore.getState();
    const requests: string[] = [];
    let revision = 1;
    const network = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://runtime.test');
      if (!url.pathname.startsWith('/api/extension-waits')) return new Response(null, { status: 503 });
      const owner = new Headers(init?.headers).get('x-opencode-directory');
      requests.push(`${init?.method ?? 'GET'} ${url.pathname}${url.search} ${owner}`);
      if (init?.method === 'DELETE') return new Response(null, { status: 503 });
      return Response.json(owner === directory ? { revision, waits: [remote] } : { revision: 100, waits: [wait('ses_local')] });
    });
    const unsubscribe = subscribeExtensionWaitsSync(getRuntimeKey());
    try {
      const marks = parseNodeMarks([{ id: nodeId, state: 'complete', reach: 'online' }]);
      if (!marks) throw new Error('Missing machine');
      useNodesStore.getState().applyMarks(marks);
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(idsOf('ses_remote')).toEqual([remote.waitId]);
      expect(idsOf('ses_local')).toEqual(['wait_ses_local']);

      const removed = { type: 'openchamber:node-extension-waits.updated', properties: { nodeId, revision: 2, sessionID: 'ses_remote', waits: [] } };
      dispatchToolViewEvent(removed);
      expect(idsOf('ses_remote')).toBeNull();
      revision = 3;
      dispatchToolViewEvent({ type: 'openchamber:node-queue-stream', properties: { nodeId, status: 'connected' } });
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(idsOf('ses_remote')).toEqual([remote.waitId]);

      await expect(stopExtensionWaits('ses_remote', remote.waitId)).rejects.toThrow('503');
      expect(requests.slice(-2)).toEqual([
        `DELETE /api/extension-waits/sessions/ses_remote?waitId=${remote.waitId} ${directory}`,
        `GET /api/extension-waits ${directory}`,
      ]);
      expect(idsOf('ses_remote')).toEqual([remote.waitId]);
      const duplicate = wait('ses_duplicate');
      const update = { type: removed.type, properties: { nodeId, revision: 4, sessionID: duplicate.sessionID, waits: [duplicate] } };
      dispatchToolViewEvent(update);
      expect(idsOf(duplicate.sessionID)).toEqual([duplicate.waitId]);
      useGlobalSessionsStore.getState().applySnapshot([{
        id: duplicate.sessionID, directory: '/local', projectID: 'project', title: 'Local',
        time: { created: 1, updated: 1 }, cost: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      }], []);
      dispatchToolViewEvent({ ...update, properties: { ...update.properties, revision: 5 } });
      expect(idsOf(duplicate.sessionID)).toBeNull();
      useNodesStore.getState().applyMarks([]);
      expect(idsOf('ses_remote')).toBeNull();
      expect(idsOf('ses_local')).toEqual(['wait_ses_local']);
    } finally {
      unsubscribe();
      network.mockRestore();
      useNodesStore.setState(original);
      useGlobalSessionsStore.setState(sessions);
    }
  });

  test('a null list keeps the shown waits until the reconnected machine is read again', async () => {
    const nodeId = 'a1b2c3d4e5f6';
    const remote = wait('ses_remote');
    const original = useNodesStore.getState();
    const answers = [{ revision: 1, waits: [remote] }, null, { revision: 1, waits: [] }];
    let reads = 0;
    const network = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://runtime.test');
      if (url.pathname !== '/api/extension-waits') return new Response(null, { status: 503 });
      if (!new Headers(init?.headers).get('x-opencode-directory')?.includes(nodeId)) return Response.json({ revision: 1, waits: [] });
      return Response.json(answers[reads++]);
    });
    const reconnect = async () => {
      dispatchToolViewEvent({ type: 'openchamber:node-queue-stream', properties: { nodeId, status: 'connected' } });
      await new Promise<void>((resolve) => setImmediate(resolve));
    };
    const unsubscribe = subscribeExtensionWaitsSync(getRuntimeKey());
    try {
      const marks = parseNodeMarks([{ id: nodeId, state: 'complete', reach: 'online' }]);
      if (!marks) throw new Error('Missing machine');
      useNodesStore.getState().applyMarks(marks);
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(idsOf(remote.sessionID)).toEqual([remote.waitId]);
      await reconnect();
      expect(reads).toBe(2);
      expect(idsOf(remote.sessionID)).toEqual([remote.waitId]);
      await reconnect();
      expect(reads).toBe(3);
      expect(idsOf(remote.sessionID)).toBeNull();
    } finally {
      unsubscribe();
      network.mockRestore();
      useNodesStore.setState(original);
    }
  });

  test('stopping one wait takes only that one, and a refusal puts it back in its place', () => {
    applyExtensionWaits(1, 'ses_a', [wait('ses_a', { waitId: 'w1', startedAt: 1 }), wait('ses_a', { waitId: 'w2', startedAt: 2 }), wait('ses_a', { waitId: 'w3', startedAt: 3 })]);
    const taken = takeExtensionWaits('ses_a', 'w2');
    expect(idsOf('ses_a')).toEqual(['w1', 'w3']);
    restoreExtensionWaits(taken!);
    expect(idsOf('ses_a')).toEqual(['w1', 'w2', 'w3']);

    expect(takeExtensionWaits('ses_a', 'gone')).toBeUndefined();
    const last = takeExtensionWaits('ses_a', 'w1');
    takeExtensionWaits('ses_a', 'w2');
    takeExtensionWaits('ses_a', 'w3');
    expect(idsOf('ses_a')).toBeNull();
    restoreExtensionWaits(last!);
    expect(idsOf('ses_a')).toEqual(['w1']);
  });

  test('a list the server sent before a stop never brings the stopped wait back', () => {
    const numbered = (n: number, extra: Partial<ExtensionWait> = {}) => wait('ses_a', { waitId: `w${n}`, startedAt: n, ...extra });
    applyExtensionWaits(1, 'ses_a', [numbered(1), numbered(2), numbered(3)]);
    takeExtensionWaits('ses_a', 'w1');
    const second = takeExtensionWaits('ses_a', 'w2');
    // The list the server sent after the first stop still names the second wait.
    applyExtensionWaits(2, 'ses_a', [numbered(2), numbered(3)]);
    expect(idsOf('ses_a')).toEqual(['w3']);
    applyExtensionWaits(3, 'ses_a', [numbered(3)]);
    restoreExtensionWaits(second!);
    expect(idsOf('ses_a')).toEqual(['w3']);

    // A refused stop shows the wait as the server last listed it.
    const third = takeExtensionWaits('ses_a', 'w3');
    applyExtensionWaitsSnapshot({ revision: 4, waits: [numbered(3, { status: 'waking' })] });
    expect(idsOf('ses_a')).toBeNull();
    restoreExtensionWaits(third!);
    expect(statusesOf('ses_a')).toEqual(['waking']);
  });
});
