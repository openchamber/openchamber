import { describe, expect, it } from 'vitest';

import { activityTime, createSessionIndex } from './index.js';
import { childLinksOf } from './routes.js';

it('publishes the first lead and last removal before notifying recovery listeners', async () => {
  const counts = [];
  const session = { id: 'first', location: { directory: '/project' } };
  const index = createSessionIndex({
    listPage: async () => ({ data: [session], next: null }),
    getSession: async () => session,
    readArchiveOverlay: async () => null,
    onChange: () => counts.push([...index.leads()].length),
  });
  await index.rebuild();
  session.metadata = { openchamber: { lead: { at: 1 } } };
  index.touch(session.id);
  await index.settle();
  delete session.metadata;
  index.touch(session.id);
  await index.settle();
  expect(counts).toEqual([0, 1, 0]);
});

const record = (id, extra = {}) => ({
  id,
  title: `Title ${id}`,
  location: { directory: '/repo' },
  time: { created: 1, updated: 2, ...(extra.time ?? {}) },
  ...extra,
});

const makeIndex = ({ pages, records = {}, overlay = null, failPage = false, failGet = false, onPage = async () => {}, getSession = null } = {}) => {
  const reads = [];
  const index = createSessionIndex({
    listPage: async (cursor) => {
      if (failPage) throw new Error('down');
      const at = cursor ? Number(cursor) : 0;
      await onPage(at);
      return { data: pages[at], next: at + 1 < pages.length ? String(at + 1) : null };
    },
    getSession: getSession ?? (async (id) => {
      reads.push(id);
      if (failGet) throw new Error('down');
      return records[id] ?? null;
    }),
    readArchiveOverlay: async () => overlay,
    refreshDelayMs: 60_000,
  });
  return { index, reads };
};

