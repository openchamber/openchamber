import net from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { binding } from '../../native.js';
import { readOpenCodeInfo, isSupportedOpenCodeVersion } from './compatibility.js';
import type * as API from '../../../contracts/lib/opencode/network-runtime.js';
export type * from '../../../contracts/lib/opencode/network-runtime.js';

const connectHost = binding<(host: string | undefined, url: boolean) => string>('core.connectHost');
const normalizeApiPrefix = binding<(prefix?: string | null) => string>('core.apiPrefix');
export const resolveManagedOpenCodePort: typeof API.resolveManagedOpenCodePort = async (requested, hostname = '127.0.0.1') => {
  if (Number.isFinite(requested) && requested > 0) return requested;
  return new Promise<number>((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, hostname, () => {
      const address = server.address();
      server.close(() => {
        server.off('error', reject);
        if (address instanceof Object && address.port > 0) resolve(address.port);
        else reject(new Error('Failed to allocate OpenCode port'));
      });
    });
  });
};
function released(port: number, host: string) {
  return new Promise<boolean>(resolve => {
    const socket = net.connect({ port, host });
    function finish(value: boolean) {
      socket.removeAllListeners();
      socket.destroy();
      resolve(value);
    }
    socket.once('connect', () => finish(false));
    socket.once('error', (error: NodeJS.ErrnoException) => finish(error.code === 'ECONNREFUSED' || error.code === 'EHOSTUNREACH'));
    socket.setTimeout(500, () => finish(true));
  });
}
export const waitForManagedPortRelease: typeof API.waitForManagedPortRelease = async (port, timeout, hostname) => {
  if (!port) return true;
  const deadline = Date.now() + timeout;
  const host = connectHost(hostname, false);
  while (!await released(port, host)) {
    if (Date.now() >= deadline) return false;
    await sleep(150);
  }
  return true;
};
export const createOpenCodeNetworkRuntime: typeof API.createOpenCodeNetworkRuntime = ({ state, configuredOpenCodeHostname, getOpenCodeAuthHeaders }) => ({
  normalizeApiPrefix,
  buildOpenCodeUrl(path, prefix) {
    if (!state.openCodePort) throw new Error('OpenCode port is not available');
    const base = state.openCodeBaseUrl ?? `http://${connectHost(configuredOpenCodeHostname, true)}:${state.openCodePort}`;
    return base + normalizeApiPrefix(prefix) + (path.startsWith('/') ? path : `/${path}`);
  },
  async waitForReady(url, timeout = 10000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      try {
        const response = await fetch(url.replace(/\/+$/, '') + '/api/info', {
          headers: { Accept: 'application/json', ...getOpenCodeAuthHeaders() }, signal: controller.signal,
        });
        clearTimeout(timer);
        const info = await readOpenCodeInfo(response);
        if (info && isSupportedOpenCodeVersion(info.version)) return true;
      } catch {
        await sleep(100);
        continue;
      } finally { clearTimeout(timer); }
      await sleep(100);
    }
    return false;
  },
});
