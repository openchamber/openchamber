import { z } from 'zod';
import { binding } from '../../native.js';
import { parseJsonFileText } from '../shared/json-values.js';
import type { AccountApiClient } from '../../../contracts/lib/openchamber-account/api-client.js';
type RequestBody = Parameters<AccountApiClient['heartbeat']>[1] | Parameters<AccountApiClient['relayClaim']>[1]
  | Parameters<AccountApiClient['pushClear']>[1] | { deviceName: string; kind: string; platform: string; appVersion: string; installId?: string }
  | { deviceCode: string } | { instanceId: string } | { grant: string }
  | { code: string; codeVerifier: string; browserDevice?: Parameters<AccountApiClient['redeemLogin']>[3] }
  | { notifications: Parameters<AccountApiClient['pushSend']>[1] };

const optionalText = () => z.string().nullable().catch(null);
const deviceId = () => z.string().min(1).max(80);
const tokenSchema = () => z.string().startsWith('oc_app_');
const access = () => z.enum(['owner', 'shared', 'member', 'viewer']);
const person = { id: z.string(), email: z.string(), name: z.string() };

export const accountSchema = z.object({
  id: deviceId(),
  email: z.string().min(1).max(320),
  emailVerified: z.boolean().catch(false),
  pendingEmail: optionalText(),
  firstName: optionalText(),
  lastName: optionalText(),
  avatarUrl: optionalText(),
  managed: z.object({ orgId: z.string(), orgName: z.string() }).nullable().catch(null),
  createdAt: z.number().catch(0),
});

export const publicJwkSchema = z.object({
  kty: z.literal('EC'), crv: z.literal('P-256'), x: z.string(), y: z.string(),
});

const start = z.object({
  deviceCode: z.string().startsWith('oc_device_'), userCode: z.string().min(4).max(20),
  verificationUri: z.string().url(), verificationUriComplete: z.string().url().optional(),
  expiresIn: z.number().int().positive(), interval: z.number().int().positive().catch(5),
});
const poll = z.object({
  status: z.literal('approved'), token: tokenSchema(), device: z.object({ id: z.string().min(1) }), account: accountSchema,
});
const heartbeat = z.object({
  instance: z.object({ id: z.string().min(1) }), nextHeartbeatSec: z.number().int().positive().catch(300),
  owner: z.object({ accountId: z.string(), accessEpoch: z.number().int() }),
  liveDeviceIds: z.array(z.string()), pushDevicesVersion: optionalText(),
});
const instance = z.object({
  id: z.string().min(1), name: z.string(), online: z.boolean(), lastSeenAt: z.number(),
  version: optionalText(), platform: optionalText(), relayServerId: optionalText(),
  endpoints: z.object({
    lanUrl: z.string().optional(), lanSig: z.string().optional().catch(undefined),
    tunnelUrl: z.string().optional(), relay: z.boolean().optional(),
    relayRoute: z.object({ relayUrl: z.string(), hostEncPubJwk: publicJwkSchema, sig: optionalText() }).optional().catch(undefined),
  }).catch({}),
  deviceId: z.string(), self: z.boolean().catch(false), access: access(),
  owner: z.object({ type: z.enum(['account', 'org']), id: z.string(), name: z.string() }),
});
const device = z.object({
  id: z.string().min(1), name: z.string().nullable(), kind: z.string(), platform: optionalText(),
  model: optionalText(), appVersion: optionalText(), createdAt: z.number(),
  lastSeenAt: z.number().nullable().catch(null), current: z.boolean().catch(false), push: z.boolean().catch(false),
  instance: z.object({ id: z.string() }).nullable().catch(null),
});
const verify = z.object({
  account: z.object(person),
  device: z.object({ id: z.string(), name: z.string().nullable(), kind: z.string(), platform: z.string().nullable() }),
  access: access(),
});
const redeem = z.object({
  account: z.object({ ...person, avatarUrl: optionalText(), accessEpoch: z.number().int() }),
  access: access(), browserDevice: z.object({ id: deviceId(), token: tokenSchema() }).optional(),
});
const targets = z.object({
  version: z.string(),
  devices: z.array(z.object({ deviceId: z.string().min(1), platform: z.enum(['ios', 'android']), sealPublicJwk: publicJwkSchema })),
});
const push = z.object({
  results: z.array(z.object({
    deviceId: z.string(), ok: z.boolean(), status: z.number().nullable().catch(null), reason: z.string().optional(),
  })),
  skipped: z.array(z.string()).catch([]),
});
const responses = {
  start, poll, heartbeat, verify, redeem, targets, push,
  claim: z.object({ relayServerId: z.string() }),
  account: z.object({ account: accountSchema }),
  devices: z.object({ devices: z.array(device) }),
  instances: z.object({ instances: z.array(instance) }),
  grant: z.object({ grant: z.string().startsWith('oc_grant_'), expiresIn: z.number().catch(120) }),
  revoke: null, wake: null,
};
const approval = z.object({ approvalUrl: z.string().url() });
type Operation = keyof typeof responses;
const answer = binding<<T>(operation: Operation, status: number, body: unknown, data: unknown, url?: string) => T>('core.apiAnswer');