describe('session index', () => {
  it('never replaces a newer entry or resurrects a deleted session from a late creation reply', async () => {
    const { index } = makeIndex({ pages: [[record('child', { title: 'Renamed' })]] });
    await index.rebuild();
    index.created(record('child'));
    expect(index.get('child').title).toBe('Renamed');
    index.observe({ type: 'session.deleted', data: { sessionID: 'child' } });
    index.created(record('child'));
    expect(index.get('child')).toBeNull();
  });

  it('holds every session of a complete walk with the sidebar fields', async () => {
    const { index } = makeIndex({
      pages: [[record('a', { metadata: { openchamber: { pinned: { at: 5 }, work: { state: 'open' } } }, model: { providerID: 'p', id: 'm', variant: 'high' } })], [record('b', { parentID: 'a', time: { idle: 9 } }), record('h', { metadata: { hidden: true } })]],
    });
    expect(await index.rebuild()).toBe(true);
    expect(index.state()).toBe('ready');
    expect(index.get('a')).toMatchObject({ directory: '/repo', pinned: true, inWork: true, parentID: null, archived: null });
    expect(index.get('a').model).toBe('p/m#high');
    expect(index.get('b')).toMatchObject({ parentID: 'a', idle: 9 });
    expect(index.get('h').hidden).toBe(true);
    expect(activityTime(index.get('b'))).toBe(9);
    expect(activityTime(index.get('a'))).toBe(2);
  });

  it('names every visible child with its parent and link kind', async () => {
    const { index } = makeIndex({
      pages: [[
        record('root'),
        record('sub', { parentID: 'root' }),
        record('worker', { metadata: { openchamber: { kind: 'operator-child', parentID: 'root' } } }),
        record('gone', { parentID: 'root', time: { archived: 3 } }),
        record('secret', { parentID: 'root', metadata: { hidden: true } }),
        record('hiddenLater', { parentID: 'root' }),
      ]],
    });
    await index.rebuild();
    expect(Object.fromEntries(childLinksOf(index, (id) => id === 'hiddenLater'))).toEqual({
      sub: { parentID: 'root', directory: '/repo', kind: null, archived: false },
      worker: { parentID: 'root', directory: '/repo', kind: 'operator-child', archived: false },
      gone: { parentID: 'root', directory: '/repo', kind: null, archived: true },
    });
  });

  it('applies the legacy archive overlay as the session list does', async () => {
    const { index } = makeIndex({ pages: [[record('a', { time: { archived: 4 } }), record('b')]], overlay: { a: null, b: 7 } });
    await index.rebuild();
    expect(index.get('a').archived).toBeNull();
    expect(index.get('b').archived).toBe(7);
  });

  it('reads a session again when an event names it, and forgets a deleted one', async () => {
    const records = { a: record('a', { title: 'Renamed' }) };
    const { index, reads } = makeIndex({ pages: [[record('a'), record('b')]], records });
    await index.rebuild();
    index.observe({ type: 'session.renamed', data: { sessionID: 'a', title: 'Renamed' } });
    index.observe({ type: 'session.text.delta', data: { sessionID: 'a' } });
    index.observe({ type: 'session.deleted', data: { sessionID: 'b' } });
    await index.settle();
    expect(reads).toEqual(['a']);
    expect(index.get('a').title).toBe('Renamed');
    expect(index.get('b')).toBeNull();
  });

  it('a session the by-id read no longer finds leaves the index', async () => {
    const { index } = makeIndex({ pages: [[record('a')]] });
    await index.rebuild();
    index.observe({ type: 'session.archived', data: { sessionID: 'a' } });
    await index.settle();
    expect(index.get('a')).toBeNull();
  });

  it('a failed walk is never ready, and a dropped stream makes a ready index stale', async () => {
    const failing = makeIndex({ pages: [], failPage: true }).index;
    const waiting = failing.whenReady();
    expect(await failing.rebuild()).toBe(false);
    expect(await waiting).toBe(false);
    expect(failing.state()).toBe('stale');

    const { index } = makeIndex({ pages: [[record('a')]] });
    await index.rebuild();
    index.markStale();
    expect(index.state()).toBe('stale');
    expect(await index.whenReady()).toBe(false);
  });

  it('a failed re-read makes the index stale instead of silently old', async () => {
    const { index } = makeIndex({ pages: [[record('a')]], failGet: true });
    await index.rebuild();
    index.observe({ type: 'session.renamed', data: { sessionID: 'a' } });
    await index.settle();
    expect(index.state()).toBe('stale');
    expect(index.get('a')).not.toBeNull();
  });

  it('a session an event changes during the walk is read again before the index is ready', async () => {
    let index;
    ({ index } = makeIndex({
      pages: [[record('a')], [record('b')]],
      records: { a: record('a', { title: 'Renamed during the walk' }) },
      onPage: async (at) => { if (at === 1) index.observe({ type: 'session.renamed', data: { sessionID: 'a' } }); },
    }));
    expect(await index.rebuild()).toBe(true);
    expect(index.get('a').title).toBe('Renamed during the walk');
  });

  it('a session deleted during the walk stays deleted though a page listed it', async () => {
    let index;
    ({ index } = makeIndex({
      pages: [[record('a')], [record('b')]],
      onPage: async (at) => { if (at === 1) index.observe({ type: 'session.deleted', data: { sessionID: 'a' } }); },
    }));
    await index.rebuild();
    expect(index.get('a')).toBeNull();
    expect(index.get('b')).not.toBeNull();
  });

  it('after a failed first walk, readiness answers no instead of waiting', async () => {
    const { index } = makeIndex({ pages: [], failPage: true });
    await index.rebuild();
    expect(index.state()).toBe('stale');
    expect(await index.whenReady()).toBe(false);
  });

  it('a read started before a reconnect does not overwrite the index the new walk built', async () => {
    const pending = Promise.withResolvers();
    const pages = [[record('a', { title: 'Old' })]];
    const { index } = makeIndex({
      pages,
      getSession: () => pending.promise,
    });
    await index.rebuild();
    index.observe({ type: 'session.renamed', data: { sessionID: 'a' } });
    const oldRead = index.settle();
    pages[0] = [record('a', { title: 'New' })];
    await index.rebuild();
    pending.resolve(record('a', { title: 'Stale read' }));
    await oldRead;
    expect(index.get('a').title).toBe('New');
  });

  it('a running turn does not keep the index reading', async () => {
    const { index, reads } = makeIndex({ pages: [[record('a')]] });
    await index.rebuild();
    for (const type of ['session.step.started', 'session.tool.called', 'session.tool.progress', 'session.usage.updated', 'session.step.ended']) {
      index.observe({ type, data: { sessionID: 'a' } });
    }
    await index.settle();
    expect(reads).toEqual([]);
  });

  it('an import that keeps a deleted id brings the session back', async () => {
    const { index } = makeIndex({ pages: [[record('a')]], records: { a: record('a', { title: 'Imported' }) } });
    await index.rebuild();
    index.observe({ type: 'session.deleted', data: { sessionID: 'a' } });
    index.observe({ type: 'session.created', data: { sessionID: 'a' } });
    await index.settle();
    expect(index.get('a').title).toBe('Imported');
  });

  it('a session that keeps changing while the index is built leaves it unavailable', async () => {
    let index;
    ({ index } = makeIndex({
      pages: [[record('a')]],
      onPage: async () => { index.observe({ type: 'session.renamed', data: { sessionID: 'a' } }); },
      getSession: async () => {
        index.observe({ type: 'session.renamed', data: { sessionID: 'a' } });
        return record('a');
      },
    }));
    expect(await index.rebuild()).toBe(false);
    expect(index.state()).toBe('stale');
  });

  it('notifies onStale when a by-id refresh fails on a ready index', async () => {
    let staleCount = 0;
    const index = createSessionIndex({
      listPage: async () => ({ data: [record('a')], next: null }),
      getSession: async () => { throw new Error('temporary failure'); },
      readArchiveOverlay: async () => null,
      onStale: () => { staleCount += 1; },
      refreshDelayMs: 60_000,
    });
    expect(await index.rebuild()).toBe(true);
    index.observe({ type: 'session.renamed', data: { sessionID: 'a' } });
    await index.settle();
    expect(index.state()).toBe('stale');
    expect(staleCount).toBe(1);
  });
});

