import type { Request, Response } from '../shared/http-contracts.js';

const hubRequests = new WeakMap<object, string | null>();
const ownOriginClients = new WeakSet<Response>();

export const OWN_ORIGIN = 'own';

export const markHubRequest = (req: Request, hubServerId: string | null) => {
  hubRequests.set(req, hubServerId);
};

export const hubServerIdOfRequest = (req: Request) => hubRequests.get(req) ?? null;

export const isHubRequest = (req: Request) => hubRequests.has(req);

type OriginRequest = object & { url?: string | undefined; originalUrl?: string | undefined };

const asksOwnOrigin = (req: OriginRequest) => {
  try {
    return new URL(req.originalUrl || req.url || '/', 'http://localhost').searchParams.get('origin') === OWN_ORIGIN;
  } catch {
    return false;
  }
};

export const isOwnOriginRequest = (req: OriginRequest) => hubRequests.has(req) || asksOwnOrigin(req);

export const markOwnOriginClient = (res: Response) => {
  ownOriginClients.add(res);
};

export const isOwnOriginClient = <Client>(client: Client) => ownOriginClients.has(Object(client));

export const withoutOwnOriginQuery = (requestUrl: string) => {
  const queryAt = requestUrl.indexOf('?');
  if (queryAt === -1) return requestUrl;
  const params = new URLSearchParams(requestUrl.slice(queryAt + 1));
  if (params.get('origin') !== OWN_ORIGIN) return requestUrl;
  params.delete('origin');
  const query = params.toString();
  return query ? `${requestUrl.slice(0, queryAt)}?${query}` : requestUrl.slice(0, queryAt);
};
