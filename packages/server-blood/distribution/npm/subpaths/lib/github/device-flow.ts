import { binding } from '../../native.js';
type API = typeof import('../../../contracts/lib/github/device-flow.js');
type Grant = Awaited<ReturnType<API['startDeviceFlow']>>;
const decode = binding<(response: Response, body: unknown, grant: boolean) => Grant>('ghc.device');

async function post(options: { fetch?: typeof fetch; timeoutMs?: number }, path: string, fields: Record<string, string>, grant: boolean) {
  const { fetch: send = fetch, timeoutMs = 10000 } = options;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(fields)) if (value != null) params.set(key, value);
  const response = await send(`https://github.com/login/${path}`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: params.toString(),
  });
  return decode(response, await response.json().catch(() => null), grant);
}
export const startDeviceFlow: API['startDeviceFlow'] = async options => post(options, 'device/code', {
  client_id: options.clientId, scope: options.scope,
}, true);
export const exchangeDeviceCode: API['exchangeDeviceCode'] = async options => post(options, 'oauth/access_token', {
  client_id: options.clientId, device_code: options.deviceCode, grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
}, false);
