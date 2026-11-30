import { create } from 'zustand';
import { getCurrentIntlLocale } from '@/lib/i18n';
import { runtimeFetch } from '@/lib/runtime-fetch';

export interface VexonModelPrice {
  input: number;
  output: number;
  cacheRead?: number;
  cacheWrite?: number;
  unit?: string;
  currency?: string;
}

export interface VexonBalanceTransaction {
  id?: string;
  delta: number;
  reason?: string;
  model?: string;
  createdAt?: string;
}

export interface VexonBalanceDeltaEvent {
  id: string;
  delta: number;
  unit: string;
  currency: string;
  model?: string;
  timestamp: number;
}

export type VexonStreamStatus = 'idle' | 'connecting' | 'live' | 'polling' | 'error';

interface VexonPricingResponse {
  ok?: boolean;
  currency?: string;
  unit?: string;
  updatedAt?: string | null;
  models?: Record<string, VexonModelPrice>;
  error?: string;
}

interface VexonBalanceResponse {
  ok?: boolean;
  signedIn?: boolean;
  balance?: number | null;
  currency?: string;
  unit?: string;
  updatedAt?: string | null;
  lastTransaction?: VexonBalanceTransaction;
  delta?: number;
  txId?: string;
  model?: string;
  error?: string;
}

interface VexonBillingState {
  pricing: Record<string, VexonModelPrice>;
  pricingCurrency: string;
  pricingUnit: string;
  pricingUpdatedAt: string | null;
  pricingLoaded: boolean;
  isLoadingPricing: boolean;

  signedIn: boolean;
  balance: number | null;
  balanceCurrency: string;
  balanceUnit: string;
  balanceUpdatedAt: string | null;
  lastTransaction: VexonBalanceTransaction | null;
  recentDeltas: VexonBalanceDeltaEvent[];
  streamStatus: VexonStreamStatus;
  isLoadingBalance: boolean;

  loadPricing: (options?: { refresh?: boolean }) => Promise<void>;
  loadBalance: () => Promise<void>;
  applyRealtimeBalance: (payload: VexonBalanceResponse) => void;
  startRealtime: () => () => void;
  resetBalance: () => void;
}

const PRICING_TTL_MS = 5 * 60_000;
const DELTA_VISIBLE_MS = 2_400;
const POLL_INTERVAL_MS = 6_000;
const SSE_RETRY_DELAY_MS = 30_000;

let lastPricingLoadedAt = 0;
let pricingInFlight: Promise<void> | null = null;
let balanceInFlight: Promise<void> | null = null;
let activeSubscribers = 0;
let streamAbortController: AbortController | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let sseRetryTimer: ReturnType<typeof setTimeout> | null = null;
let deltaCounter = 0;
const seenTxIds = new Set<string>();

const isCreditUnit = (unit?: string | null): boolean => {
  const normalized = (unit ?? '').trim().toLowerCase();
  return normalized === 'credit' || normalized === 'credits' || normalized === 'cr';
};

const formatCompactDecimal = (value: number): string => {
  const abs = Math.abs(value);
  const maxDigits = abs >= 100 ? 1 : abs >= 1 ? 2 : 4;
  return new Intl.NumberFormat(getCurrentIntlLocale(), {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDigits,
  }).format(value);
};

export const formatVexonBalance = (
  balance: number,
  unit = 'credit',
  currency = 'USD',
): string => {
  if (isCreditUnit(unit)) {
    const formatted = formatCompactDecimal(balance);
    return `${formatted} ${Math.abs(balance) === 1 ? 'credit' : 'credits'}`;
  }
  try {
    return new Intl.NumberFormat(getCurrentIntlLocale(), {
      style: 'currency',
      currency: currency || 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    }).format(balance);
  } catch {
    return `${formatCompactDecimal(balance)} ${currency || unit}`;
  }
};

