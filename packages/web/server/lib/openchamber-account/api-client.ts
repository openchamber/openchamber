import { z } from 'zod';

import { parseJsonFileText, type JsonObject, type JsonValue } from '../shared/json-values.js';

export const accountSchema = z.object({
  id: z.string().min(1).max(80),
  email: z.string().min(1).max(320),
  emailVerified: z.boolean().catch(false),
  pendingEmail: z.string().nullable().catch(null),
  firstName: z.string().nullable().catch(null),
  lastName: z.string().nullable().catch(null),
  avatarUrl: z.string().nullable().catch(null),
  managed: z.object({ orgId: z.string(), orgName: z.string() }).nullable().catch(null),
  createdAt: z.number().catch(0),
});

export type AccountProfile = z.infer<typeof accountSchema>;

const deviceStartSchema = z.object({
  deviceCode: z.string().startsWith('oc_device_'),
  userCode: z.string().min(4).max(20),
  verificationUri: z.string().url(),
  verificationUriComplete: z.string().url().optional(),
  expiresIn: z.number().int().positive(),
  interval: z.number().int().positive().catch(5),
});

export type DeviceStart = z.infer<typeof deviceStartSchema>;

const approvedSchema = z.object({
  status: z.literal('approved'),
  token: z.string().startsWith('oc_app_'),
  device: z.object({ id: z.string().min(1) }),
  account: accountSchema,
});

const errorSchema = z.object({ error: z.string() });
const endedSchema = z.object({ status: z.enum(['denied', 'expired', 'invalid']) });

export const publicJwkSchema = z.object({ kty: z.literal('EC'), crv: z.literal('P-256'), x: z.string(), y: z.string() });

export type PublicJwk = z.infer<typeof publicJwkSchema>;

export type SignedRelayRoute = { relayUrl: string; hostEncPubJwk: PublicJwk; sig: string };

const heartbeatAnswerSchema = z.object({
  instance: z.object({ id: z.string().min(1) }),
  nextHeartbeatSec: z.number().int().positive().catch(300),
  owner: z.object({ accountId: z.string(), accessEpoch: z.number().int() }),
  liveDeviceIds: z.array(z.string()),
  pushDevicesVersion: z.string().nullable().catch(null),
});

export type HeartbeatAnswer = z.infer<typeof heartbeatAnswerSchema>;

export type HeartbeatBody = {
  name: string;
  endpoints: { lanUrl?: string; lanSig?: string; tunnelUrl?: string; relay?: boolean; relayRoute?: SignedRelayRoute; loginCallbacks?: string[] };
  version: string;
  platform: string;
  installId?: string;
};

const instanceSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  online: z.boolean(),
  lastSeenAt: z.number(),
  version: z.string().nullable().catch(null),
  platform: z.string().nullable().catch(null),
  relayServerId: z.string().nullable().catch(null),
  endpoints: z.object({
    lanUrl: z.string().optional(),
    lanSig: z.string().optional().catch(undefined),
    tunnelUrl: z.string().optional(),
    relay: z.boolean().optional(),
    relayRoute: z.object({ relayUrl: z.string(), hostEncPubJwk: publicJwkSchema, sig: z.string().nullable().catch(null) }).optional().catch(undefined),
  }).catch({}),
  deviceId: z.string(),
  self: z.boolean().catch(false),
  access: z.enum(['owner', 'shared', 'member', 'viewer']),
  owner: z.object({ type: z.enum(['account', 'org']), id: z.string(), name: z.string() }),
});

export type AccountInstance = z.infer<typeof instanceSchema>;

const deviceSchema = z.object({
  id: z.string().min(1),
  name: z.string().nullable(),
  kind: z.string(),
  platform: z.string().nullable().catch(null),
  model: z.string().nullable().catch(null),
  appVersion: z.string().nullable().catch(null),
  createdAt: z.number(),
  lastSeenAt: z.number().nullable().catch(null),
  current: z.boolean().catch(false),
  push: z.boolean().catch(false),
  instance: z.object({ id: z.string() }).nullable().catch(null),
});

export type AccountDevice = z.infer<typeof deviceSchema>;

const grantVerifySchema = z.object({
  account: z.object({ id: z.string(), email: z.string(), name: z.string() }),
  device: z.object({ id: z.string(), name: z.string().nullable(), kind: z.string(), platform: z.string().nullable() }),
  access: z.enum(['owner', 'shared', 'member', 'viewer']),
});

export type GrantVerification = z.infer<typeof grantVerifySchema>;

const loginRedeemSchema = z.object({
  account: z.object({ id: z.string(), email: z.string(), name: z.string(), avatarUrl: z.string().nullable().catch(null), accessEpoch: z.number().int() }),
  access: z.enum(['owner', 'shared', 'member', 'viewer']),
  browserDevice: z.object({ id: z.string().min(1).max(80), token: z.string().startsWith('oc_app_') }).optional(),
});

