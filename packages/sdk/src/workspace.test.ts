import { describe, expect, test } from 'bun:test';
import { guestMessageSchema, hostMessageSchema } from './protocol.ts';
import { parseManifestJson } from './parse.ts';
import { resolvePageEntry } from './manifest.ts';
import { GUEST_STORAGE_VALUE_BYTES } from './workspace.ts';
import { guestWorkspaceQuerySchema, guestWorkspaceSnapshotSchema } from './workspace-schemas.ts';

const envelope = { channel: 'openchamber.sdk', v: 1, id: 'test' };
describe('extension workspace contracts', () => {
  test('session snapshots preserve agent names and accept older hosts without them', () => {
    const session = { id: 'session', title: 'Session', projectId: 'project', directory: '/project',
      parentId: null, createdAt: 1, updatedAt: 1, archivedAt: null, worktree: null,
      activity: 'unknown', outcome: null, items: [] };
    for (const record of [session, { ...session, agent: 'fixer' }]) {
      const snapshot = { kind: 'sessions', projectId: 'project', state: 'ready', coverage: [], sessions: [record] };
      expect(guestWorkspaceSnapshotSchema.parse(snapshot)).toEqual(snapshot);
    }
  });
  test('workstream queries list definitions and session records carry one workstream or none', () => {
    const query = { kind: 'workstreams' };
    expect(guestWorkspaceQuerySchema.parse(query)).toEqual(query);
    const snapshot = { kind: 'workstreams', state: 'ready', workstreams: [{ id: 'w1', name: 'Release' }] };
    expect(guestWorkspaceSnapshotSchema.parse(snapshot)).toEqual(snapshot);
    const session = { id: 'session', title: 'Session', projectId: 'project', directory: '/project', workstreamId: 'w1',
      parentId: null, createdAt: 1, updatedAt: 1, archivedAt: null, worktree: null,
      activity: 'unknown', outcome: null, items: [] };
    const sessions = { kind: 'sessions', projectId: 'project', state: 'ready', coverage: [], sessions: [session] };
    expect(guestWorkspaceSnapshotSchema.parse(sessions)).toEqual(sessions);
    expect(guestWorkspaceSnapshotSchema.safeParse({ ...sessions, sessions: [{ ...session, workstreamId: null }] }).success).toBe(true);
  });
  test('session lists keep usage while remaining compatible with older hosts', () => {
    const session = { id: 'session', title: 'Session', projectId: 'project', directory: '/project',
      parentId: null, createdAt: 1, updatedAt: 1, archivedAt: null, worktree: null,
      activity: 'idle', outcome: null, items: [],
      context: { tokens: 100, limit: null },
      tokens: { prompt: 90, output: 10, reasoning: 0, cacheRead: 40, cacheWrite: 10, cacheHitPercent: 40 / 90 * 100 },
    };
    const snapshot = { kind: 'sessions', projectId: 'project', state: 'ready', coverage: [], sessions: [session] };
    expect(guestWorkspaceSnapshotSchema.parse(snapshot)).toEqual(snapshot);
    expect(guestWorkspaceSnapshotSchema.safeParse({ ...snapshot,
      sessions: [{ ...session, context: null, tokens: null }],
    }).success).toBe(true);
    expect(guestWorkspaceSnapshotSchema.safeParse({ ...snapshot,
      sessions: [{ ...session, tokens: { ...session.tokens, cacheHitPercent: 101 } }],
    }).success).toBe(false);
  });

  test('page shorthand and custom HTML require a panel entry', () => {
    const panel = { id: 'board', name: 'Board', icon: 'window', entry: 'panel/index.html' };
    const parse = (page: true | { entry: string; title?: string }, withEntry = true) => parseManifestJson(JSON.stringify({ apiVersion: 1,
      contributes: { panel: withEntry ? panel : { id: panel.id, name: panel.name, icon: panel.icon }, page } }));
    expect(parse(true).ok).toBe(true);
    expect(resolvePageEntry({ panel, page: true })).toBe(panel.entry);
    expect(parse({ entry: 'panel/page.html', title: 'Board' }).ok).toBe(true);
    expect(parse({ entry: '../page.html' }).ok).toBe(false);
    expect(parse({ entry: 'https://example.com' }).ok).toBe(false);
    expect(parse(true, false).ok).toBe(false);
  });
  test('worktree targets are exclusive and scoped', () => {
    const payload = { providerId: 'board', id: '1', title: 'Task', url: 'https://example.com/1', projectId: 'project-b' };
    for (const worktree of [true, false, { kind: 'existing', directory: '/worktree' }, { kind: 'new', name: 'fix-login', baseBranch: 'main' }]) {
      const message = { ...envelope, type: 'start-session', payload: { ...payload, worktree, navigation: 'preserve' } };
      expect(guestMessageSchema.parse(message)).toEqual(message);
    }
    expect(guestMessageSchema.safeParse({ ...envelope, type: 'start-session', payload: { ...payload, worktree: { kind: 'existing', directory: '/worktree', name: 'other' } } }).success).toBe(false);
  });
  test('storage counts UTF-8 bytes and distinguishes missing from JSON null', () => {
    expect(guestMessageSchema.safeParse({ ...envelope, type: 'storage', payload: { op: 'set', key: 'board', value: '界'.repeat(GUEST_STORAGE_VALUE_BYTES / 3) } }).success).toBe(false);
    for (const payload of [{ storage: true, op: 'get', found: false }, { storage: true, op: 'get', found: true, value: null }]) {
      expect(hostMessageSchema.parse({ ...envelope, type: 'result', ok: true, payload })).toMatchObject({ payload });
    }
  });
  test('partial worktree success survives the result envelope', () => {
    const payload = { sessionId: null, sent: 'skipped', directory: '/wt', worktree: { directory: '/wt', name: 'fix', branch: 'fix', status: 'invalid' }, failure: 'bootstrap-failed' };
    expect(hostMessageSchema.parse({ ...envelope, type: 'result', ok: true, payload })).toMatchObject({ payload });
  });
});