export const formatVexonBalanceDelta = (
  delta: number,
  unit = 'credit',
  currency = 'USD',
): string => {
  const sign = delta > 0 ? '+' : '-';
  const abs = Math.abs(delta);
  if (isCreditUnit(unit)) {
    const formatted = formatCompactDecimal(abs);
    return `${sign}${formatted} ${abs === 1 ? 'credit' : 'credits'}`;
  }
  try {
    const formatted = new Intl.NumberFormat(getCurrentIntlLocale(), {
      style: 'currency',
      currency: currency || 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    }).format(abs);
    return `${sign}${formatted}`;
  } catch {
    return `${sign}${formatCompactDecimal(abs)} ${currency || unit}`;
  }
};

export const formatVexonPricePerMillion = (
  value: number,
  unit = 'USD',
  currency = 'USD',
): string => {
  if (isCreditUnit(unit)) {
    const formatted = formatCompactDecimal(value);
    return `${formatted} ${value === 1 ? 'credit' : 'credits'}`;
  }
  try {
    return new Intl.NumberFormat(getCurrentIntlLocale(), {
      style: 'currency',
      currency: currency || 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    }).format(value);
  } catch {
    return `$${formatCompactDecimal(value)}`;
  }
};

export const lookupVexonModelPrice = (
  pricing: Record<string, VexonModelPrice>,
  providerId: string,
  modelId: string,
): VexonModelPrice | null => {
  if (!modelId) return null;
  const normProvider = providerId.trim().toLowerCase();
  const normModel = modelId.trim();
  const normModelLower = normModel.toLowerCase();

  const direct = pricing[`${normProvider}/${normModel}`]
    ?? pricing[`${normProvider}/${normModelLower}`]
    ?? pricing[normModel]
    ?? pricing[normModelLower];
  if (direct) return direct;

  for (const [key, value] of Object.entries(pricing)) {
    const lowerKey = key.toLowerCase();
    if (lowerKey === `${normProvider}/${normModelLower}` || lowerKey === normModelLower) {
      return value;
    }
  }
  return null;
};

const rememberTxId = (txId: string) => {
  seenTxIds.add(txId);
  if (seenTxIds.size > 100) {
    const oldest = seenTxIds.values().next().value;
    if (oldest) seenTxIds.delete(oldest);
  }
};

const clearTimers = () => {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (sseRetryTimer) {
    clearTimeout(sseRetryTimer);
    sseRetryTimer = null;
  }
};

