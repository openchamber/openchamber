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

export const createAccountApiClient = ({ baseUrl, fetchImpl, userAgent }: {
  baseUrl: string;
  fetchImpl: typeof fetch;
  userAgent: string;
}) => {
  const request = async (path: string, init: { method: string; token?: string; body?: JsonValue }): Promise<ApiAnswer> => {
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

    revokeSelf: (token: string) => attempt(async (): Promise<RevokeResult> => {
      const answer = await request('/v1/devices/self', { method: 'DELETE', token });
      if (notEnabled(answer)) return { status: 'not_enabled' };
      if (answer.status === 200 || answer.status === 401) return { status: 'revoked' };
      return failure(answer);
    }),
  };
};

export type AccountApiClient = ReturnType<typeof createAccountApiClient>;
