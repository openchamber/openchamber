import { squads } from './squadFixtures';

const fetch = window.fetch.bind(window);
window.fetch = async (target, init) => {
  const url = new URL(target instanceof Request ? target.url : String(target), location.href);
  if (url.pathname === '/api/openchamber/control') {
    const { action, input } = await new Request(target, init).json();
    if (action === 'lead.overview' && input.directionId === 'Pages') {
      return Response.json({ direction: {
        id: 'Pages', title: 'Pages', state: 'closed', goal: 'Check Pages', line: 'Pages verified.',
        closedAt: 1760000000000, updatedAt: 1760000000000, decisions: [], sessions: [], evidence: [], results: [],
        pools: squads.filter(item => item.pool.poolId.includes('pages')).map(item => item.pool),
        stats: { agents: 0, activeAgents: 0, activeMs: 0, tokens: 0, cost: 0,
          coverage: { agents: 'complete', activeAgents: 'complete', activeMs: 'complete', tokens: 'complete', cost: 'complete' } },
      } });
    }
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
  if (url.pathname === '/api/fs/home') return Response.json({ home: '/fixture' });
  if (url.pathname.startsWith('/api/')) return Response.json({});
  return fetch(target, init);
};
