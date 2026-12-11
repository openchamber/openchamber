import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { HostMessage } from '@openchamber/sdk';
import { guestMessageSchema } from '@openchamber/sdk/schemas';

import { applyNodeMarks, parseNodeMarks, useNodesStore } from '@/lib/locations/nodes-store';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

import { createGuestFrameSubscriptions } from './frame-subscriptions';
import { answerMachineGuest } from './machine-bridge';

const NODE = 'a1b2c3d4e5f6';
const SHOP = `/nodes/${NODE}/home/shop/app`;

const session = (id: string, directory: string, parentID?: string) => ({
  id, title: id, directory, parentID, projectID: 'p', time: { created: 1, updated: 1 },
});

type Asked = { type: string; payload: Record<string, string | { kind: string }> };

let open = true;
let granted = true;
let clicked = true;
let posted: HostMessage[] = [];
let showChat = () => {};

// Messages come from the machine's page as plain data, so they are read here the way the window reads them.
const ask = async (message: Asked) => answerMachineGuest(JSON.parse(JSON.stringify({ channel: 'openchamber.sdk', v: 1, id: 'm1', ...message })), {
  nodeId: NODE,
  guestId: 'print-queue',
  subscriptions: createGuestFrameSubscriptions(),
  post: (next) => posted.push(next),
  isOpen: () => open,
  maySeeSessions: () => granted,
  clicked: () => clicked,
  showChat,
});

const refusal = async (message: Asked) => {
  const reply = JSON.parse(JSON.stringify(await ask(message)));
  return reply?.payload?.code ?? reply?.code ?? reply?.payload;
};

beforeEach(() => {
  open = true;
  granted = true;
  clicked = true;
  posted = [];
  showChat = () => {};
  applyNodeMarks(parseNodeMarks([{ id: NODE, name: 'Shop', state: 'complete', conflicts: 0, reach: 'online', projects: [{ directory: SHOP, path: '/home/shop/app', name: 'app' }] }]));
  const all = [
    session('machine', SHOP),
    session('machine-child', SHOP, 'machine'),
    session('handed', SHOP, 'hub'),
    session('machine-worktree', `/nodes/${NODE}/home/shop/.local/share/opencode/worktree/abc/fix`),
    session('hub', '/Users/me/secret'),
    session('other-machine', '/nodes/ffffffffffff/home/shop/app'),
  ];
  useGlobalSessionsStore.setState(JSON.parse(JSON.stringify({ activeSessions: all, archivedSessions: [], status: 'ready' })));
  useGlobalSessionsStore.setState({ entityById: new Map(useGlobalSessionsStore.getState().activeSessions.map((entry) => [entry.id, entry])) });
});

afterEach(() => {
  useNodesStore.setState({ nodes: new Map() });
  useGlobalSessionsStore.setState({ activeSessions: [], archivedSessions: [], entityById: new Map() });
});

describe('what a page of another machine may ask', () => {
  const ANSWERED = new Set(['workspace-read', 'workspace-subscribe', 'workspace-unsubscribe', 'open-session', 'service-request', 'service-status', 'storage', 'hello']);
  const types = [...guestMessageSchema._zod.propValues.type ?? []].map(String);

  test('every other message of the SDK is refused', async () => {
    const refused = [...new Set(types)].filter((type) => !ANSWERED.has(type));
    expect(refused.length).toBeGreaterThan(20);
    for (const type of refused) expect([type, await refusal({ type, payload: {} })]).toEqual([type, 'UNSUPPORTED']);
  });

  test('device storage, which lives in this window, is refused', async () => {
    expect(await refusal({ type: 'storage', payload: { op: 'get', key: 'a', scope: 'device' } })).toBe('UNSUPPORTED');
  });

  test('it sees the sessions of its own machine, under the machine\'s own paths', async () => {
    const projects = JSON.stringify(await ask({ type: 'workspace-read', payload: { kind: 'projects' } }));
    expect(projects).toContain('"directory":"/home/shop/app"');
    const reply = JSON.stringify(await ask({ type: 'workspace-read', payload: { kind: 'sessions', projectId: '/home/shop/app' } }));
    expect([...reply.matchAll(/"title":"([^"]+)"/g)].map((match) => match[1])).toEqual(['machine', 'machine-child', 'handed', 'machine-worktree']);
    for (const hidden of ['secret', '"hub"', '/nodes/', 'other-machine', 'unread']) expect([hidden, reply.includes(hidden)]).toEqual([hidden, false]);
    expect(reply).toContain('"parentId":"machine"');
  });

  test('it sees no session when its machine has not granted them', async () => {
    granted = false;
    expect(await refusal({ type: 'workspace-read', payload: { kind: 'projects' } })).toBe('NOT_GRANTED');
    expect(await refusal({ type: 'workspace-subscribe', payload: { subscriptionId: 's', query: { kind: 'projects' } } })).toBe('NOT_GRANTED');
    expect(await refusal({ type: 'open-session', payload: { sessionId: 'machine' } })).toBe('NOT_GRANTED');
  });

  test('it cannot open a session of the hub or of another machine, nor its own without a click', async () => {
    expect(await refusal({ type: 'open-session', payload: { sessionId: 'hub' } })).toBe('NO_SESSION');
    expect(await refusal({ type: 'open-session', payload: { sessionId: 'other-machine' } })).toBe('NO_SESSION');
    clicked = false;
    expect(await refusal({ type: 'open-session', payload: { sessionId: 'machine' } })).toBe('HOST_REJECTED');
  });

  test('a click on one of its sessions opens it and uncovers the chat', async () => {
    const chatShown = new Promise<void>((resolve) => { showChat = resolve; });
    expect(await ask({ type: 'open-session', payload: { sessionId: 'machine' } })).toMatchObject({ ok: true });
    expect(useSessionUIStore.getState().currentSessionId).toBe('machine');
    await chatShown;
  });

  test('a page that is gone hears nothing more', async () => {
    open = false;
    await ask({ type: 'workspace-subscribe', payload: { subscriptionId: 's', query: { kind: 'projects' } } });
    expect(posted).toEqual([]);
  });
});
