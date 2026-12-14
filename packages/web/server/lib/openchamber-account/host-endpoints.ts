import type { HostEndpoints } from './machine.js';
import type { SignedRelayRoute } from './api-client.js';
import { resolveBasePath, withBasePath } from '../shared/base-path.js';

export const ACCOUNT_LOGIN_CALLBACK_PATH = '/auth/account/callback';
const MAX_CALLBACKS = 8;

const originOf = (value: string | null | undefined) => {
  if (!value) return null;
  const parsed = URL.parse(value);
  if (!parsed || (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')) return null;
  return parsed.origin;
};

export const createHostEndpoints = ({ lanUrls, tunnelUrl, publicOrigin, localPort, relay, signLan }: {
  lanUrls: () => string[];
  tunnelUrl: () => string | null;
  publicOrigin: () => Promise<string | null>;
  localPort: () => number;
  relay: () => Promise<{ connected: boolean; route: SignedRelayRoute | null }>;
  signLan: (url: string) => Promise<string | null>;
}) => async (): Promise<HostEndpoints> => {
  const lanOrigins = lanUrls().map(originOf).filter((value) => value !== null);
  const lan = lanOrigins[0] ?? null;
  const tunnel = originOf(tunnelUrl());
  const relayState = await relay().catch(() => ({ connected: false, route: null }));
  const origins = [await publicOrigin().catch(() => null), tunnel, `http://localhost:${localPort()}`, `http://127.0.0.1:${localPort()}`, ...lanOrigins]
    .map(originOf)
    .filter((value): value is string => value !== null);
  const callbackPath = withBasePath(resolveBasePath(process.env), ACCOUNT_LOGIN_CALLBACK_PATH);
  const endpoints: HostEndpoints = {
    relay: relayState.connected,
    loginCallbacks: [...new Set(origins)].slice(0, MAX_CALLBACKS).map((origin) => `${origin}${callbackPath}`),
  };
  if (lan) endpoints.lanUrl = lan;
  const lanSig = lan ? await signLan(lan).catch(() => null) : null;
  if (lanSig) endpoints.lanSig = lanSig;
  if (tunnel) endpoints.tunnelUrl = tunnel;
  if (relayState.route) endpoints.relayRoute = relayState.route;
  return endpoints;
};