export const useVexonBillingStore = create<VexonBillingState>()((set, get) => {
  const pushDelta = (delta: number, unit: string, currency: string, model?: string, txId?: string) => {
    if (!Number.isFinite(delta) || Math.abs(delta) < 1e-9) return;
    if (txId) {
      if (seenTxIds.has(txId)) return;
      rememberTxId(txId);
    }
    const id = txId ?? `delta-${Date.now()}-${++deltaCounter}`;
    const event: VexonBalanceDeltaEvent = {
      id,
      delta: Number(delta.toFixed(6)),
      unit,
      currency,
      model,
      timestamp: Date.now(),
    };
    set((state) => ({
      recentDeltas: [...state.recentDeltas.slice(-4), event],
    }));
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        set((state) => ({
          recentDeltas: state.recentDeltas.filter((entry) => entry.id !== id),
        }));
      }, DELTA_VISIBLE_MS);
    }
  };

  const applyBalanceUpdate = (payload: VexonBalanceResponse, allowDeltaFromDiff: boolean) => {
    if (payload.signedIn === false) {
      set({
        signedIn: false,
        balance: null,
        balanceUpdatedAt: null,
        lastTransaction: null,
        streamStatus: 'idle',
      });
      return;
    }
    if (typeof payload.balance !== 'number' || !Number.isFinite(payload.balance)) {
      return;
    }

    const previous = get();
    const nextUnit = payload.unit?.trim() || previous.balanceUnit || 'credit';
    const nextCurrency = payload.currency?.trim() || previous.balanceCurrency || 'USD';
    const nextTx = payload.lastTransaction ?? (
      typeof payload.delta === 'number' && Number.isFinite(payload.delta) && payload.delta !== 0
        ? {
          id: payload.txId,
          delta: payload.delta,
          model: payload.model,
          createdAt: payload.updatedAt ?? undefined,
        }
        : previous.lastTransaction
    );

    const explicitDelta = typeof payload.delta === 'number' && Number.isFinite(payload.delta) && payload.delta !== 0
      ? payload.delta
      : (payload.lastTransaction?.id && !seenTxIds.has(payload.lastTransaction.id) && payload.lastTransaction.delta !== 0
        ? payload.lastTransaction.delta
        : null);

    const diffDelta = allowDeltaFromDiff && previous.balance !== null
      ? Number((payload.balance - previous.balance).toFixed(6))
      : 0;

    set({
      signedIn: true,
      balance: payload.balance,
      balanceUnit: nextUnit,
      balanceCurrency: nextCurrency,
      balanceUpdatedAt: payload.updatedAt ?? new Date().toISOString(),
      lastTransaction: nextTx ?? null,
    });

    if (explicitDelta !== null) {
      const txId = payload.txId ?? payload.lastTransaction?.id;
      const model = payload.model ?? payload.lastTransaction?.model;
      pushDelta(explicitDelta, nextUnit, nextCurrency, model, txId);
    } else if (Math.abs(diffDelta) >= 1e-9) {
      pushDelta(diffDelta, nextUnit, nextCurrency, payload.lastTransaction?.model);
    } else if (payload.lastTransaction?.id) {
      rememberTxId(payload.lastTransaction.id);
    }
  };

  const startPollingFallback = () => {
    if (activeSubscribers <= 0) return;
    if (!pollTimer) {
      set({ streamStatus: 'polling' });
      pollTimer = setInterval(() => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        void get().loadBalance();
      }, POLL_INTERVAL_MS);
    }
    if (!sseRetryTimer) {
      sseRetryTimer = setTimeout(() => {
        sseRetryTimer = null;
        if (activeSubscribers > 0 && get().signedIn) {
          void connectStream();
        }
      }, SSE_RETRY_DELAY_MS);
    }
  };

  const connectStream = async () => {
    if (activeSubscribers <= 0) return;
    if (streamAbortController) {
      streamAbortController.abort();
      streamAbortController = null;
    }

    const controller = new AbortController();
    streamAbortController = controller;
    set({ streamStatus: 'connecting' });

    try {
      const response = await runtimeFetch('/api/vexon/balance/stream', {
        method: 'GET',
        headers: { Accept: 'text/event-stream' },
        cache: 'no-store',
        signal: controller.signal,
      });

      if (response.status === 401) {
        set({ signedIn: false, balance: null, streamStatus: 'idle' });
        return;
      }

      const contentType = response.headers.get('content-type') ?? '';
      if (!response.ok || !response.body || !contentType.toLowerCase().includes('text/event-stream')) {
        startPollingFallback();
        return;
      }

      clearTimers();
      set({ streamStatus: 'live' });

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let currentEvent = 'message';
      let currentData: string[] = [];

      const flushEvent = () => {
        if (currentData.length === 0) return;
        const rawData = currentData.join('\n').trim();
        const eventName = currentEvent;
        currentEvent = 'message';
        currentData = [];
        if (!rawData || eventName === 'ping' || eventName === 'heartbeat') return;
        try {
          const parsed = JSON.parse(rawData) as VexonBalanceResponse;
          if (parsed && typeof parsed === 'object') {
            applyBalanceUpdate({ ...parsed, signedIn: true }, true);
          }
        } catch {
          // ignore malformed event payload
        }
      };

      while (!controller.signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          if (line === '') {
            flushEvent();
          } else if (line.startsWith('event:')) {
            currentEvent = line.slice(6).trim() || 'message';
          } else if (line.startsWith('data:')) {
            currentData.push(line.slice(5).trimStart());
          }
        }
      }
    } catch {
      if (controller.signal.aborted) return;
    } finally {
      if (streamAbortController === controller) {
        streamAbortController = null;
      }
    }

    if (activeSubscribers > 0 && get().signedIn) {
      startPollingFallback();
    }
  };

  return {
    pricing: {},
    pricingCurrency: 'USD',
    pricingUnit: 'USD',
    pricingUpdatedAt: null,
    pricingLoaded: false,
    isLoadingPricing: false,

    signedIn: false,
    balance: null,
    balanceCurrency: 'USD',
    balanceUnit: 'credit',
    balanceUpdatedAt: null,
    lastTransaction: null,
    recentDeltas: [],
    streamStatus: 'idle',
    isLoadingBalance: false,

    loadPricing: async (options) => {
      const force = options?.refresh === true;
      if (!force && get().pricingLoaded && Date.now() - lastPricingLoadedAt < PRICING_TTL_MS) {
        return;
      }
      if (!force && pricingInFlight) {
        return pricingInFlight;
      }

      const task = (async () => {
        set({ isLoadingPricing: true });
        try {
          const query = force ? '?refresh=true' : '';
          const response = await runtimeFetch(`/api/vexon/pricing${query}`, {
            method: 'GET',
            headers: { Accept: 'application/json' },
            cache: 'no-store',
          });
          if (!response.ok) return;
          const payload = (await response.json().catch(() => null)) as VexonPricingResponse | null;
          if (!payload?.ok || !payload.models) return;
          lastPricingLoadedAt = Date.now();
          set({
            pricing: payload.models,
            pricingCurrency: payload.currency || 'USD',
            pricingUnit: payload.unit || 'USD',
            pricingUpdatedAt: payload.updatedAt ?? null,
            pricingLoaded: true,
          });
        } catch {
          // Best-effort pricing load
        } finally {
          set({ isLoadingPricing: false });
        }
      })();

      pricingInFlight = task;
      try {
        await task;
      } finally {
        if (pricingInFlight === task) pricingInFlight = null;
      }
    },

    loadBalance: async () => {
      if (balanceInFlight) return balanceInFlight;
      const task = (async () => {
        set({ isLoadingBalance: true });
        try {
          const response = await runtimeFetch('/api/vexon/balance', {
            method: 'GET',
            headers: { Accept: 'application/json' },
            cache: 'no-store',
          });
          if (!response.ok) return;
          const payload = (await response.json().catch(() => null)) as VexonBalanceResponse | null;
          if (!payload?.ok) return;
          const hadInitial = get().balance !== null;
          applyBalanceUpdate(payload, hadInitial);
        } catch {
          // Best-effort balance load
        } finally {
          set({ isLoadingBalance: false });
        }
      })();

      balanceInFlight = task;
      try {
        await task;
      } finally {
        if (balanceInFlight === task) balanceInFlight = null;
      }
    },

    applyRealtimeBalance: (payload) => {
      applyBalanceUpdate(payload, true);
    },

    startRealtime: () => {
      activeSubscribers += 1;
      if (activeSubscribers === 1) {
        void get().loadBalance().then(() => {
          if (activeSubscribers > 0 && get().signedIn) {
            void connectStream();
          }
        });
      }
      return () => {
        activeSubscribers = Math.max(0, activeSubscribers - 1);
        if (activeSubscribers === 0) {
          clearTimers();
          if (streamAbortController) {
            streamAbortController.abort();
            streamAbortController = null;
          }
          set({ streamStatus: 'idle' });
        }
      };
    },

    resetBalance: () => {
      clearTimers();
      if (streamAbortController) {
        streamAbortController.abort();
        streamAbortController = null;
      }
      seenTxIds.clear();
      set({
        signedIn: false,
        balance: null,
        balanceUpdatedAt: null,
        lastTransaction: null,
        recentDeltas: [],
        streamStatus: 'idle',
      });
    },
  };
});
