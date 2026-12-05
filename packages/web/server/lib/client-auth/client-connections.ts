import type { IncomingMessage } from 'node:http';

type CloseConnection = () => void;
type ConnectionRequest = Pick<IncomingMessage, 'headers'>;

export type RequestAccount = { accountId: string; accessEpoch: number };

const CLIENT_SESSION_PREFIX = 'client:';
const ACCOUNT_KEY_PREFIX = 'account:';

const accountKey = ({ accountId, accessEpoch }: RequestAccount) => `${ACCOUNT_KEY_PREFIX}${accountId}:${accessEpoch}`;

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

  return { track, closeClient, closeAccount };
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
  requestAccounts.set(req, { accountId: account.accountId, accessEpoch: account.accessEpoch });
};

export const requestAccountOf = (req: ConnectionRequest): RequestAccount | null => requestAccounts.get(req) ?? null;

export const trackRequestClientConnection = (req: ConnectionRequest, close: CloseConnection, connections: ClientConnections = clientConnections) => {
  const account = requestAccounts.get(req);
  const key = requestClientIds.get(req) ?? (account ? accountKey(account) : null);
  return key ? connections.track(key, close) : () => {};
};
