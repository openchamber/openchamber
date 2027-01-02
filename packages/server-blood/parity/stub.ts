// The one stand-in for OpenCode. Every server under test gets its own port, so
// a request in the log always names the server that sent it.
import { createHash } from 'node:crypto';
import { messageAnswer } from './files/messages.ts';

const json = (value: unknown, status = 200, headers?: HeadersInit) => Response.json(value, { status, headers });
const location = { directory: '/p/project', project: { id: 'project', directory: '/p/project' } };
const model = { id: 'alpha', modelID: 'alpha', providerID: 'stub', name: 'Alpha', enabled: true, status: 'active', package: '@ai-sdk/openai-compatible',
  cost: [{ input: 1, output: 2, cache: { read: 0, write: 0 } }], limit: { context: 1000, output: 100 }, settings: { apiKey: 'not-a-key' },
  capabilities: { tools: true, input: ['text'], output: ['text'] }, variants: [{ id: 'high' }], time: { released: 0 } };
const provider = { id: 'stub', name: 'Stub', integrationID: 'stub', activation: 'manual', package: '@ai-sdk/openai-compatible', settings: { apiKey: 'not-a-key' } };
const answers: Record<string, unknown> = {
  '/api/info': { version: '2.7.0', healthy: true, pid: 1 },
  '/api/health': { healthy: true, version: '2.7.0', pid: 1 },
  '/api/location': location,
  '/api/project': [],
  '/api/debug/location': [{ directory: '/p/project' }],
  '/api/config': [{ type: 'directory', path: '/p/project' },
    { type: 'document', path: '/p/project/opencode.json', info: { model: 'stub/alpha', default_agent: 'build', providers: { stub: { name: 'Stub', key: 'not-a-key' } },
      policies: [{ action: 'provider.use', resource: 'stub', effect: 'allow' }] } }],
  '/api/model': { location, data: [model] },
  '/api/model/default': { location, data: model },
  '/api/provider': { location, data: [provider] },
  '/api/provider/stub': { location, data: provider },
};

const SESSION_ANSWERS: Record<string, { status: number; body: unknown }> = {
  '/api/session/ses_parity': { status: 200, body: { id: 'ses_parity', title: 'Parity', location: { directory: '/p/project', project: { id: 'project', directory: '/p/project' } }, time: { created: 1700000000000, updated: 1700000000000 } } },
  '/api/session/ses_other': { status: 200, body: { id: 'ses_other', title: 'Other', location: { directory: '/p/other', project: { id: 'other', directory: '/p/other' } }, time: { created: 1700000000000, updated: 1700000000000 } } },
  '/api/session/ses_gone': { status: 404, body: { error: 'Session not found', sessionID: 'ses_gone' } },
  '/api/session/ses_broken': { status: 500, body: { error: 'Session storage failed', sessionID: 'ses_broken' } },
};

// Prefixes of OpenCode addresses whose writes are echoed instead of a 404.
// Reads already had an answer before this list existed and keep it.
const WRITE_ECHO_PREFIXES = [
  '/api/session/', '/api/experimental/', '/api/integration/', '/api/mcp', '/api/credential', '/api/permission',
  '/api/form', '/api/shell', '/api/vcs', '/api/pty', '/api/fs/find', '/api/project', '/api/plugin', '/api/skill', '/api/reference',
];

const rawTargetOf = (request: Request) => {
  const value = request.url;
  const scheme = value.indexOf('://');
  if (scheme < 0) return value;
  const slash = value.indexOf('/', scheme + 3);
  return slash < 0 ? '/' : value.slice(slash);
};

const sha256Of = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

export type Sent = {
  at: number; method: string; path: string; query: string; body: string;
  headers: Record<string, string>; sha256: string; length: number; cancelled?: boolean;
};

export type Scene = Record<string, { status?: number; body?: unknown; json?: unknown; wait?: number; events?: unknown[]; headers?: Record<string, string>; base64?: string; drop?: boolean } | undefined>;

