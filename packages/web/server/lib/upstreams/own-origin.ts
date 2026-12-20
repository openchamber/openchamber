import type { IncomingHttpHeaders } from 'node:http';

import type { Request, Response } from '../shared/http-contracts.js';

const hubRequests = new WeakMap<object, string | null>();
const ownOriginClients = new WeakSet<Response>();

export const OWN_ORIGIN = 'own';

export type HubCandidate = object & { headers: IncomingHttpHeaders };

let hubIdentifier: ((req: HubCandidate) => Promise<boolean>) | null = null;

export const markHubRequest = (req: HubCandidate, hubServerId: string | null) => {
  hubRequests.set(req, hubServerId);
};

export const setHubIdentifier = (identify: ((req: HubCandidate) => Promise<boolean>) | null) => {
  hubIdentifier = identify;
};

export const hubServerIdOfRequest = (req: Request) => hubRequests.get(req) ?? null;

export const isHubRequest = (req: HubCandidate) => hubRequests.has(req);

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

export const wantsOwnState = async (req: HubCandidate & OriginRequest) => {
  if (isOwnOriginRequest(req)) return true;
  return hubIdentifier === null ? false : hubIdentifier(req).catch(() => false);
};
