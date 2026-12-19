import { z } from 'zod';

import { delay } from '@/lib/timing/delay';
import { withDeadline } from '@/lib/timing/withDeadline';

type MobileSessionStatus = {
  authenticated?: boolean;
  disabled?: boolean;
  scope?: string;
};

export const readSessionStatus = async (response: { json: () => Promise<unknown> } | null): Promise<MobileSessionStatus | null> => {
  if (!response) return null;
  const payload = await response.json().catch(() => null);
  if (!payload || typeof payload !== 'object') return null;
  const record = payload as Record<string, unknown>;
  return {
    authenticated: typeof record.authenticated === 'boolean' ? record.authenticated : undefined,
    disabled: typeof record.disabled === 'boolean' ? record.disabled : undefined,
    scope: typeof record.scope === 'string' ? record.scope : undefined,
  };
};

const ACCESS_READY_BUDGET_MS = 40_000;
const ACCESS_READY_FAST_BUDGET_MS = 6_000;
const ACCESS_READY_RETRY_MS = 2_000;
const ACCESS_READY_BODY_MS = 2_000;

type SessionAnswer = Pick<Response, 'status' | 'json'>;

const accessStillLoading = async (response: SessionAnswer | null): Promise<boolean> => {
  if (response?.status !== 503) return false;
  const body = await withDeadline(ACCESS_READY_BODY_MS, response.json(), 'session answer').catch(() => null);
  return z.object({ code: z.literal('account_access_loading') }).safeParse(body).success;
};

export const untilAccessReady = async <T extends { response: SessionAnswer | null }>(fast: boolean | undefined, attempt: () => Promise<T>): Promise<T> => {
  const deadline = Date.now() + (fast ? ACCESS_READY_FAST_BUDGET_MS : ACCESS_READY_BUDGET_MS);
  for (;;) {
    const result = await attempt();
    if (Date.now() + ACCESS_READY_RETRY_MS > deadline || !await accessStillLoading(result.response)) return result;
    await delay(ACCESS_READY_RETRY_MS);
  }
};
