import { binding } from '../../native.js';
import type { RequestAccount, rememberRequestClient as Remember, answerPendingAccountAccess as Answer } from '../../../contracts/lib/client-auth/client-connections.js';

type Close = () => void;
type Devices = ReadonlySet<string>;
const keys = binding<(client?: string, account?: RequestAccount) => string[]>('account.connectionKeys');
const shouldClose = binding<(key: string, id: string, epoch: number, live?: Devices) => boolean>('account.closeConnection');

export function createClientConnections() {
  const clients = new Map<string, Set<Close>>();
  function track(id: string, close: Close) {
    const listeners = clients.get(id) ?? new Set<Close>();
    listeners.add(close);
    clients.set(id, listeners);
    return () => {
      const current = clients.get(id);
      current?.delete(close);
      if (current?.size === 0) clients.delete(id);
    };
  }
  function closeClient(id: string) {
    const listeners = clients.get(id);
    if (!listeners) return 0;
    clients.delete(id);
    for (const close of listeners) {
      try { close(); } catch { continue; }
    }
    return listeners.size;
  }
  function closeMatching(id: string, epoch: number, live?: Devices) {
    let count = 0;
    for (const key of [...clients.keys()]) {
      if (shouldClose(key, id, epoch, live)) count += closeClient(key);
    }
    return count;
  }
  return {
    track, closeClient,
    closeAccount: (id: string, belowEpoch = Infinity) => closeMatching(id, belowEpoch),
    closeBrowsersExcept: (id: string, live: Devices) => closeMatching(id, Infinity, live),
  };
}

export const clientConnections = createClientConnections();
type ConnectionRequest = Parameters<typeof Remember>[0];
type PendingRequest = Parameters<typeof Answer>[0];
const clients = new WeakMap<ConnectionRequest, string>();
const accounts = new WeakMap<ConnectionRequest, RequestAccount>();
const pending = new WeakSet<PendingRequest>();

export function rememberRequestClient(request: ConnectionRequest, token?: string | null) {
  const prefix = 'client:';
  if (token?.startsWith(prefix) && token.length > prefix.length) clients.set(request, token.slice(prefix.length));
}

export function rememberRequestAccount(request: ConnectionRequest, { accountId, accessEpoch, browserDeviceId }: RequestAccount) {
  accounts.set(request, { accountId, accessEpoch, ...(browserDeviceId ? { browserDeviceId } : {}) });
}

export const requestAccountOf = (request: ConnectionRequest) => accounts.get(request) ?? null;
export function markAccountAccessPending(request: PendingRequest) { pending.add(request); }
export function answerPendingAccountAccess(request: PendingRequest, response: Parameters<typeof Answer>[1]) {
  if (!pending.has(request)) return false;
  response.setHeader('Retry-After', '2');
  response.status(503).json({ error: 'not_ready', code: 'account_access_loading', retryable: true });
  return true;
}

export function trackRequestClientConnection(request: ConnectionRequest, close: Close, connections = clientConnections) {
  const releases = keys(clients.get(request), accounts.get(request)).map(key => connections.track(key, close));
  return () => { for (const release of releases) release(); };
}