// `more` answers reads of this stand beside the common ones.
export function startStub(more: Record<string, unknown> = {}) {
  const log: Sent[] = [];
  // Answers of the running scene, "GET /api/credential" to what it says.
  let scene: Scene = {};
  const listeners = new Set<ReadableStreamDefaultController<Uint8Array>>();
  const server = Bun.serve({
    hostname: '127.0.0.1', port: 0, idleTimeout: 0,
    async fetch(request) {
      const url = new URL(request.url);
      const raw = rawTargetOf(request);
      const question = raw.indexOf('?');
      const rawPath = question >= 0 ? raw.slice(0, question) : raw;
      const rawQuery = question >= 0 ? raw.slice(question + 1) : '';
      const bytes = request.method === 'GET' ? new Uint8Array() : new Uint8Array(await request.arrayBuffer().catch(() => new ArrayBuffer(0)));
      const body = request.method === 'GET' ? '' : new TextDecoder().decode(bytes);
      const headers = Object.fromEntries(request.headers.entries());
      const digest = sha256Of(bytes);
      // GET / comes from other servers on this machine that look for dev servers, never from the one under test.
      if (raw !== '/' || request.method !== 'GET') log.push({ at: Date.now(), method: request.method, path: raw, query: rawQuery, body, headers, sha256: digest, length: bytes.length });
      // A stand that needs an OpenCode with a memory answers by itself. Nothing means: as usual.
      const own = typeof more['*'] === 'function' ? (more['*'] as (method: string, path: string, body: string) => Response | undefined)(request.method, rawPath, body) : undefined;
      if (own) return own;

      const special = scene[`${request.method} ${rawPath}`];
      if (special && 'body' in special) return json(special.body, special.status ?? 200);

      let completed = false;
      let cancelLogged = false;
      const recordCancel = () => {
        if (completed || cancelLogged) return;
        cancelLogged = true;
        log.push({ at: Date.now(), method: request.method, path: raw, query: rawQuery, body: '', headers, sha256: sha256Of(new Uint8Array()), length: 0, cancelled: true });
      };
      request.signal.addEventListener('abort', recordCancel);
      const finish = <T extends Response>(response: T): T => {
        completed = true;
        return response;
      };

      let set = scene[`${request.method} ${raw}`] ?? scene[`${request.method} ${rawPath}`];
      // A list answers one request after another.
      if (Array.isArray(set)) set = (set.length > 1 ? set.shift() : set[0]) as Scene[string];
      if (set?.status === 204) return finish(new Response(null, { status: 204 }));
      if (set) { if (set.wait) await Bun.sleep(set.wait);
        if (set.base64 !== undefined) return finish(new Response(Buffer.from(set.base64, 'base64'), { status: set.status ?? 200, headers: { 'content-type': 'application/octet-stream', ...set.headers } })); if (set.events) return finish(new Response(set.events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } })); return finish(json(set.json ?? null, set.status ?? 200)); }

      if (rawPath.startsWith('/api/echo-status/')) {
        const requested = Number(rawPath.slice('/api/echo-status/'.length));
        const status = Number.isInteger(requested) && requested >= 100 && requested <= 599 ? requested : 200;
        const headersOut: Record<string, string> = {
          'content-type': 'application/json; charset=utf-8',
          'set-cookie': 'echo_status=1; Path=/; HttpOnly',
          'www-authenticate': 'Bearer realm="echo"',
          'x-next-cursor': 'next-page-2',
          'location': '/api/echo/next',
        };
        const bodyText = status === 204 || status === 205 || status === 304 ? null : JSON.stringify({ status });
        return finish(new Response(bodyText, { status, headers: headersOut }));
      }

      if (rawPath === '/api/echo-big') {
        const data = Array.from({ length: 20_000 }, (_, i) => ({ id: `msg_${i}`, role: 'assistant', text: `Рядок ${(i * 7919) % 20_011} of a long chat, ${(i * 104_729) % 99_991}` }));
        return Response.json({ data });
      }

      if (rawPath === '/api/echo-stream' || rawPath === '/api/echo-drop') {
        const encoder = new TextEncoder();
        const drop = rawPath === '/api/echo-drop';
        const stream = new ReadableStream<Uint8Array>({
          async start(controller) {
            if (drop) {
              controller.enqueue(encoder.encode('data: drop-piece\n\n'));
              await Bun.sleep(30);
              completed = true;
              try { controller.error(new Error('echo-drop')); } catch { /* connection already gone */ }
              return;
            }
            const pieces = Array.from({ length: 5 }, (_, i) => `data: piece-${i + 1}\n\n`);
            try {
              for (let i = 0; i < pieces.length; i += 1) {
                if (i > 0) await Bun.sleep(100);
                if (completed) return;
                if (request.signal.aborted) { recordCancel(); return; }
                controller.enqueue(encoder.encode(pieces[i] as string));
              }
              completed = true;
              controller.close();
            } catch {
              recordCancel();
            }
          },
          cancel() {
            if (!completed) recordCancel();
          },
        });
        return new Response(stream, { headers: { 'content-type': drop ? 'text/plain; charset=utf-8' : 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' } });
      }

      if (rawPath === '/api/echo-hang') {
        await Bun.sleep(2000);
        if (request.signal.aborted) {
          completed = true;
          return new Response(null, { status: 204 });
        }
        return finish(json({ hung: true }));
      }

      if (rawPath === '/api/echo' || rawPath.startsWith('/api/echo/')) {
        if (request.method === 'HEAD') {
          return finish(new Response(null, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } }));
        }
        return finish(json({ method: request.method, path: rawPath, query: rawQuery, headers, sha256: digest, length: bytes.length }));
      }

      const message = request.method === 'GET' ? messageAnswer(rawPath) : undefined;
      if (message) return finish(json(message.body, message.status));

      if (request.method === 'GET' && Object.hasOwn(SESSION_ANSWERS, rawPath)) {
        const answer = SESSION_ANSWERS[rawPath] as { status: number; body: unknown };
        return finish(json(answer.body, answer.status));
      }

      if (request.headers.get('accept')?.includes('text/event-stream')) {
        let own: ReadableStreamDefaultController<Uint8Array>;
        const connected = new ReadableStream<Uint8Array>({
          start: (controller) => {
            own = controller;
            if (rawPath === '/api/event') listeners.add(controller);
            controller.enqueue(new TextEncoder().encode('data: {"type":"server.connected","data":{}}\n\n'));
          },
          cancel: () => { listeners.delete(own); if (!completed) recordCancel(); },
        });
        return new Response(connected, { headers: { 'content-type': 'text/event-stream' } });
      }

      const answer = more[url.pathname] ?? answers[url.pathname];
      if (answer !== undefined && request.method === 'GET') return finish(json(answer));
      if (request.method === 'GET') return finish(json({ location, data: [] }));

      if (request.method !== 'HEAD' && (rawPath === '/api/session' || WRITE_ECHO_PREFIXES.some((prefix) => rawPath.startsWith(prefix)))) {
        return finish(json({ method: request.method, path: rawPath, query: rawQuery, body }));
      }
      // Letting go of a folder is asked for when a worktree goes away or was repaired.
      if (request.method === 'DELETE' && rawPath === '/api/debug/location') return finish(new Response(null, { status: 204 }));
      return finish(json({ error: 'The stand-in takes no writes' }, 404));
    },
  });
  // A real OpenCode is never silent for long. After twenty quiet seconds a server takes the stream for a dead one.
  const beat = () => { for (const c of listeners) try { c.enqueue(new TextEncoder().encode(': heartbeat\n\n')); } catch { listeners.delete(c); } };
  const send = (events: unknown[]) => { for (const c of listeners) for (const event of events) try { c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`)); } catch { listeners.delete(c); } };
  return { port: server.port, log, scene: (next: Scene) => { scene = next; }, send, beat, stop: () => server.stop(true) };
}
