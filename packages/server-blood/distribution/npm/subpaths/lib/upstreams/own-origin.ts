import { URL, URLSearchParams } from 'node:url';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/upstreams/own-origin.js';
export type { HubCandidate } from '../../../contracts/lib/upstreams/own-origin.js';

const strip = binding<(url: string, params: typeof URLSearchParams) => string>('own.strip');
const wants = binding<(own: boolean, identify: typeof identifier, req: API.HubCandidate, reject: () => false) => Promise<boolean>>('own.wants');
const clients = new WeakSet<object>();
const hubs = new WeakMap<object, string | null>();
let identifier: Parameters<typeof API.setHubIdentifier>[0] = null;
export const OWN_ORIGIN = 'own';
export const setHubIdentifier: typeof API.setHubIdentifier = fn => { identifier = fn; };
export const markHubRequest: typeof API.markHubRequest = (req, id) => { hubs.set(req, id); };
export const isHubRequest: typeof API.isHubRequest = req => hubs.has(req);
export const hubServerIdOfRequest: typeof API.hubServerIdOfRequest = req => hubs.get(req) ?? null;
export const markOwnOriginClient: typeof API.markOwnOriginClient = res => { clients.add(res); };
export const isOwnOriginClient: typeof API.isOwnOriginClient = client => clients.has(Object(client));
export const withoutOwnOriginQuery: typeof API.withoutOwnOriginQuery = url => strip(url, URLSearchParams);
export const isOwnOriginRequest: typeof API.isOwnOriginRequest = req => {
  if (hubs.has(req)) return true;
  try {
    const url = new URL(req.originalUrl || req.url || '/', 'http://localhost');
    return url.searchParams.get('origin') === OWN_ORIGIN;
  } catch {
    return false;
  }
};
export const wantsOwnState: typeof API.wantsOwnState = async req =>
  wants(isOwnOriginRequest(req), identifier, req, () => false);
