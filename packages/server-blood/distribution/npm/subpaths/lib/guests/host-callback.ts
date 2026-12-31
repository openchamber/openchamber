import { createServer, type IncomingMessage, type Server } from 'node:http';
import { binding } from '../../native.js';
import type { HostCallbackRoute } from '../../../contracts/lib/guests/host-callback.js';

type Answer = Awaited<ReturnType<HostCallbackRoute['serve']>>;
const error = binding<(status: number) => Answer>('spaces.callbackError');
const routes = new Map<string, HostCallbackRoute>();
let listener: Promise<{ server: Server; url: string }> | undefined;

export function setHostCallbackRoute(path: string, route: HostCallbackRoute) {
  routes.set(path, route);
  return () => {
    if (routes.get(path) === route) routes.delete(path);
  };
}

async function dispatch(request: IncomingMessage): Promise<Answer> {
  const route = routes.get(new URL(request.url ?? '/', 'http://127.0.0.1').pathname);
  if (!route) return error(404);
  if (request.method !== 'POST') return error(405);
  if (request.headers.origin !== undefined) return error(403);
  const header = request.headers.authorization;
  const bearer = header?.startsWith('Bearer ') && header.slice(7).trim();
  if (!bearer) return error(401);
  const denied = route.refusal(bearer);
  if (denied) return { ...denied, close: true };

  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > 6_200_000) return error(413);
    chunks.push(chunk);
  }
  let body: unknown;
  try { body = JSON.parse(Buffer.concat(chunks, bytes).toString('utf8')); } catch { return error(400); }
  return route.serve({ bearer, body });
}

function open() {
  return new Promise<{ server: Server; url: string }>((resolve, reject) => {
    const server = createServer({ headersTimeout: 30000, requestTimeout: 30000 }, (req, res) => {
      void dispatch(req).catch(() => error(500)).then(({ status, body, close }) => {
        res.writeHead(status, {
          'content-type': 'application/json', 'cache-control': 'no-store', ...(close && { connection: 'close' }),
        });
        res.end(JSON.stringify(body), close ? () => req.destroy() : undefined);
      });
    });
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      server.unref();
      const address = server.address();
      if (!address || typeof address === 'string') return reject(new Error('Callback listener has no TCP address'));
      resolve({ server, url: `http://127.0.0.1:${address.port}` });
    });
  });
}

export async function hostCallbackUrl() {
  listener ??= open().catch(cause => {
    listener = undefined;
    throw cause;
  });
  return (await listener).url;
}

export async function stopHostCallbackListener() {
  const current = listener;
  listener = undefined;
  if (!current) return;
  const active = await current.catch(() => null);
  if (!active) return;
  active.server.closeAllConnections();
  await new Promise<void>(resolve => active.server.close(() => resolve()));
}