export type BrowserDeviceRequest = { name: string; platform: string };

export type LoginRedemption = z.infer<typeof loginRedeemSchema>;

const pushDeviceSchema = z.object({ deviceId: z.string().min(1), platform: z.enum(['ios', 'android']), sealPublicJwk: publicJwkSchema });

export type AccountPushDevice = z.infer<typeof pushDeviceSchema>;

const pushResultsSchema = z.object({
  results: z.array(z.object({ deviceId: z.string(), ok: z.boolean(), status: z.number().nullable().catch(null), reason: z.string().optional() })),
  skipped: z.array(z.string()).catch([]),
});

export type AccountPushResults = z.infer<typeof pushResultsSchema>;

export type AccountPushNotification = { deviceId: string; sealed: string; collapseId?: string; badge?: number };

export type Rejected = { status: 'rejected'; code: string; httpStatus: number; approvalUrl?: string };

export type DeviceInfo = {
  deviceName: string;
  kind: 'desktop' | 'server' | 'mobile';
  platform: string;
  appVersion: string;
  installId: string | null;
};

export type Unreachable = { status: 'unreachable'; detail: string };
export type NotEnabled = { status: 'not_enabled' };

export type PollResult =
  | { status: 'approved'; token: string; deviceId: string; account: AccountProfile }
  | { status: 'pending' }
  | { status: 'slow_down' }
  | { status: 'denied' | 'expired' | 'invalid' }
  | NotEnabled
  | Unreachable;

export type AccountResult =
  | { status: 'ok'; account: AccountProfile }
  | { status: 'revoked' }
  | NotEnabled
  | Unreachable;

export type RevokeResult = { status: 'revoked' } | NotEnabled | Unreachable;

type ApiAnswer = { status: number; body: JsonValue };

const REQUEST_TIMEOUT_MS = 15_000;

const readBody = async (response: globalThis.Response): Promise<JsonValue> => {
  const text = await response.text().catch(() => '');
  try {
    return parseJsonFileText(text);
  } catch {
    return null;
  }
};

const errorCode = (answer: ApiAnswer) => {
  const parsed = errorSchema.safeParse(answer.body);
  return parsed.success ? parsed.data.error : null;
};

const notEnabled = (answer: ApiAnswer) => answer.status === 404 && errorCode(answer) === 'auth_not_enabled';

const failure = (answer: ApiAnswer): Unreachable => ({ status: 'unreachable', detail: errorCode(answer) ?? `HTTP ${answer.status}` });

const unreachable = (cause: Error): Unreachable => ({ status: 'unreachable', detail: cause.message });

const rejectedOrFailure = (answer: ApiAnswer): Rejected | Unreachable => {
  if (answer.status >= 500 || answer.status === 0) return failure(answer);
  const approval = z.object({ approvalUrl: z.string().url() }).safeParse(answer.body);
  const rejected: Rejected = { status: 'rejected', code: errorCode(answer) ?? `http_${answer.status}`, httpStatus: answer.status };
  if (approval.success) rejected.approvalUrl = approval.data.approvalUrl;
  return rejected;
};


