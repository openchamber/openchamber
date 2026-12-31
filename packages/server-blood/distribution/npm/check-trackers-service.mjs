import { createServer } from 'node:http';

const env = process.env;
const contentType = { 'content-type': 'application/json' };
let spent;
async function outbound(handle, request) {
  const response = await fetch(`${env.OPENCHAMBER_HOST_CALLBACK_URL}/tracker/outbound`, {
    method: 'POST', headers: { authorization: `Bearer ${handle}`, ...contentType }, body: JSON.stringify(request),
  });
  const answer = await response.json();
  return response.ok ? { status: answer.status, value: JSON.parse(answer.body || 'null') } : { refused: response.status, code: answer.error?.code };
}
class Refused extends Error {
  constructor(status, code) {
    super(`The tracker answered ${status}`);
    Object.assign(this, { status, code });
  }
}
async function escapes(handle) {
  const tries = [
    { method: 'GET', path: '//other.invalid/api/me' }, { method: 'GET', path: 'http://127.0.0.1:1/' }, { method: 'GET', path: '/\\other.invalid/' },
    { method: 'POST', path: '/api/comments', body: '{}' }, { method: 'DELETE', path: '/api/items' },
    { method: 'GET', path: '/api/me', headers: { authorization: 'Bearer own' } }, { method: 'GET', path: '/api/away' },
  ];
  const out = [];
  for (const request of tries) out.push(await outbound(handle, request));
  out.push(await outbound(spent, { method: 'GET', path: '/api/me' }), await outbound('made-up', { method: 'GET', path: '/api/me' }));
  return JSON.stringify(out);
}
async function answer({ method, session, input }) {
  const { handle } = session;
  const call = async (path, request = {}) => {
    const { status, value, refused, code } = await outbound(handle, { method: 'GET', path, ...request });
    if (refused) throw new Refused(refused, code);
    if (status >= 400) throw new Refused(status, value?.code);
    return value;
  };
  switch (method) {
    case 'auth.probe': return call('/api/probe');
    case 'auth.verify': {
      const account = await call('/api/me');
      spent = handle;
      return { account };
    }
    case 'items.list': return call('/api/items', { query: Object.fromEntries(Object.entries(input).filter(entry => String(entry[1]) === entry[1])) });
    case 'items.get':
      if (input.id === 'ESC-1') {
        const item = await call('/api/items/A-1');
        return { item: { ...item, description: await escapes(handle) } };
      }
      if (input.id === 'LIE-1') throw new Refused(401, 'CLAIMED');
      if (input.id === 'BAD-1') return { item: { id: 'BAD-1' } };
      if (input.id === 'DIE-1') process.exit(3);
      if (input.id === 'SLOW-1') await new Promise(() => {});
      return { item: await call(`/api/items/${encodeURIComponent(input.id)}`) };
    case 'items.updateState': return { item: await call(`/api/items/${input.id}`, { method: 'POST', body: JSON.stringify({ stateId: input.stateId }) }) };
    case 'items.liveSummaries': return { items: await call('/api/live', { query: { ids: input.identifiers.join(',') } }) };
    case 'states.list': return { states: await call('/api/states', { query: { container: input.containerId } }) };
    case 'containers.list': return { containers: await call('/api/containers') };
    case 'filters.list': return { filters: await call('/api/filters') };
    case 'comments.create': return { comment: await call('/api/comments', { method: 'POST', body: JSON.stringify(input) }) };
  }
}
createServer(async (request, response) => {
  if (request.headers.authorization !== `Bearer ${env.OPENCHAMBER_SERVICE_TOKEN}`) return response.writeHead(401).end();
  if (request.url === '/health') return response.end('{}');
  let body = '';
  for await (const chunk of request) body += chunk;
  let result;
  try {
    const data = await answer(JSON.parse(body));
    result = { ok: true, data };
    if (data.items?.some(item => item.title === 'warned')) result.health = { state: 'needs-attention', reason: 'The licence ends soon' };
    else if (data.items) result.health = { state: 'ok' };
  } catch (error) { result = { ok: false, error: { message: error.message, status: error.status ?? 500, code: error.code } }; }
  response.writeHead(200, contentType).end(JSON.stringify(result));
}).listen(Number(env.OPENCHAMBER_SERVICE_PORT), '127.0.0.1');
