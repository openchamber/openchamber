import { describe, expect, it } from 'vitest';
import { createSessionActivityProbe } from './session-activity.js';

const createProbe = (sessions, { failureId, timeoutMs = 10_000, delayMs = 0, knownWalkLink } = {}) => {
  const reads = [];
  const signals = new Set();
  const probe = createSessionActivityProbe({
    buildOpenCodeUrl: (route) => `http://opencode.test${route}`,
    getOpenCodeAuthHeaders: () => ({}),
    timeoutMs,
    knownWalkLink,
    fetchImpl: async (url, init) => {
      const id = decodeURIComponent(new URL(url).pathname.split('/').at(-1));
      reads.push(id);
      signals.add(init.signal);
      if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
      if (id === failureId) return new Response(null, { status: 503 });
      return Response.json({ data: sessions[id] ?? null });
    },
  });
  return { probe, reads, signals };
};

describe('direct child activity', () => {
  const running = { type: 'running' };

  it('needs no history reads when every session is idle', async () => {
    const { probe, reads } = createProbe({});
    expect(await probe.hasWorkingChildren('root', {})).toBe(false);
    expect(reads).toEqual([]);
  });

  it('checks only active records and keeps direct-child semantics', async () => {
    const { probe, reads } = createProbe({
      child: { id: 'child', parentID: 'root' },
      nested: { id: 'nested', parentID: 'child' },
      other: { id: 'other' },
    });
    expect(await probe.hasWorkingChildren('root', { root: running, nested: running, other: running })).toBe(false);
    expect(reads).toEqual(['nested', 'child', 'other']);
    expect(await probe.hasWorkingChildren('root', { child: running })).toBe(true);
  });

  it('keeps unreadable activity unknown unless a child is proven to be working', async () => {
    const { probe } = createProbe({ child: { id: 'child', parentID: 'root' } });
    expect(await probe.hasWorkingChildren('root', { missing: running })).toBeNull();
    expect(await probe.hasWorkingChildren('root', { missing: running, child: running })).toBe(true);
  });
});