export const createAccountApiClient = ({ baseUrl, fetchImpl, userAgent }: {
  baseUrl: string;
  fetchImpl: typeof fetch;
  userAgent: string;
}) => {
  const request = async (path: string, init: { method: string; token?: string; body?: object }): Promise<ApiAnswer> => {
    const headers = new Headers({ Accept: 'application/json', 'User-Agent': userAgent });
    if (init.token) headers.set('Authorization', `Bearer ${init.token}`);
    if (init.body !== undefined) headers.set('Content-Type', 'application/json');
    const response = await fetchImpl(`${baseUrl}${path}`, {
      method: init.method,
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    return { status: response.status, body: await readBody(response) };
  };

  const attempt = async <Result>(run: () => Promise<Result>): Promise<Result | Unreachable> => {
    try {
      return await run();
    } catch (error) {
      return unreachable(error instanceof Error ? error : new Error(String(error)));
    }
  };

  return {
    startDevice: (device: DeviceInfo) => attempt(async (): Promise<{ status: 'ok'; start: DeviceStart } | NotEnabled | Unreachable> => {
      const body: JsonObject = {
        deviceName: device.deviceName,
        kind: device.kind,
        platform: device.platform,
        appVersion: device.appVersion,
      };
      if (device.installId) body.installId = device.installId;
      const answer = await request('/v1/auth/device/start', { method: 'POST', body });
      if (notEnabled(answer)) return { status: 'not_enabled' };
      const parsed = deviceStartSchema.safeParse(answer.body);
      if (answer.status !== 200 || !parsed.success) return failure(answer);
      return { status: 'ok', start: parsed.data };
    }),

    pollDevice: (deviceCode: string) => attempt(async (): Promise<PollResult> => {
      const answer = await request('/v1/auth/device/token', { method: 'POST', body: { deviceCode } });
      if (notEnabled(answer)) return { status: 'not_enabled' };
      if (answer.status === 200) {
        const parsed = approvedSchema.safeParse(answer.body);
        if (!parsed.success) return failure(answer);
        return { status: 'approved', token: parsed.data.token, deviceId: parsed.data.device.id, account: parsed.data.account };
      }
      if (answer.status === 202) return { status: 'pending' };
      if (answer.status === 429) return { status: 'slow_down' };
      const ended = endedSchema.safeParse(answer.body);
      if (answer.status === 400 && ended.success) return { status: ended.data.status };
      return failure(answer);
    }),

    getAccount: (token: string) => attempt(async (): Promise<AccountResult> => {
      const answer = await request('/v1/account', { method: 'GET', token });
      if (notEnabled(answer)) return { status: 'not_enabled' };
      if (answer.status === 401) return { status: 'revoked' };
      const parsed = z.object({ account: accountSchema }).safeParse(answer.body);
      if (answer.status !== 200 || !parsed.success) return failure(answer);
      return { status: 'ok', account: parsed.data.account };
    }),

    heartbeat: (token: string, body: HeartbeatBody) => attempt(async (): Promise<{ status: 'ok'; answer: HeartbeatAnswer } | { status: 'revoked' } | NotEnabled | Unreachable | Rejected> => {
      const answer = await request('/v1/instances/heartbeat', { method: 'POST', token, body });
      if (notEnabled(answer)) return { status: 'not_enabled' };
      if (answer.status === 401) return { status: 'revoked' };
      const parsed = heartbeatAnswerSchema.safeParse(answer.body);
      if (answer.status === 200 && parsed.success) return { status: 'ok', answer: parsed.data };
      return rejectedOrFailure(answer);
    }),

    relayClaim: (token: string, claim: { publicKeyJwk: PublicJwk; ts: number; sig: string }) => attempt(async (): Promise<{ status: 'ok'; relayServerId: string } | { status: 'claimed_by_other' } | { status: 'revoked' } | NotEnabled | Unreachable | Rejected> => {
      const answer = await request('/v1/instances/self/relay-claim', { method: 'POST', token, body: claim });
      if (notEnabled(answer)) return { status: 'not_enabled' };
      if (answer.status === 409) return { status: 'claimed_by_other' };
      if (answer.status === 401 && errorCode(answer) === 'token_revoked') return { status: 'revoked' };
      const parsed = z.object({ relayServerId: z.string() }).safeParse(answer.body);
      if (answer.status === 200 && parsed.success) return { status: 'ok', relayServerId: parsed.data.relayServerId };
      return rejectedOrFailure(answer);
    }),

    listInstances: (token: string) => attempt(async (): Promise<{ status: 'ok'; instances: AccountInstance[] } | { status: 'revoked' } | NotEnabled | Unreachable | Rejected> => {
      const answer = await request('/v1/instances', { method: 'GET', token });
      if (notEnabled(answer)) return { status: 'not_enabled' };
      if (answer.status === 401) return { status: 'revoked' };
      const parsed = z.object({ instances: z.array(instanceSchema) }).safeParse(answer.body);
      if (answer.status === 200 && parsed.success) return { status: 'ok', instances: parsed.data.instances };
      return rejectedOrFailure(answer);
    }),

    listDevices: (token: string) => attempt(async (): Promise<{ status: 'ok'; devices: AccountDevice[] } | { status: 'revoked' } | NotEnabled | Unreachable | Rejected> => {
      const answer = await request('/v1/devices', { method: 'GET', token });
      if (notEnabled(answer)) return { status: 'not_enabled' };
      if (answer.status === 401) return { status: 'revoked' };
      const parsed = z.object({ devices: z.array(deviceSchema) }).safeParse(answer.body);
      if (answer.status === 200 && parsed.success) return { status: 'ok', devices: parsed.data.devices };
      return rejectedOrFailure(answer);
    }),

    createGrant: (token: string, instanceId: string) => attempt(async (): Promise<{ status: 'ok'; grant: string; expiresIn: number } | { status: 'revoked' } | NotEnabled | Unreachable | Rejected> => {
      const answer = await request('/v1/connect-grants', { method: 'POST', token, body: { instanceId } });
      if (notEnabled(answer)) return { status: 'not_enabled' };
      if (answer.status === 401) return { status: 'revoked' };
      const parsed = z.object({ grant: z.string().startsWith('oc_grant_'), expiresIn: z.number().catch(120) }).safeParse(answer.body);
      if (answer.status === 200 && parsed.success) return { status: 'ok', ...parsed.data };
      return rejectedOrFailure(answer);
    }),

    wakeInstance: (token: string, instanceId: string) => attempt(async (): Promise<{ status: 'ok' } | { status: 'unknown' } | { status: 'rate_limited' } | { status: 'revoked' } | NotEnabled | Unreachable | Rejected> => {
      const answer = await request(`/v1/instances/${encodeURIComponent(instanceId)}/wake`, { method: 'POST', token });
      if (notEnabled(answer)) return { status: 'not_enabled' };
      if (answer.status === 401) return { status: 'revoked' };
      if (answer.status === 202) return { status: 'ok' };
      if (answer.status === 404) return { status: 'unknown' };
      if (answer.status === 429) return { status: 'rate_limited' };
      return rejectedOrFailure(answer);
    }),

    verifyGrant: (token: string, grant: string) => attempt(async (): Promise<{ status: 'ok'; verification: GrantVerification } | { status: 'revoked' } | NotEnabled | Unreachable | Rejected> => {
      const answer = await request('/v1/connect-grants/verify', { method: 'POST', token, body: { grant } });
      if (notEnabled(answer)) return { status: 'not_enabled' };
      if (answer.status === 401 && errorCode(answer) === 'token_revoked') return { status: 'revoked' };
      const parsed = grantVerifySchema.safeParse(answer.body);
      if (answer.status === 200 && parsed.success) return { status: 'ok', verification: parsed.data };
      return rejectedOrFailure(answer);
    }),

    redeemLogin: (token: string, code: string, codeVerifier: string, browserDevice: BrowserDeviceRequest | null) => attempt(async (): Promise<{ status: 'ok'; redemption: LoginRedemption } | { status: 'revoked' } | NotEnabled | Unreachable | Rejected> => {
      const answer = await request('/v1/instance-logins/redeem', { method: 'POST', token, body: browserDevice ? { code, codeVerifier, browserDevice } : { code, codeVerifier } });
      if (notEnabled(answer)) return { status: 'not_enabled' };
      if (answer.status === 401 && errorCode(answer) === 'token_revoked') return { status: 'revoked' };
      const parsed = loginRedeemSchema.safeParse(answer.body);
      if (answer.status === 200 && parsed.success) return { status: 'ok', redemption: parsed.data };
      return rejectedOrFailure(answer);
    }),

    pushDevices: (token: string) => attempt(async (): Promise<{ status: 'ok'; version: string; devices: AccountPushDevice[] } | { status: 'revoked' } | NotEnabled | Unreachable | Rejected> => {
      const answer = await request('/v1/push/devices', { method: 'GET', token });
      if (notEnabled(answer)) return { status: 'not_enabled' };
      if (answer.status === 401) return { status: 'revoked' };
      const parsed = z.object({ version: z.string(), devices: z.array(pushDeviceSchema) }).safeParse(answer.body);
      if (answer.status === 200 && parsed.success) return { status: 'ok', ...parsed.data };
      return rejectedOrFailure(answer);
    }),

    pushSend: (token: string, notifications: AccountPushNotification[]) => attempt(async (): Promise<{ status: 'ok'; results: AccountPushResults } | { status: 'revoked' } | NotEnabled | Unreachable | Rejected> => {
      const answer = await request('/v1/push/account/send', { method: 'POST', token, body: { notifications } });
      if (notEnabled(answer)) return { status: 'not_enabled' };
      if (answer.status === 401) return { status: 'revoked' };
      const parsed = pushResultsSchema.safeParse(answer.body);
      if (answer.status === 200 && parsed.success) return { status: 'ok', results: parsed.data };
      return rejectedOrFailure(answer);
    }),

    pushClear: (token: string, clear: { deviceIds: string[]; tags: string[]; badge?: number }) => attempt(async (): Promise<{ status: 'ok'; results: AccountPushResults } | { status: 'revoked' } | NotEnabled | Unreachable | Rejected> => {
      const answer = await request('/v1/push/account/clear', { method: 'POST', token, body: clear });
      if (notEnabled(answer)) return { status: 'not_enabled' };
      if (answer.status === 401) return { status: 'revoked' };
      const parsed = pushResultsSchema.safeParse(answer.body);
      if (answer.status === 200 && parsed.success) return { status: 'ok', results: parsed.data };
      return rejectedOrFailure(answer);
    }),

    revokeSelf: (token: string) => attempt(async (): Promise<RevokeResult> => {
      const answer = await request('/v1/devices/self', { method: 'DELETE', token });
      if (notEnabled(answer)) return { status: 'not_enabled' };
      if (answer.status === 200 || answer.status === 401) return { status: 'revoked' };
      return failure(answer);
    }),
  };
};

export type AccountApiClient = ReturnType<typeof createAccountApiClient>;
