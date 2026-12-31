import { createNativeHost } from '../host/controller.mjs';
import { timingSafeEqual } from 'node:crypto';
import { createControl } from './control.mjs';

const loopback = '127.0.0.1';

function listen(port, controller, token, config) {
  const expected = Buffer.from(`Bearer ${token}`);
  const upstream = `http://${loopback}:${controller.getPort()}`;
  const control = createControl(config, upstream, token);
  const reject = status => Response.json({ error: 'Request refused' }, { status });
  return Bun.serve({
    hostname: loopback, port, development: false, maxRequestBodySize: 1048576, idleTimeout: 0,
    async fetch(request, server) {
      const { pathname, search } = new URL(request.url);
      const headers = request.headers;
      if (headers.get('host') !== `${loopback}:${server.port}` || search ||
          headers.has('origin') || headers.has('cookie') || headers.has('sec-fetch-site')) return reject(403);
      const options = { redirect: 'error', signal: request.signal };
      if (request.method === 'GET') {
        if (pathname === '/api/system/info') return Response.json({ runtime: 'web', pid: process.pid });
        if (pathname === '/health') return fetch(`${upstream}/health`, options);
      }
      if (request.method !== 'POST' || pathname !== '/api/openchamber/control') return reject(404);
      const actual = Buffer.from(headers.get('authorization') ?? '');
      if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return reject(401);
      if (headers.get('content-type') !== 'application/json') return reject(415);
      return control(request);
    },
    error: () => reject(503),
  });
}

export function createCliServer(config) {
  const host = createNativeHost({ ...config, ipc: {} });
  return async function startWebUiServer(options) {
    if (!options.apiOnly || options.attachSignals !== false || options.exitOnShutdown !== false ||
        options.host !== loopback || !Number.isInteger(options.port) || options.port < 0 || options.port > 65535 ||
        typeof config.desktopClientToken !== 'string' || config.desktopClientToken.length < 32 ||
        typeof config.authorize !== 'function' || typeof config.pending !== 'function' ||
        !config.client?.startsWith('/') || !config.project) {
      throw new Error('Expected an API-only foreground CLI');
    }
    const { onReady, ...native } = options;
    const controller = await host.startWebUiServer({ ...native, port: 0, desktopClientToken: config.desktopClientToken });
    let server;
    controller.closed.then(({ stopping }) => {
      server?.stop(true);
      if (!stopping) process.exitCode = 1;
    });
    try {
      server = listen(options.port, controller, config.desktopClientToken, config);
      const port = server.port;
      await onReady?.({ pid: process.pid, port });
      return { ...controller, getPort: () => port, stop: async opts => {
        server.stop(true);
        return controller.stop(opts);
      } };
    } catch (error) {
      server?.stop(true);
      await controller.stop();
      throw error;
    }
  };
}

export async function serveDaemon(start, ipc = process) {
  const [portFlag, port, hostFlag, host, apiFlag, ...extra] = process.argv.slice(2);
  if (portFlag !== '--port' || !/^\d+$/.test(port) || hostFlag !== '--host' || host !== loopback ||
      apiFlag !== '--api-only' || extra.length || !ipc.connected || typeof ipc.send !== 'function' ||
      process.env.OPENCHAMBER_UI_PASSWORD || process.env.OPENCHAMBER_UI_PASSWORD_FILE !== undefined) {
    throw new Error('Unsupported private daemon options');
  }
  const signal = new AbortController();
  const shutdown = () => signal.abort();
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
  try {
    const controller = await start({ host, port: Number(port), apiOnly: true, attachSignals: false,
      exitOnShutdown: false, signal: signal.signal });
    try {
      await new Promise((resolve, reject) => {
        ipc.send({ type: 'openchamber:ready', port: controller.getPort(), unauthenticatedLan: false },
          error => error ? reject(error) : resolve());
      });
      await controller.closed;
    } finally {
      await controller.stop({ exitProcess: false });
    }
  } finally {
    process.off('SIGTERM', shutdown);
    process.off('SIGINT', shutdown);
  }
}
