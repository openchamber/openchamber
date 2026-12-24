import { expect, vi } from 'vitest';

/** An OpenCode answering only at the fetch boundary, with one worker session whose turns and jobs a test sets. */
export const createFakeOpenCode = ({ sessionId = 'ses_worker', metadata } = {}) => {
  const state = { active: false, records: [], jobs: [], jobReads: 0, deleted: false, usageFails: false, cancelFails: false, olderReads: 0, olderFails: 0, removeFails: false, interrupts: 0, prompts: 0, cancelled: [], removed: [], notes: [], children: {}, interrupted: [], shells: {}, shellPlaces: [] };
  const usage = { cost: 0.5, tokens: { input: 10, output: 5, reasoning: 1, cache: { read: 100, write: 4 } } };
  state.metadata = metadata;
  let idles = 0;
  const gone = () => Response.json({ _tag: 'SessionNotFoundError', sessionID: sessionId, message: 'Session not found' }, { status: 404 });
  const fetchImpl = async (url, init = {}) => {
    const { pathname } = new URL(String(url));
    const method = init.method ?? 'GET';
    if (pathname === '/api/plugin') return Response.json({ data: [{ id: 'openchamber' }] });
    if (pathname === '/api/agent') return Response.json({ data: [{ id: 'build', permissions: [{ action: '*', resource: '*', effect: 'allow' }] }] });
    if (pathname === '/api/session/active') return Response.json({
      data: Object.fromEntries([...(state.active ? [sessionId] : []), ...Object.keys(state.children)].map((id) => [id, { type: 'running' }])),
    });
    if (pathname === '/api/experimental/job') {
      state.jobReads += 1;
      if (state.jobs === undefined) return new Response('Not found', { status: 404 });
      if (state.jobs === null) return new Response('{}', { status: 500 });
      return Response.json({ data: state.jobs });
    }
    const shell = method === 'GET' && /^\/api\/shell\/([^/]+)$/.exec(pathname);
    if (shell) {
      const status = state.shells[shell[1]] ?? 'running';
      if (status === 'gone') return Response.json({ _tag: 'ShellNotFoundError', id: shell[1], message: 'Shell command not found' }, { status: 404 });
      if (status === 'unreadable') return new Response('{}', { status: 503 });
      return Response.json({ data: { id: shell[1], status, file: '/tmp/out' } });
    }
    if (method === 'DELETE' && pathname.startsWith('/api/shell/')) state.shellPlaces.push(new URL(String(url)).searchParams.get('location[directory]'));
    const cancel = /^\/api\/experimental\/job\/([^/]+)\/cancel$/.exec(pathname);
    const remove = method === 'DELETE' && /^\/api\/shell\/([^/]+)$/.exec(pathname);
    if (cancel || remove) {
      const [, id] = cancel || remove;
      (cancel ? state.cancelled : state.removed).push(id);
      if (cancel ? state.cancelFails : state.removeFails) return new Response('{}', { status: 500 });
      // OpenCode answers a cancel for a job it no longer runs with success and leaves its saved row.
      if (cancel && state.staleJobs) return new Response(null, { status: 204 });
      if (remove && state.staleJobs) { state.shells[id] = 'gone'; return new Response(null, { status: 204 }); }
      state.jobs = state.jobs.filter((job) => job.id !== id);
      return new Response(null, { status: 204 });
    }
    if (pathname.endsWith('/synthetic')) { state.notes.push(JSON.parse(init.body)); return Response.json({ data: {} }); }
    if (pathname.endsWith('/message')) {
      if (state.deleted) return gone();
      const query = new URL(String(url)).searchParams;
      const type = query.get('type');
      const from = Number(query.get('cursor') ?? 0);
      if (from > 0) {
        state.olderReads += 1;
        if (state.olderFails-- > 0) return new Response('{}', { status: 500 });
      }
      const data = state.records.filter(r => !type || r.type === type).slice(from, from + Number(query.get('limit') ?? 50));
      return Response.json({ data, cursor: data.length ? { previous: 'previous', next: String(from + data.length) } : { previous: null, next: null } });
    }
    if (pathname.endsWith('/interrupt')) {
      const id = pathname.split('/').at(-2);
      state.interrupts += 1;
      state.interrupted.push(id);
      delete state.children[id];
      return Response.json({ data: {} });
    }
    if (pathname.endsWith('/prompt')) { state.prompts += 1; return Response.json({ data: {} }); }
    if (pathname === '/api/session' && method === 'POST') {
      const input = JSON.parse(init.body);
      state.metadata = input.metadata;
      state.permissions = input.permissions;
      return Response.json({ data: { id: sessionId } });
    }
    if (/^\/api\/session\/[^/]+$/.test(pathname)) {
      const id = pathname.split('/').at(-1);
      if (id === sessionId && state.deleted) return gone();
      if (id === sessionId && state.usageFails) return new Response('{}', { status: 500 });
      if (method === 'PATCH') {
        const patch = JSON.parse(init.body);
        if (patch.metadata) state.metadata = patch.metadata;
        if (patch.permissions) state.permissions = patch.permissions;
        return new Response(null, { status: 204 });
      }
      return Response.json({ data: state.children[id] ? { id, parentID: state.children[id] } : { id, metadata: state.metadata, permissions: state.permissions, ...usage } });
    }
    return Response.json({ data: {} });
  };
  return {
    state,
    options: {
      buildOpenCodeUrl: (route) => `http://localhost:4096${route}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub: { subscribeEvent: () => () => {} },
      fetchImpl,
    },
    endTurn(text, outcome = 'succeeded') {
      const created = Date.now();
      state.active = false;
      state.records.unshift(
        { id: `idle_${++idles}`, type: 'idle', outcome, time: { created } },
        { id: `msg_${idles}`, type: 'assistant', content: [{ type: 'text', text }], time: { created } },
      );
    },
    reportTurn(text = 'Tests passed.', status = 'done') {
      this.endTurn(text);
      state.records[1].content.push({
        type: 'tool', name: 'openchamber_report',
        state: { status: 'completed', input: { parameters: { state: status } }, metadata: { openchamber: { ok: true } } },
      });
    },
    async turnHeld() {
      state.jobReads = 0;
      await vi.waitFor(() => expect(state.jobReads).toBeGreaterThan(2));
    },
    job: () => ({ id: 'job_1', kind: 'shell', sessionID: sessionId, status: 'running', command: 'bun test', time: { started: Date.now() } }),
  };
};

export const POOL_REPORT = JSON.stringify({ summary: 'Tests pass', evidence: ['bun test: 12 passed'] });
