import type { IncomingHttpHeaders, IncomingMessage } from 'node:http';

type CloseConnection = () => void;
type ConnectionRequest = Pick<IncomingMessage, 'headers'>;

export type RequestAccount = { accountId: string; accessEpoch: number; browserDeviceId?: string | undefined };

const CLIENT_SESSION_PREFIX = 'client:';
const ACCOUNT_KEY_PREFIX = 'account:';
const BROWSER_KEY_PREFIX = 'browser:';

const accountKey = ({ accountId, accessEpoch }: RequestAccount) => `${ACCOUNT_KEY_PREFIX}${accountId}:${accessEpoch}`;
const browserKey = (accountId: string, browserDeviceId: string) => `${BROWSER_KEY_PREFIX}${accountId}:${browserDeviceId}`;

const connectionKeys = (clientId: string | undefined, account: RequestAccount | undefined) => {
  if (clientId) return [clientId];
  if (!account) return [];
  return account.browserDeviceId ? [accountKey(account), browserKey(account.accountId, account.browserDeviceId)] : [accountKey(account)];
};

export const createClientConnections = () => {
  const connectionsByClient = new Map<string, Set<CloseConnection>>();

  const track = (clientId: string, close: CloseConnection) => {
    let connections = connectionsByClient.get(clientId);
    if (!connections) {
      connections = new Set();
      connectionsByClient.set(clientId, connections);
    }
    connections.add(close);
    return () => {
      const current = connectionsByClient.get(clientId);
      if (!current) return;
      current.delete(close);
      if (current.size === 0) connectionsByClient.delete(clientId);
    };
  };

  const closeClient = (clientId: string) => {
    const connections = connectionsByClient.get(clientId);
    if (!connections) return 0;
    connectionsByClient.delete(clientId);
    for (const close of connections) {
      try {
        close();
      } catch {
        void 0;
      }
    }
    return connections.size;
  };

  const closeAccount = (accountId: string, belowEpoch = Number.POSITIVE_INFINITY) => {
    const prefix = `${ACCOUNT_KEY_PREFIX}${accountId}:`;
    let closed = 0;
    for (const key of [...connectionsByClient.keys()]) {
      if (key.startsWith(prefix) && Number(key.slice(prefix.length)) < belowEpoch) closed += closeClient(key);
    }
    return closed;
  };

  const closeBrowsersExcept = (accountId: string, liveDeviceIds: ReadonlySet<string>) => {
    const prefix = browserKey(accountId, '');
    let closed = 0;
    for (const key of [...connectionsByClient.keys()]) {
      if (key.startsWith(prefix) && !liveDeviceIds.has(key.slice(prefix.length))) closed += closeClient(key);
    }
    return closed;
  };

  return { track, closeClient, closeAccount, closeBrowsersExcept };
};

type ClientConnections = ReturnType<typeof createClientConnections>;

export const clientConnections = createClientConnections();

const requestClientIds = new WeakMap<ConnectionRequest, string>();
const requestAccounts = new WeakMap<ConnectionRequest, RequestAccount>();

export const rememberRequestClient = (req: ConnectionRequest, clientSessionToken: string | null | undefined) => {
  if (!clientSessionToken?.startsWith(CLIENT_SESSION_PREFIX)) return;
  const clientId = clientSessionToken.slice(CLIENT_SESSION_PREFIX.length);
  if (clientId.length > 0) requestClientIds.set(req, clientId);
};

export const rememberRequestAccount = (req: ConnectionRequest, account: RequestAccount) => {
  const remembered: RequestAccount = { accountId: account.accountId, accessEpoch: account.accessEpoch };
  if (account.browserDeviceId) remembered.browserDeviceId = account.browserDeviceId;
  requestAccounts.set(req, remembered);
};

type PendingRequest = { headers?: IncomingHttpHeaders };
type PendingResponse = { setHeader: (name: string, value: string) => void; status: (code: number) => { json: (body: Record<string, string | boolean>) => void } };

const pendingAccess = new WeakSet<PendingRequest>();

export const markAccountAccessPending = (req: PendingRequest) => { pendingAccess.add(req); };

export const answerPendingAccountAccess = (req: PendingRequest, res: PendingResponse): boolean => {
  if (!pendingAccess.has(req)) return false;
  res.setHeader('Retry-After', '2');
  res.status(503).json({ error: 'not_ready', code: 'account_access_loading', retryable: true });
  return true;
};

export const requestAccountOf = (req: ConnectionRequest): RequestAccount | null => requestAccounts.get(req) ?? null;

export const trackRequestClientConnection = (req: ConnectionRequest, close: CloseConnection, connections: ClientConnections = clientConnections) => {
  const untrack = connectionKeys(requestClientIds.get(req), requestAccounts.get(req)).map((key) => connections.track(key, close));
  return () => {
    for (const stop of untrack) stop();
  };
};
