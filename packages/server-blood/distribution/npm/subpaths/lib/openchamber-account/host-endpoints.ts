import type { createHostEndpoints as Host } from '../../../contracts/lib/openchamber-account/host-endpoints.js';
import type { HostEndpoints } from '../../../contracts/lib/openchamber-account/machine.js';

export const ACCOUNT_LOGIN_CALLBACK_PATH = '/auth/account/callback';

function origin(value: string | null) {
  const parsed = value && URL.parse(value);
  return parsed && (parsed.protocol === 'https:' || parsed.protocol === 'http:') ? parsed.origin : null;
}

export const createHostEndpoints: typeof Host = ({ lanUrls, tunnelUrl, publicOrigin, localPort, relay, signLan }) => async () => {
  const local = lanUrls().map(origin).filter(value => value !== null);
  const tunnel = origin(tunnelUrl());
  const state = await relay().catch(() => ({ connected: false, route: null }));
  const urls = [
    await publicOrigin().catch(() => null), tunnel, `http://localhost:${localPort()}`, `http://127.0.0.1:${localPort()}`, ...local,
  ];
  const unique = new Set(urls.map(origin).filter(value => value !== null));
  const result: HostEndpoints = {
    relay: state.connected,
    loginCallbacks: Array.from(unique).slice(0, 8).map(url => url + ACCOUNT_LOGIN_CALLBACK_PATH),
  };
  if (local[0]) {
    result.lanUrl = local[0];
    const signature = await signLan(local[0]).catch(() => null);
    if (signature) result.lanSig = signature;
  }
  if (tunnel) result.tunnelUrl = tunnel;
  if (state.route) result.relayRoute = state.route;
  return result;
};
