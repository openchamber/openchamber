import type { HostEndpoints } from './machine.js';
import type { PublicJwk } from './api-client.js';

export const ACCOUNT_LOGIN_CALLBACK_PATH = '/auth/account/callback';
const MAX_CALLBACKS = 8;

const originOf = (value: string | null | undefined) => {
  if (!value) return null;
  const parsed = URL.parse(value);
  if (!parsed || (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')) return null;
  return parsed.origin;
};

export const createHostEndpoints = ({ lanUrls, tunnelUrl, publicOrigin, localPort, relay }: {
  lanUrls: () => string[];
  tunnelUrl: () => string | null;
  publicOrigin: () => Promise<string | null>;
  localPort: () => number;
  relay: () => Promise<{ connected: boolean; route: { relayUrl: string; hostEncPubJwk: PublicJwk } | null }>;
}) => async (): Promise<HostEndpoints> => {
  const lanOrigins = lanUrls().map(originOf).filter((value) => value !== null);
  const lan = lanOrigins[0] ?? null;
  const tunnel = originOf(tunnelUrl());
  const relayState = await relay().catch(() => ({ connected: false, route: null }));
  const origins = [await publicOrigin().catch(() => null), tunnel, `http://localhost:${localPort()}`, `http://127.0.0.1:${localPort()}`, ...lanOrigins]
    .map(originOf)
    .filter((value): value is string => value !== null);
  const endpoints: HostEndpoints = {
    relay: relayState.connected,
    loginCallbacks: [...new Set(origins)].slice(0, MAX_CALLBACKS).map((origin) => `${origin}${ACCOUNT_LOGIN_CALLBACK_PATH}`),
  };
  if (lan) endpoints.lanUrl = lan;
  if (tunnel) endpoints.tunnelUrl = tunnel;
  if (relayState.route) endpoints.relayRoute = relayState.route;
  return endpoints;
};