describe('queue descendant activity', () => {
  const running = { type: 'running' };

  it.each(['statuses', 'descendants', 'shells'])('cancels a hanging %s read with its caller', async (operation) => {
    const controller = new AbortController();
    const entered = Promise.withResolvers();
    const probe = createSessionActivityProbe({
      buildOpenCodeUrl: (route) => `http://opencode.test${route}`,
      getOpenCodeAuthHeaders: () => ({}), signal: controller.signal,
      fetchImpl: async (_url, init) => {
        entered.resolve(init.signal);
        return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true }));
      },
    });
    const result = operation === 'statuses' ? probe.fetchActiveSessionStatuses()
      : operation === 'shells' ? probe.fetchRunningShells('/repo/run')
        : probe.hasWorkingDescendants('root', { child: running });
    const signal = await entered.promise;
    controller.abort(new DOMException('Cleanup timed out', 'TimeoutError'));
    expect(await result).toBeNull();
    expect(signal.aborted).toBe(true);
  });

  it('detects a live grandchild through an idle intermediate session', async () => {
    const { probe, reads } = createProbe({ child: { id: 'child', parentID: 'root' }, grandchild: { id: 'grandchild', parentID: 'child' } });
    expect(await probe.hasWorkingDescendants('root', { grandchild: running })).toBe(true);
    expect(reads).toEqual(['grandchild', 'child']);
    expect(await probe.hasWorkingDescendants('root', {})).toBe(false);
    expect(reads).toHaveLength(2);
  });

  it('does not block on an unrelated active tree or count the parent itself', async () => {
    const { probe, reads } = createProbe({ other: { id: 'other' }, child: { id: 'child', parentID: 'other' } });
    expect(await probe.hasWorkingDescendants('root', { root: running, child: running })).toBe(false);
    expect(reads).toEqual(['child', 'other']);
  });

  it('reads shared ancestry once within a probe and refreshes it on the next probe', async () => {
    const sessions = { other: { id: 'other' } };
    const statuses = {};
    for (let index = 0; index < 100; index += 1) {
      const id = `child_${index}`;
      sessions[id] = { id, parentID: 'other' };
      statuses[id] = running;
    }
    const { probe, reads, signals } = createProbe(sessions);
    expect(await probe.hasWorkingDescendants('root', statuses)).toBe(false);
    expect(reads).toHaveLength(101);
    expect(signals.size).toBe(1);
    sessions.other.parentID = 'root';
    expect(await probe.hasWorkingDescendants('root', { child_0: running })).toBe(true);
    expect(reads).toHaveLength(103);
  });

  it('takes a parent the server already knows and reads only the others', async () => {
    const known = { child: { id: 'root', viaWorkflowLink: false }, top: { id: null, viaWorkflowLink: false } };
    const { probe, reads } = createProbe({ grandchild: { id: 'grandchild', parentID: 'child' } }, { knownWalkLink: (id) => known[id] });
    expect(await probe.hasWorkingDescendants('root', { top: running, grandchild: running })).toBe(true);
    expect(await probe.hasWorkingChildren('root', { top: running })).toBe(false);
    expect(reads).toEqual(['grandchild']);
  });

  it('keeps unreadable lineage unknown and allows a later successful read', async () => {
    const sessions = { grandchild: { id: 'grandchild', parentID: 'child' }, child: { id: 'child', parentID: 'root' } };
    const { probe } = createProbe(sessions, { failureId: 'child' });
    expect(await probe.hasWorkingDescendants('root', { grandchild: running })).toBeNull();
    expect(await createProbe(sessions).probe.hasWorkingDescendants('root', { grandchild: running })).toBe(true);
  });

  it('rejects missing, malformed and mismatched session records', async () => {
    for (const record of [null, {}, { id: 'other' }, { id: 'child', parentID: 123 }, { id: 'child', parentID: '' }]) {
      const { probe } = createProbe({ child: record });
      expect(await probe.hasWorkingDescendants('root', { child: running })).toBeNull();
    }
  });

  it('still reports a proven descendant when another active lineage fails', async () => {
    const { probe } = createProbe({ child: { id: 'child', parentID: 'root' } });
    expect(await probe.hasWorkingDescendants('root', { missing: running, child: running })).toBe(true);
  });

  it('bounds cyclic lineage and preserves the unknown result', async () => {
    const { probe, reads } = createProbe({ a: { id: 'a', parentID: 'b' }, b: { id: 'b', parentID: 'a' } });
    expect(await probe.hasWorkingDescendants('root', { a: running })).toBeNull();
    expect(reads).toEqual(['a', 'b']);
  });

  it('accepts an eighth-level descendant and treats a deeper chain as unrelated', async () => {
    const sessions = {};
    for (let depth = 1; depth <= 9; depth += 1) sessions[`child_${depth}`] = { id: `child_${depth}`, parentID: depth === 1 ? 'root' : `child_${depth - 1}` };
    const { probe, reads } = createProbe(sessions);
    expect(await probe.hasWorkingDescendants('root', { child_8: running })).toBe(true);
    expect(reads).toHaveLength(8);
    expect(await probe.hasWorkingDescendants('root', { child_9: running })).toBe(false);
    expect(reads).toHaveLength(16);
  });

  it('uses one deadline for the entire lineage walk', async () => {
    const { probe, reads } = createProbe({ child: { id: 'child', parentID: 'parent' } }, { timeoutMs: 1, delayMs: 10 });
    expect(await probe.hasWorkingDescendants('root', { child: running })).toBeNull();
    expect(reads).toEqual(['child']);
  });
});

describe('working children', () => {
  const running = { type: 'running' };
  const link = (parentID) => ({ openchamber: { kind: 'workflow-agent', parentID } });
  // `children` is what OpenCode lists for `?parentID=root`; `sessions` answers single reads.
  const probeWith = ({ children = [], sessions = {} }) => createSessionActivityProbe({
    buildOpenCodeUrl: (route) => `http://opencode.test${route}`,
    getOpenCodeAuthHeaders: () => ({}),
    fetchImpl: async (url) => {
      const { pathname, searchParams } = new URL(url);
      if (pathname === '/api/session') return Response.json({ data: searchParams.get('parentID') === 'root' ? children : [], cursor: {} });
      const id = decodeURIComponent(pathname.split('/').at(-1));
      return sessions[id] ? Response.json({ data: sessions[id] }) : new Response(null, { status: 404 });
    },
  });

  it('counts a running OpenCode child', async () => {
    expect(await probeWith({ sessions: { child: { id: 'child', parentID: 'root' } } }).hasWorkingChildren('root', { child: running })).toBe(true);
  });

  it('counts a running workflow agent, which OpenCode does not list as a child', async () => {
    const probe = probeWith({ sessions: { agent: { id: 'agent', metadata: link('root') } } });
    expect(await probe.hasWorkingChildren('root', { agent: running })).toBe(true);
  });

  it("counts a running subagent of an idle workflow agent", async () => {
    const probe = probeWith({ sessions: { agent: { id: 'agent', metadata: link('root') }, sub: { id: 'sub', parentID: 'agent' } } });
    expect(await probe.hasWorkingChildren('root', { sub: running })).toBe(true);
  });

  it("does not count another session's workflow agent or an unrelated session", async () => {
    const probe = probeWith({ sessions: { agent: { id: 'agent', metadata: link('other') }, other: { id: 'other' }, plain: { id: 'plain' } } });
    expect(await probe.hasWorkingChildren('root', { root: running, agent: running, plain: running })).toBe(false);
  });

  it('is unknown when a running session cannot be read', async () => {
    expect(await probeWith({}).hasWorkingChildren('root', { gone: running })).toBeNull();
  });
});

