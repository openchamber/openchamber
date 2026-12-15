import type { Envelope } from './wire.ts';

export const GUEST_PAGE_DIRTY_REASON_MAX = 200;

export type PageDirtyState = {
  dirty: boolean;
  reason?: string;
};

export type GuestPageDirtyFeatures = {
  pageDirtyGuard?: true;
};

export type GuestPageDirtyClient = {
  reportPageDirty: (state: PageDirtyState) => void;
};

export type GuestPageDirtyMessage = Envelope & {
  type: 'page-dirty';
  payload: PageDirtyState;
};

const isUnsafeReasonCode = (code: number): boolean => (
  code <= 0x1f
  || (code >= 0x7f && code <= 0x9f)
  || code === 0x061c
  || code === 0x200e
  || code === 0x200f
  || (code >= 0x202a && code <= 0x202e)
  || (code >= 0x2066 && code <= 0x2069)
);

export const normalizePageDirtyReason = (value: string | undefined): string | undefined => {
  if (value === undefined || String(value) !== value) return undefined;
  let scrubbed = '';
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    scrubbed += isUnsafeReasonCode(code) ? ' ' : value[index];
  }
  const cleaned = scrubbed
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, GUEST_PAGE_DIRTY_REASON_MAX)
    .trim();
  return cleaned.length > 0 ? cleaned : undefined;
};

export const normalizePageDirtyState = (state: PageDirtyState): PageDirtyState => {
  if (!state.dirty) return { dirty: false };
  const reason = normalizePageDirtyReason(state.reason);
  return reason ? { dirty: true, reason } : { dirty: true };
};

export const createPageDirtyClient = (options: {
  envelope: Envelope;
  canPost: () => boolean;
  hasReady: () => boolean;
  isSupported: () => boolean;
  post: (message: GuestPageDirtyMessage) => void;
}) => {
  let pending: PageDirtyState | null = null;
  let lastSent: { dirty: boolean; reason: string | undefined } | null = null;

  const transmit = (normalized: PageDirtyState): void => {
    if (!options.canPost() || !options.isSupported()) return;
    if (lastSent && lastSent.dirty === normalized.dirty && lastSent.reason === normalized.reason) return;
    lastSent = { dirty: normalized.dirty, reason: normalized.reason };
    options.post({ ...options.envelope, type: 'page-dirty', payload: normalized });
  };

  return {
    report: (state: PageDirtyState): void => {
      if (!options.canPost() || !state || (state.dirty !== true && state.dirty !== false)) return;
      const normalized = normalizePageDirtyState(state);
      if (!options.hasReady()) {
        pending = normalized;
        return;
      }
      transmit(normalized);
    },
    onReady: (supported: boolean): void => {
      if (!supported) {
        pending = null;
        lastSent = null;
        return;
      }
      if (pending !== null) {
        const queued = pending;
        pending = null;
        transmit(queued);
      }
    },
    dispose: (): void => {
      pending = null;
      lastSent = null;
    },
  };
};
