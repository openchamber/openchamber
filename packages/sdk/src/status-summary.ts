import { OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL } from './api-version.ts';
import type { GuestCall, HostRequestErrorCode } from './contract.ts';

export const GUEST_STATUS_SUMMARY_MAX = 60;

export type GuestStatusSummaryFeatures = {
  statusSummary?: true;
};

export type GuestStatusSummaryMessage = GuestCall<'status-summary', { summary: string | null; scope: number }>;

export type GuestStatusSummaryClient = {
  setStatusSummary: (summary: string | null | undefined) => Promise<void>;
};

export type NormalizedGuestStatusSummary =
  | { ok: true; summary: string | null }
  | { ok: false; message: string };

export const normalizeGuestStatusSummary = (
  summary: string | null | undefined,
): NormalizedGuestStatusSummary => {
  if (summary === null || summary === undefined) {
    return { ok: true, summary: null };
  }
  if (typeof summary !== 'string') {
    return {
      ok: false,
      message: `Status summary must be a string of 1 to ${GUEST_STATUS_SUMMARY_MAX} characters, or null.`,
    };
  }
  const trimmed = summary.trim();
  if (trimmed.length === 0) {
    return { ok: true, summary: null };
  }
  if (trimmed.length > GUEST_STATUS_SUMMARY_MAX) {
    return {
      ok: false,
      message: `Status summary must be at most ${GUEST_STATUS_SUMMARY_MAX} characters.`,
    };
  }
  return { ok: true, summary: trimmed };
};

export const guestStatusSummaryCalls = (
  request: (message: GuestStatusSummaryMessage) => Promise<void>,
  nextId: () => string,
  refuse: (code: HostRequestErrorCode, message: string) => Promise<never>,
  currentScope: () => number | undefined,
): GuestStatusSummaryClient => ({
  setStatusSummary: (summary) => {
    const scope = currentScope();
    if (scope === undefined) {
      return refuse('UNSUPPORTED', 'This host does not support status summaries.');
    }
    const normalized = normalizeGuestStatusSummary(summary);
    if (!normalized.ok) {
      return refuse('HOST_REJECTED', normalized.message);
    }
    return request({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: OPENCHAMBER_SDK_API_VERSION,
      type: 'status-summary',
      id: nextId(),
      payload: { summary: normalized.summary, scope },
    });
  },
});
