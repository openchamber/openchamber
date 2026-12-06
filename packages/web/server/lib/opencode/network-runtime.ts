import { readOpenCodeInfo, isSupportedOpenCodeVersion } from './compatibility.js';
import net from 'node:net';
import type { OpenCodeLifecycleState } from './lifecycle.js';
import { isString } from '../shared/object-guards.js';

export const resolveManagedOpenCodePort = async (requestedPort: number, hostname = '127.0.0.1') => {
  if (Number.isFinite(requestedPort) && requestedPort > 0) return requestedPort;

  return new Promise<number>((resolve, reject) => {
    const server = net.createServer();
    const cleanup = () => {
      server.removeAllListeners('error');
      server.removeAllListeners('listening');
    };
    server.once('error', (error) => {
      cleanup();
      reject(error);
    });
    server.once('listening', () => {
      const address = server.address();
      const port = address && !isString(address) ? address.port : 0;
      server.close(() => {
        cleanup();
        if (port > 0) {
          resolve(port);
          return;
        }
        reject(new Error('Failed to allocate OpenCode port'));
      });
    });
    server.listen(0, hostname);
  });
};

export const waitForManagedPortRelease = (port: number | null, timeoutMs: number, hostname: string) => {
  if (!port) return Promise.resolve(true);
  const host = !hostname || hostname === '0.0.0.0' || hostname === '::' || hostname === '[::]' ? '127.0.0.1' : hostname;
  const deadline = Date.now() + timeoutMs;
  return new Promise<boolean>((resolve) => {
    const attempt = () => {
      const socket = net.connect({ port, host });
      let settled = false;
      const finish = (released: boolean) => {
        if (settled) return;
        settled = true;
        socket.removeAllListeners();
        socket.destroy();
        if (released || Date.now() >= deadline) resolve(released);
        else setTimeout(attempt, 150);
      };
      socket.once('connect', () => finish(false));
      socket.once('timeout', () => finish(true));
      socket.once('error', (error: NodeJS.ErrnoException) => finish(error.code === 'ECONNREFUSED' || error.code === 'EHOSTUNREACH'));
      socket.setTimeout(500);
    };
    attempt();
  });
};

export interface OpenCodeNetworkDependencies {
  state: Pick<OpenCodeLifecycleState, 'openCodePort' | 'openCodeBaseUrl' | 'openCodeApiPrefix' | 'openCodeApiPrefixDetected' | 'openCodeApiDetectionTimer'>;
  getOpenCodeAuthHeaders: () => Record<string, string>;
  configuredOpenCodeHostname?: string | undefined;
}

export const createOpenCodeNetworkRuntime = (deps: OpenCodeNetworkDependencies) => {
  const {
    state,
    getOpenCodeAuthHeaders,
    configuredOpenCodeHostname = '127.0.0.1',
  } = deps;

  const resolveConnectHostname = () => {
    const raw = configuredOpenCodeHostname.trim();
    const hostname = raw || '127.0.0.1';
    if (hostname === '0.0.0.0' || hostname === '::' || hostname === '[::]') {
      return '127.0.0.1';
    }
    if (hostname.startsWith('[') && hostname.endsWith(']')) {
      return hostname;
    }
    return hostname.includes(':') ? `[${hostname}]` : hostname;
  };

  const normalizeApiPrefix = (prefix?: string | null): string => {
    if (!prefix) {
      return '';
    }

    if (prefix.includes('://')) {
      try {
        const parsed = new URL(prefix);
        return normalizeApiPrefix(parsed.pathname);
      } catch {
        return '';
      }
    }

    const trimmed = prefix.trim();
    if (!trimmed || trimmed === '/') {
      return '';
    }
    const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    return withLeading.endsWith('/') ? withLeading.slice(0, -1) : withLeading;
  };

  const waitForReady = async (url: string, timeoutMs = 10000) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      let timeout: ReturnType<typeof setTimeout> | null = null;
      try {
        const controller = new AbortController();
        timeout = setTimeout(() => controller.abort(), 3000);
        const response = await fetch(`${url.replace(/\/+$/, '')}/api/info`, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            ...getOpenCodeAuthHeaders(),
          },
          signal: controller.signal,
        });
        clearTimeout(timeout);
        timeout = null;

        const info = await readOpenCodeInfo(response);
        if (info && isSupportedOpenCodeVersion(info.version)) return true;
      } catch (error) {
        void error;
      } finally {
        if (timeout) {
          clearTimeout(timeout);
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return false;
  };

  const setDetectedOpenCodeApiPrefix = () => {
    state.openCodeApiPrefix = '';
    state.openCodeApiPrefixDetected = true;
    if (state.openCodeApiDetectionTimer) {
      clearTimeout(state.openCodeApiDetectionTimer);
      state.openCodeApiDetectionTimer = null;
    }
  };

  const buildOpenCodeUrl = (path: string, prefixOverride?: string | null) => {
    if (!state.openCodePort) {
      throw new Error('OpenCode port is not available');
    }
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    const prefix = normalizeApiPrefix(prefixOverride !== undefined ? prefixOverride : '');
    const fullPath = `${prefix}${normalizedPath}`;
    const base = state.openCodeBaseUrl ?? `http://${resolveConnectHostname()}:${state.openCodePort}`;
    return `${base}${fullPath}`;
  };

  const detectOpenCodeApiPrefix = () => {
    state.openCodeApiPrefixDetected = true;
    state.openCodeApiPrefix = '';
    return true;
  };

  const ensureOpenCodeApiPrefix = () => detectOpenCodeApiPrefix();

  const scheduleOpenCodeApiDetection = () => {
    return;
  };

  return {
    waitForReady,
    normalizeApiPrefix,
    setDetectedOpenCodeApiPrefix,
    buildOpenCodeUrl,
    ensureOpenCodeApiPrefix,
    scheduleOpenCodeApiDetection,
  };
};
