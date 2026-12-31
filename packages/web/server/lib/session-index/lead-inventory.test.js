import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpenCode } from '@opencode/client';
import { createSessionListing } from '../openchamber-control/session-listing.js';
import { createHiddenSessionRegistry } from '../opencode/hidden-sessions.js';
import { createSessionIndexRuntime } from './runtime.js';

const BASE = 'http://opencode.test';
const LEAD = { openchamber: { lead: { at: 1 } } };
const session = (id, updated, fields = {}) => ({
  id, location: { directory: '/repo' }, time: { created: 1, updated }, metadata: LEAD, ...fields,
});

const setup = (initial, archive = {}, readArchiveOverlay = async () => archive) => {
  let dispatch;
  let sessions = initial;
  let indexUnavailable = false;
  let incomplete = false;
  const reads = [];
  const hidden = createHiddenSessionRegistry();
  hidden.add('hidden-in-runtime');
  vi.stubGlobal('fetch', async (input) => {
    const url = new URL(input);
    reads.push(url.pathname + url.search);
    if (url.pathname !== '/api/session') {
      const record = sessions.find(({ id }) => `/api/session/${id}` === url.pathname);
      return record ? Response.json({ data: record }) : new Response(null, { status: 404 });
    }
    const roots = url.searchParams.get('parentID') === 'null';
    const cursor = url.searchParams.get('cursor');
    if (!roots && indexUnavailable) return new Response(null, { status: 503 });
    if (roots && cursor && incomplete) return Response.json({ data: [], cursor: { next: cursor } });
    const records = roots ? sessions.filter(({ parentID }) => !parentID) : sessions;
    const offset = Number(cursor ?? 0);
    const end = offset + 3;
    return Response.json({ data: records.slice(offset, end), cursor: { next: end < records.length ? String(end) : null } });
  });
  const runtime = createSessionIndexRuntime({
    buildOpenCodeUrl: (route) => `${BASE}${route}`,
    getOpenCodeAuthHeaders: () => ({}),
    globalEventHub: { subscribeStatus: (listener) => { dispatch = listener; } },
    readArchiveOverlay,
    hiddenSessions: hidden,
  });
  const listing = createSessionListing({
    assertSingleScope() {},
    readSessionWorkSettings: async () => ({ enabled: false }),
    getClient: async () => OpenCode.make({ baseUrl: BASE, fetch }),
    withArchiveEntry: async (record) => Object.hasOwn(archive, record.id)
      ? { ...record, time: { ...record.time, archived: archive[record.id] } }
      : record,
    isHiddenSession: hidden.has,
  });
  const fullWalk = async () => {
    const { sessions: leads } = await listing.execute('session.list', { leads: true, allProjects: true });
    return leads.map(({ id, directory }) => ({ id, directory: directory ?? '' }));
  };
  return {
    runtime, fullWalk, reads,
    inventory: () => runtime.listLeads(new AbortController().signal),
    connect: () => dispatch({ type: 'connect' }),
    disconnect: () => dispatch({ type: 'disconnect' }),
    changeSessions: (next) => { sessions = next; },
    failIndex: () => { indexUnavailable = true; },
    setIncomplete: (value) => { incomplete = value; },
  };
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('lead sleep inventory', () => {
  it('matches the full walk across projects and pages with no separate list read', async () => {
    const fixture = setup([
      session('child', 20, { parentID: 'parent' }),
      session('hidden-in-runtime', 19),
      session('hidden', 18, { metadata: { ...LEAD, hidden: true } }),
      session('linked', 17, { metadata: { openchamber: { ...LEAD.openchamber, kind: 'operator-child', parentID: 'parent' } } }),
      session('wire-archived', 16, { time: { updated: 16, archived: 10 } }),
      session('legacy-archived', 15),
      session('legacy-restored', 14, { time: { updated: 14, archived: 9 } }),
      session('z-lead', 13, { location: { directory: '/another-repo' } }),
      session('a-lead', 13, { location: { directory: '' }, directory: ' /legacy-repo ' }),
      session('plain', 12, { metadata: {} }),
      session('bad-mark', 11, { metadata: { openchamber: { lead: { at: '1' } } } }),
    ], { 'legacy-archived': 2, 'legacy-restored': null });
    const full = await fixture.fullWalk();
    expect(full).toEqual([
      { id: 'legacy-restored', directory: '/repo' },
      { id: 'z-lead', directory: '/another-repo' },
      { id: 'a-lead', directory: '/legacy-repo' },
    ]);
    fixture.reads.length = 0;
    fixture.connect();
    await expect(fixture.inventory()).resolves.toEqual(full);
    expect(fixture.reads).toEqual([
      '/api/session?limit=500',
      '/api/session?limit=500&cursor=3',
      '/api/session?limit=500&cursor=6',
      '/api/session?limit=500&cursor=9',
    ]);
  });

  it('waits for the new index after a reconnect and includes by-id refreshes', async () => {
    const fixture = setup([session('old', 1)]);
    fixture.connect();
    await expect(fixture.inventory()).resolves.toEqual([{ id: 'old', directory: '/repo' }]);
    fixture.disconnect();
    fixture.changeSessions([session('new', 3), session('promoted', 2, { metadata: {} })]);
    fixture.connect();
    await expect(fixture.inventory()).resolves.toEqual([{ id: 'new', directory: '/repo' }]);
    fixture.changeSessions([session('promoted', 4), session('new', 3)]);
    fixture.runtime.observeWirePayload({ type: 'session.metadata.updated', data: { sessionID: 'promoted' } });
    await expect(fixture.inventory()).resolves.toEqual([{ id: 'promoted', directory: '/repo' }, { id: 'new', directory: '/repo' }]);
    fixture.changeSessions([session('new', 5), session('promoted', 4)]);
    fixture.runtime.observeWirePayload({ type: 'session.model.selected', data: { sessionID: 'new' } });
    await expect(fixture.inventory()).resolves.toEqual([{ id: 'new', directory: '/repo' }, { id: 'promoted', directory: '/repo' }]);
    expect(fixture.reads).toEqual(['/api/session?limit=500', '/api/session?limit=500', '/api/session/promoted', '/api/session/new']);
  });

  it('falls back to root pages when the index is unavailable and rejects partial reads', async () => {
    const fixture = setup([session('a', 5), session('b', 4), session('c', 3), session('d', 2)]);
    fixture.failIndex();
    fixture.setIncomplete(true);
    fixture.connect();
    await expect(fixture.inventory()).rejects.toThrow('pagination did not advance');
    expect(fixture.reads).toEqual(['/api/session?limit=500', '/api/session?limit=200&parentID=null', '/api/session?limit=200&parentID=null&cursor=3']);
    fixture.setIncomplete(false);
    await expect(fixture.inventory()).resolves.toEqual(await fixture.fullWalk());
  });

  it('recovers the index when the legacy archive overlay becomes readable without a reconnect', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const archive = { restored: null };
    const readArchiveOverlay = vi.fn().mockRejectedValueOnce(new Error('archive is unavailable')).mockResolvedValue(archive);
    const fixture = setup([session('restored', 3, { time: { updated: 3, archived: 2 } })], archive, readArchiveOverlay);
    fixture.connect();
    await expect(fixture.runtime.index.whenReady()).resolves.toBe(false);
    await expect(fixture.inventory()).resolves.toEqual([{ id: 'restored', directory: '/repo' }]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fixture.runtime.index.state()).toBe('ready');
    expect(fixture.reads).toEqual(['/api/session?limit=200&parentID=null', '/api/session?limit=500']);
  });
});
