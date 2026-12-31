// The one stand-in for OpenCode. Every server under test gets its own port, so
// a request in the log always names the server that sent it.
const json = (value: unknown, status = 200) => Response.json(value, { status });
const location = { directory: '/p/project', project: { id: 'project', directory: '/p/project' } };
const model = { id: 'alpha', modelID: 'alpha', providerID: 'stub', name: 'Alpha', enabled: true, status: 'active', package: '@ai-sdk/openai-compatible',
  cost: [{ input: 1, output: 2, cache: { read: 0, write: 0 } }], limit: { context: 1000, output: 100 }, settings: { apiKey: 'not-a-key' },
  capabilities: { tools: true, input: ['text'], output: ['text'] }, variants: [{ id: 'high' }], time: { released: 0 } };
const provider = { id: 'stub', name: 'Stub', integrationID: 'stub', activation: 'manual', package: '@ai-sdk/openai-compatible', settings: { apiKey: 'not-a-key' } };
const answers: Record<string, unknown> = {
  '/api/info': { version: '2.7.0', healthy: true, pid: 1 },
  '/api/health': { healthy: true, version: '2.7.0', pid: 1 },
  '/api/location': location,
  '/api/config': [{ type: 'directory', path: '/p/project' },
    { type: 'document', path: '/p/project/opencode.json', info: { model: 'stub/alpha', default_agent: 'build', providers: { stub: { name: 'Stub', key: 'not-a-key' } },
      policies: [{ action: 'provider.use', resource: 'stub', effect: 'allow' }] } }],
  '/api/model': { location, data: [model] },
  '/api/model/default': { location, data: model },
  '/api/provider': { location, data: [provider] },
  '/api/provider/stub': { location, data: provider },
};

export type Sent = { at: number; method: string; path: string; body: string };

export function startStub() {
  const log: Sent[] = [];
  const server = Bun.serve({
    hostname: '127.0.0.1', port: 0, idleTimeout: 0,
    async fetch(request) {
      const url = new URL(request.url);
      const body = request.method === 'GET' ? '' : await request.text();
      log.push({ at: Date.now(), method: request.method, path: url.pathname + url.search, body });
      if (request.headers.get('accept')?.includes('text/event-stream')) {
        return new Response(new ReadableStream({ start: (c) => c.enqueue('data: {"type":"server.connected","data":{}}\n\n') }),
          { headers: { 'content-type': 'text/event-stream' } });
      }
      const answer = answers[url.pathname];
      if (answer !== undefined && request.method === 'GET') return json(answer);
      if (request.method === 'GET') return json({ location, data: [] });
      return json({ error: 'The stand-in takes no writes' }, 404);
    },
  });
  return { port: server.port, log, stop: () => server.stop(true) };
}
