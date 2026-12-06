import { z } from 'zod';

import { runtimeFetch } from '@/lib/runtime-fetch';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';

import { accountStatusSchema, signInStateSchema, type AccountStatus } from './status';
import { connectGrantResultSchema, machinesAnswerSchema } from './machines';
import { AccountActionError, type AccountBackend, type AccountRequestError } from './backend';

const BASE = '/api/openchamber-account';

const errorBodySchema = z.object({ error: z.string().optional(), code: z.string().optional() });

const describeFailure = async (response: Response): Promise<AccountRequestError> => {
  const body = errorBodySchema.safeParse(await response.json().catch(() => null));
  const code = body.success ? body.data.code : undefined;
  switch (code) {
    case 'enterprise_mode':
    case 'not_launched':
      return { kind: 'unavailable' };
    case 'not_enabled':
      return { kind: 'not_enabled' };
    case 'unreachable':
      return { kind: 'unreachable' };
    default:
      return { kind: 'failed', message: body.success ? body.data.error ?? null : null };
  }
};

export const readStatus = async (response: Response): Promise<AccountStatus> => {
  if (!response.ok) {
    const failure = await describeFailure(response);
    if (response.status === 404 && failure.kind === 'unavailable') return { available: false, reason: 'not_launched' };
    throw new AccountActionError(failure);
  }
  return accountStatusSchema.parse(await response.json());
};

export const createServerAccountBackend = (): AccountBackend => ({
  kind: 'server',

  load: async () => readStatus(await runtimeFetch(`${BASE}/status`, { headers: { Accept: 'application/json' } })),

  refresh: async () => readStatus(await runtimeFetch(`${BASE}/refresh`, { method: 'POST', headers: { Accept: 'application/json' } })),

  async startSignIn({ installId }) {
    const response = await runtimeFetch(`${BASE}/sign-in`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ installId }),
    });
    if (!response.ok) throw new AccountActionError(await describeFailure(response));
    return signInStateSchema.parse(await response.json());
  },

  async cancelSignIn() {
    const response = await runtimeFetch(`${BASE}/sign-in`, { method: 'DELETE', headers: { Accept: 'application/json' } });
    if (!response.ok) throw new AccountActionError(await describeFailure(response));
  },

  async signOut(accountId) {
    const response = await runtimeFetch(`${BASE}/accounts/${encodeURIComponent(accountId)}/sign-out`, {
      method: 'POST',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new AccountActionError(await describeFailure(response));
    return z.object({ revoked: z.boolean() }).parse(await response.json());
  },

  async avatar(accountId) {
    const response = await runtimeFetch(`${BASE}/accounts/${encodeURIComponent(accountId)}/avatar`, { headers: { Accept: 'image/*' } });
    if (!response.ok) return null;
    return { url: URL.createObjectURL(await response.blob()), revoke: true };
  },

  async machines(accountId) {
    const response = await runtimeFetch(`${BASE}/accounts/${encodeURIComponent(accountId)}/machines`, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new AccountActionError(await describeFailure(response));
    return machinesAnswerSchema.parse(await response.json()).machines;
  },

  async connectGrant(accountId, target) {
    const response = await runtimeFetch(`${BASE}/accounts/${encodeURIComponent(accountId)}/connect-grant`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(target),
    });
    if (!response.ok) throw new AccountActionError(await describeFailure(response));
    return connectGrantResultSchema.parse(await response.json());
  },

  async wake(instanceId) {
    const response = await runtimeFetch(`${BASE}/wake`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ instanceId }),
    });
    return response.status === 202;
  },

  subscribe: (onChange, onStale) => subscribeOpenchamberEvents((event) => {
    if (event.type === 'account-changed') onChange(event.status, event.signedOutRemotely);
    if (event.type === 'event-stream-ready') onStale();
  }),
});
