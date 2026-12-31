import { once } from 'node:events';
import { createServer } from 'node:net';
import type { FreePortRouteDependencies } from '../../../contracts/lib/server-frame/free-port-route.js';

export const FREE_PORT_PATH = '/api/system/free-port';

async function reserve() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    return address && typeof address !== 'string' ? address.port : 0;
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}

export function registerFreePortRoute({ app, requireAuth }: FreePortRouteDependencies) {
  app.get(FREE_PORT_PATH, requireAuth, async (_req, res) => {
    try {
      const port = await reserve();
      if (Number.isFinite(port) && port > 0) return res.json({ port });
      return res.status(500).json({ error: 'Failed to allocate port' });
    } catch (cause) {
      return res.status(500).json({ error: cause instanceof Error ? cause.message : 'Failed to allocate port' });
    }
  });
}