it('answers a parent only while its record is current', async () => {
  const link = (parentID, extra = {}) => ({ metadata: { openchamber: { kind: 'workflow-agent', parentID, ...extra } } });
  const sessions = {
    root: record('root'),
    child: record('child', { parentID: 'root' }),
    agent: record('agent', link('root')),
    runAgent: record('runAgent', link('run_1', { parentKind: 'run' })),
  };
  let release = () => {};
  let reading = Promise.resolve();
  const index = createSessionIndex({
    listPage: async () => ({ data: Object.values(sessions), next: null }),
    getSession: async (id) => { await reading; return sessions[id]; },
    readArchiveOverlay: async () => null,
  });
  expect(index.currentWalkLink('root')).toBeUndefined();
  await index.rebuild();
  expect(index.currentWalkLink('root')).toEqual({ id: null, viaWorkflowLink: false });
  expect(index.currentWalkLink('child')).toEqual({ id: 'root', viaWorkflowLink: false });
  expect(index.currentWalkLink('agent')).toEqual({ id: 'root', viaWorkflowLink: true });
  expect(index.currentWalkLink('runAgent')).toEqual({ id: null, viaWorkflowLink: false });
  expect(index.currentWalkLink('unknown')).toBeUndefined();

  sessions.agent = record('agent', link('other'));
  reading = new Promise((resolve) => { release = resolve; });
  index.observe({ type: 'session.metadata.updated', data: { sessionID: 'agent' } });
  expect(index.currentWalkLink('agent')).toBeUndefined();
  const settled = index.settle();
  expect(index.currentWalkLink('agent')).toBeUndefined();
  release();
  await settled;
  expect(index.currentWalkLink('agent')).toEqual({ id: 'other', viaWorkflowLink: true });
  index.markStale();
  expect(index.currentWalkLink('agent')).toBeUndefined();
});