describe('running background jobs', () => {
  const probeAnswering = (response) => createSessionActivityProbe({
    buildOpenCodeUrl: (route) => `http://opencode.test${route}`,
    getOpenCodeAuthHeaders: () => ({}),
    fetchImpl: async () => response(),
  });

  it('keeps the running jobs of the tree with their owners', async () => {
    const probe = probeAnswering(() => Response.json({ data: [
      { id: 'sh_1', kind: 'shell', sessionID: 'child', status: 'running', command: 'bun test', time: { started: 7 } },
      { id: 'job_2', kind: 'subagent', sessionID: 'root', status: 'completed', time: { started: 1, completed: 2 } },
    ] }));
    expect(await probe.fetchRunningBackgroundJobs('root')).toEqual([
      { id: 'sh_1', kind: 'shell', sessionID: 'child', command: 'bun test', startedAt: 7 },
    ]);
  });

  it('drops an image job past OpenCode\'s 30-minute image timeout, which nothing generates any more', async () => {
    const now = Date.now();
    const probe = probeAnswering(() => Response.json({ data: [
      { id: 'img_1', kind: 'image', sessionID: 'root', status: 'running', time: { started: now - 40 * 60 * 1000 } },
      { id: 'img_2', kind: 'image', sessionID: 'root', status: 'running', time: { started: now - 60 * 1000 } },
    ] }));
    expect((await probe.fetchRunningBackgroundJobs('root')).map((job) => job.startedAt)).toEqual([now - 60 * 1000]);
  });

  describe('a subagent job OpenCode stored as running', () => {
    const stored = [
      { id: 'job_1', kind: 'subagent', sessionID: 'root', childSessionID: 'live', status: 'running', time: { started: 1 } },
      { id: 'job_2', kind: 'subagent', sessionID: 'root', childSessionID: 'stopped', status: 'running', time: { started: 2 } },
      { id: 'job_3', kind: 'shell', sessionID: 'stopped', status: 'running', command: 'bun test', time: { started: 3 } },
    ];
    const probeWithActive = (active) => createSessionActivityProbe({
      buildOpenCodeUrl: (route) => `http://opencode.test${route}`,
      getOpenCodeAuthHeaders: () => ({}),
      fetchImpl: async (url) => (new URL(url).pathname === '/api/session/active' ? active() : Response.json({ data: stored })),
    });

    it('counts only while its child session is running', async () => {
      const probe = probeWithActive(() => Response.json({ data: { live: { type: 'running' } } }));
      expect((await probe.fetchRunningBackgroundJobs('root')).map((job) => job.childSessionID ?? job.command)).toEqual(['live', 'bun test']);
      expect((await probe.fetchAllRunningBackgroundJobs()).map((job) => job.childSessionID ?? job.command)).toEqual(['live', 'bun test']);
    });

    it('stays in the full job list that bound waits read', async () => {
      const probe = probeWithActive(() => Response.json({ data: { live: { type: 'running' } } }));
      expect((await probe.fetchBackgroundJobs('root')).map((job) => job.childSessionID ?? job.command)).toEqual(['live', 'stopped', 'bun test']);
    });

    it('is unknown when the running sessions cannot be read', async () => {
      expect(await probeWithActive(() => new Response('down', { status: 503 })).fetchRunningBackgroundJobs('root')).toBeNull();
    });
  });

  it('tells an OpenCode without the route from one that could not answer', async () => {
    expect(await probeAnswering(() => new Response(null, { status: 404 })).fetchRunningBackgroundJobs('root')).toBeUndefined();
    const gone = () => Response.json({ _tag: 'SessionNotFoundError', message: 'Session not found' }, { status: 404 });
    expect(await probeAnswering(gone).fetchRunningBackgroundJobs('root')).toBeNull();
    expect(await probeAnswering(() => new Response('down', { status: 503 })).fetchRunningBackgroundJobs('root')).toBeNull();
    expect(await probeAnswering(() => Response.json({ data: {} })).fetchRunningBackgroundJobs('root')).toBeNull();
  });
});
