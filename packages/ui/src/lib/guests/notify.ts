import { z } from 'zod';

import {
  resolveHostRequestErrorCode,
  type GuestNotifyRequest,
  type GuestNotifyResult,
  type HostRequestErrorCode,
} from '@openchamber/sdk';
import { guestNotifyResultSchema } from '@openchamber/sdk/schemas';

import { runtimeFetch } from '@/lib/runtime-fetch';
import { guestMay, NOT_GRANTED_MESSAGE } from '@/lib/guests/capabilities';
import type { InstalledGuest } from '@/lib/guests/types';

export type GuestNotifyProxyResult =
  | { ok: true; result: GuestNotifyResult }
  | { ok: false; code: HostRequestErrorCode; message: string };

const successSchema = z.object({
  ok: z.literal(true),
  result: guestNotifyResultSchema,
});

const failureSchema = z.object({
  error: z.string().min(1),
  message: z.string().min(1).optional(),
});

const failed = (code: HostRequestErrorCode, message: string): GuestNotifyProxyResult => ({ ok: false, code, message });

const FAILED_MESSAGE = 'Could not send notification.';

const parseGuestNotifyResponse = async (response: Response): Promise<GuestNotifyProxyResult> => {
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = failureSchema.safeParse(body);
    if (!parsed.success) {
      return failed('HOST_REJECTED', FAILED_MESSAGE);
    }
    return failed(resolveHostRequestErrorCode(parsed.data.error), parsed.data.message ?? parsed.data.error);
  }
  const parsed = successSchema.safeParse(body);
  if (!parsed.success) {
    return failed('HOST_REJECTED', FAILED_MESSAGE);
  }
  return { ok: true, result: parsed.data.result };
};

const guestNotify = async (
  guestId: string,
  request: GuestNotifyRequest,
): Promise<GuestNotifyProxyResult> => {
  try {
    const response = await runtimeFetch(`/api/guests/${encodeURIComponent(guestId)}/notify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
    return parseGuestNotifyResponse(response);
  } catch {
    return failed('HOST_REJECTED', FAILED_MESSAGE);
  }
};

export const guestNotifyEffect = (
  getState: () => { guestId: string; enabled: boolean; guest: InstalledGuest | null },
) => ({
  notify: (request: GuestNotifyRequest): Promise<GuestNotifyProxyResult> => {
    const { guestId, enabled, guest } = getState();
    if (!enabled) {
      return Promise.resolve({
        ok: false as const,
        code: 'DISABLED' as const,
        message: 'This extension is disabled in Settings → Extensions.',
      });
    }
    if (!guest?.capabilities.requested.includes('notify') || !guestMay(guest, 'notify')) {
      return Promise.resolve({ ok: false as const, code: 'NOT_GRANTED' as const, message: NOT_GRANTED_MESSAGE });
    }
    return guestNotify(guestId, request);
  },
});