export function createAccountApiClient({ baseUrl, fetchImpl, userAgent }: {
  baseUrl: string; fetchImpl: typeof fetch; userAgent: string;
}): AccountApiClient {
  async function request<T>(operation: Operation, path: string, method: string, token?: string, body?: RequestBody): Promise<T | {
    status: 'unreachable'; detail: string;
  }> {
    try {
      const headers = new Headers({ Accept: 'application/json', 'User-Agent': userAgent });
      if (token) headers.set('Authorization', `Bearer ${token}`);
      if (body !== undefined) headers.set('Content-Type', 'application/json');
      const response = await fetchImpl(baseUrl + path, {
        method, headers, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(15000),
      });
      let raw;
      try { raw = parseJsonFileText(await response.text()); } catch { raw = null; }
      const parsed = responses[operation]?.safeParse(raw);
      return answer<T>(operation, response.status, raw, parsed?.data, approval.safeParse(raw).data?.approvalUrl);
    } catch (error) {
      return { status: 'unreachable', detail: error instanceof Error ? error.message : String(error) };
    }
  }
  return {
    startDevice: ({ deviceName, kind, platform, appVersion, installId }) =>
      request('start', '/v1/auth/device/start', 'POST', undefined, { deviceName, kind, platform, appVersion, ...(installId ? { installId } : {}) }),
    pollDevice: deviceCode => request('poll', '/v1/auth/device/token', 'POST', undefined, { deviceCode }),
    getAccount: token => request('account', '/v1/account', 'GET', token),
    heartbeat: (token, body) => request('heartbeat', '/v1/instances/heartbeat', 'POST', token, body),
    relayClaim: (token, body) => request('claim', '/v1/instances/self/relay-claim', 'POST', token, body),
    listInstances: token => request('instances', '/v1/instances', 'GET', token),
    listDevices: token => request('devices', '/v1/devices', 'GET', token),
    createGrant: (token, instanceId) => request('grant', '/v1/connect-grants', 'POST', token, { instanceId }),
    wakeInstance: (token, id) => request('wake', `/v1/instances/${encodeURIComponent(id)}/wake`, 'POST', token),
    verifyGrant: (token, grant) => request('verify', '/v1/connect-grants/verify', 'POST', token, { grant }),
    redeemLogin: (token, code, codeVerifier, browserDevice) =>
      request('redeem', '/v1/instance-logins/redeem', 'POST', token, { code, codeVerifier, ...(browserDevice ? { browserDevice } : {}) }),
    pushDevices: token => request('targets', '/v1/push/devices', 'GET', token),
    pushSend: (token, notifications) => request('push', '/v1/push/account/send', 'POST', token, { notifications }),
    pushClear: (token, clear) => request('push', '/v1/push/account/clear', 'POST', token, clear),
    revokeSelf: token => request('revoke', '/v1/devices/self', 'DELETE', token),
  };
}
