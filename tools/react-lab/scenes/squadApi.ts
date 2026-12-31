import { squads } from './squadFixtures';

const now = Date.now();
const row = (id: string, title: string, minutes: number, extra = {}) => ({
  id, title, kind: 'session', state: 'working', since: now - minutes * 60_000, cause: null, nodeId: null, sessionId: id, task: null, ...extra,
});
const verify = squads.find(({ queue }) => queue.tasks.some(({ key }) => key === 'verify-bundle'));
const poolId = verify?.pool.poolId ?? '';
const board = {
  at: now, complete: true, unread: [], asking: 0, asks: [], spend: { tokens: 412_000_000, cost: 96.4, missing: 0, own: 31_000_000 },
  stuckTasks: { [poolId]: 1 },
  sections: {
    stuck: { total: 2, more: false, items: [
      row('task', 'Verify the production bundle on a slow connection', 48, { kind: 'task', state: 'needs decision', cause: { code: 'needsLead' }, task: { poolId, key: 'verify-bundle' } }),
      row('ses_quiet', 'Voice input on Android', 190, { state: 'stopped', cause: { code: 'noResult' } }),
    ] },
    agents: { total: 4, more: false, items: [
      row('ses_docs', 'Settings search', 12), row('ses_wait', 'Startup time on Windows', 75, { cause: { code: 'waits', name: 'the signed build', at: now - 30 * 60_000, of: 45 } }),
      row('wf_1', 'Route audit', 5, { kind: 'run', sessionId: null, cause: { code: 'agents', count: 14, of: 40 } }),
      row('ses_next', 'Release notes', 3, { state: 'planned', cause: { code: 'notStarted' } }),
    ] },
    finished: { total: 23, more: true, items: [row('ses_old', 'Copy button in tables', 130, { state: 'submitted' }), row('ses_drop', 'Second sidebar', 900, { state: 'dropped' })] },
  },
};

const fetch = window.fetch.bind(window);
window.fetch = async (target, init) => {
  const url = new URL(target instanceof Request ? target.url : String(target), location.href);
  if (url.pathname === '/api/openchamber/control') {
    const { action, input } = await new Request(target, init).json();
    if (action === 'lead.boardView') return Response.json({ ...board, sessionId: input.sessionId });
    const squad = squads.find(item => item.pool.poolId === input.poolId);
    if (action !== 'lead.poolDetails' || !squad || ![squad.queue.sessionId, 'ses_other_lead'].includes(input.sessionId)) return Response.json({}, {status: 404});
    const { queue, details, messages } = squad;
    if (input.messages) return Response.json({ sessionId: input.sessionId, poolId: queue.poolId, revision: queue.revision, messages });
    if (input.artifactId) {
      const task = details[input.key];
      const files = task.history?.flatMap(entry => entry.updates?.flatMap(update => update.artifacts ?? []) ?? []) ?? [];
      const file = [...task.artifacts ?? [], ...files].find(item => item.id === input.artifactId);
      if (!file) return Response.json({}, {status: 404});
      const canvas = document.createElement('canvas');
      canvas.width = 280;
      canvas.height = 64;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#f2f2f2';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#111';
      ctx.font = '16px sans-serif';
      ctx.fillText(file.label, 16, 36);
      return Response.json({ ...file, base64: file.mime === 'image/png' ? canvas.toDataURL().split(',')[1] : btoa(file.label) });
    }
    const selected = details[input.key ?? input.selectedKey];
    const detail = selected && { ...selected, sessionId: input.sessionId };
    return Response.json(input.key ? detail : { ...queue, sessionId: input.sessionId, details: detail });
  }
  if (url.pathname === '/auth/url-token') return Response.json({ token: 'fixture', expiresAt: now + 3_600_000 });
  if (url.pathname === '/api/fs/home') return Response.json({ home: '/fixture' });
  if (url.pathname.startsWith('/api/')) return Response.json({});
  return fetch(target, init);
};

// The page opens its event stream outside fetch. An idle one is enough here.
Object.defineProperty(window, 'EventSource', { value: class extends EventTarget { readyState = 1; close() {} } });
