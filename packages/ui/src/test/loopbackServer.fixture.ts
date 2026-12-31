import { createServer } from 'node:http';

export type LoopbackRequest = { method: string; path: string; contentType: string | null; body: string };

/** A real HTTP server on this machine that `fetch` can reach. An answer of null drops the connection. */
export const startLoopbackServer = async (answer: (request: LoopbackRequest) => Response | null | Promise<Response | null>) => {
  const server = createServer(async (request, response) => {
    const chunks: Uint8Array[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const reply = await answer({
      method: request.method ?? '',
      path: new URL(request.url ?? '/', 'http://loopback').pathname,
      contentType: request.headers['content-type'] ?? null,
      body: Buffer.concat(chunks).toString(),
    });
    if (!reply) {
      request.socket.destroy();
      return;
    }
    response.writeHead(reply.status, Object.fromEntries(reply.headers));
    response.end(await reply.text());
  });
  await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done); });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('The loopback server has no port');
  const origin = `http://127.0.0.1:${address.port}`;
  const realFetch = globalThis.fetch;
  return {
    /** Every request goes to this server, whatever host it names, so nothing can leave the test. */
    fetch: Object.assign((input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input), origin);
      return realFetch(`${origin}${url.pathname}${url.search}`, init);
    }, realFetch),
    stop: () => new Promise<void>((done) => {
      server.close(() => done());
      server.closeAllConnections();
    }),
  };
};
