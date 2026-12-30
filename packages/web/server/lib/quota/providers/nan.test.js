import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { readOpenCodeCredentials } = vi.hoisted(() => ({ readOpenCodeCredentials: vi.fn() }));
vi.mock('../../opencode/auth.js', () => ({ readOpenCodeCredentials }));

import { fetchQuota, isConfigured } from './nan.js';

beforeEach(() => {
  readOpenCodeCredentials.mockReset();
  readOpenCodeCredentials.mockResolvedValue({ nan: { key: 'test-token' } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const mockResponse = (body, init = {}) => ({
  ok: true,
  status: 200,
  json: async () => body,
  ...init,
});

// Documented payload shape from https://nan.builders/docs/api (`GET /v1/usage`).
const DOCUMENTED_USAGE_PAYLOAD = {
  object: 'usage.report',
  start_date: '2026-11-10',
  end_date: '2026-11-30',
  data: [
    {
      date: '2026-11-15',
      model: 'glm5.3',
      prompt_tokens: 120340,
      cached_tokens: 98000,
      completion_tokens: 45210,
      total_tokens: 165550,
      api_requests: 310,
      credits: 2.5,
    },
  ],
  totals: {
    prompt_tokens: 2450000,
    cached_tokens: 1900000,
    completion_tokens: 890000,
    total_tokens: 3340000,
    api_requests: 12500,
    by_model: [],
    credits: 31.4,
  },
  all_time: {
    prompt_tokens: 9800000,
    completion_tokens: 3400000,
    total_tokens: 13200000,
    api_requests: 41250,
    cached_at: '2026-11-30T12:00:00Z',
  },
  has_more: false,
  next_cursor: null,
  credits: {
    period_start: '2026-11-16T10:00:00Z',
    period_end: '2026-12-16T10:00:00Z',
    allowance: 14000,
    used: 24.3,
    remaining: 13975.7,
    pack_credits: 0,
    pack_expires_at: null,
    frozen: false,
    model_limits: [
      { model: 'glm5.3', used_credits: 0, limit_credits: null, limit_reached: false },
      { model: 'gpt-6.1-sol', used_credits: 545.3, limit_credits: 10000, limit_reached: false },
      { model: 'claude-opus-5-5', used_credits: 1000, limit_credits: 1000, limit_reached: true },
    ],
  },
};

describe('NaN Builders quota provider', () => {
  it('is configured for the nan auth aliases', () => {
    expect(isConfigured({ nan: { key: 'test-token' } })).toBe(true);
    expect(isConfigured({ 'nan-builders': { token: 'test-token' } })).toBe(true);
    expect(isConfigured({ nanogpt: { key: 'test-token' } })).toBe(false);
  });

  it('reports not configured when no NaN credential is stored', async () => {
    readOpenCodeCredentials.mockResolvedValue({ litellm: { key: 'test-token' } });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchQuota();

    expect(result).toMatchObject({ providerId: 'nan', configured: false, ok: false, error: 'Not configured' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('builds the billing cycle window from the documented payload', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse(DOCUMENTED_USAGE_PAYLOAD)));

    const result = await fetchQuota();

    expect(result.ok).toBe(true);
    expect(result.providerId).toBe('nan');
    expect(result.providerName).toBe('NaN Builders');

    const window = result.usage.windows.billing_cycle;
    expect(window).toBeDefined();
    expect(window.usedPercent).toBeCloseTo((24.3 / 14000) * 100, 4);
    expect(window.windowSeconds).toBeNull();
    expect(window.resetAt).toBe(Date.parse('2026-12-16T10:00:00Z'));
    expect(window.value).toBeUndefined();
    expect(window.credits).toEqual({ used: 24.3, limit: 14000 });
    expect(window.valueLabel).toBe('24.3 of 14,000 credits');
  });

  it('surfaces per-model caps as model windows', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse(DOCUMENTED_USAGE_PAYLOAD)));

    const result = await fetchQuota();

    expect(Object.keys(result.usage.models).sort()).toEqual(['claude-opus-5-5', 'gpt-6.1-sol']);
    expect(result.usage.models['gpt-6.1-sol'].windows.billing_cycle.usedPercent).toBeCloseTo((545.3 / 10000) * 100, 4);
    expect(result.usage.models['gpt-6.1-sol'].windows.billing_cycle.credits).toEqual({ used: 545.3, limit: 10000 });
    expect(result.usage.models['gpt-6.1-sol'].windows.billing_cycle.value).toBeUndefined();
    expect(result.usage.models['claude-opus-5-5'].windows.billing_cycle.usedPercent).toBe(100);
  });

  it('falls back to remaining when used is missing', async () => {
    const payload = {
      ...DOCUMENTED_USAGE_PAYLOAD,
      credits: { ...DOCUMENTED_USAGE_PAYLOAD.credits, used: null },
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse(payload)));

    const result = await fetchQuota();

    const window = result.usage.windows.billing_cycle;
    expect(window.usedPercent).toBeCloseTo((24.3 / 14000) * 100, 4);
    expect(window.credits.used).toBeCloseTo(24.3, 5);
    expect(window.credits.limit).toBe(14000);
  });

  it('drops the credits window when the allowance is zero', async () => {
    const payload = {
      ...DOCUMENTED_USAGE_PAYLOAD,
      credits: { ...DOCUMENTED_USAGE_PAYLOAD.credits, allowance: 0, used: 3 },
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse(payload)));

    const result = await fetchQuota();

    const window = result.usage.windows.billing_cycle;
    expect(window.credits).toBeUndefined();
    expect(window.usedPercent).toBeNull();
    expect(window.valueLabel).toBe('3 credits');
  });

  it('clamps a negative used figure before reporting credits', async () => {
    const payload = {
      ...DOCUMENTED_USAGE_PAYLOAD,
      credits: { ...DOCUMENTED_USAGE_PAYLOAD.credits, used: -5 },
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse(payload)));

    const result = await fetchQuota();

    expect(result.usage.windows.billing_cycle.credits).toEqual({ used: 0, limit: 14000 });
  });

  it('clamps a negative model used figure before reporting its credits', async () => {
    const payload = {
      ...DOCUMENTED_USAGE_PAYLOAD,
      credits: {
        ...DOCUMENTED_USAGE_PAYLOAD.credits,
        model_limits: [{ model: 'glm5.3', used_credits: -4, limit_credits: 100, limit_reached: false }],
      },
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse(payload)));

    const result = await fetchQuota();

    const window = result.usage.models['glm5.3'].windows.billing_cycle;
    expect(window.credits).toEqual({ used: 0, limit: 100 });
    expect(window.usedPercent).toBe(0);
  });

  it('marks a frozen billing period as 100%', async () => {
    const payload = {
      ...DOCUMENTED_USAGE_PAYLOAD,
      credits: { ...DOCUMENTED_USAGE_PAYLOAD.credits, frozen: true, used: 0 },
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse(payload)));

    const result = await fetchQuota();

    expect(result.usage.windows.billing_cycle.usedPercent).toBe(100);
  });

  it('shows pack credits while positive and expires them at pack_expires_at', async () => {
    const payload = {
      ...DOCUMENTED_USAGE_PAYLOAD,
      credits: {
        ...DOCUMENTED_USAGE_PAYLOAD.credits,
        pack_credits: 1250.5,
        pack_expires_at: '2027-01-01T00:00:00Z',
      },
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse(payload)));

    const result = await fetchQuota();

    const window = result.usage.windows.purchased_credits;
    expect(window).toBeDefined();
    expect(window.valueLabel).toBe('1,250.5 credits');
    expect(window.resetAt).toBe(Date.parse('2027-01-01T00:00:00Z'));
  });

  it('falls back to a token window when the account is not billed in credits', async () => {
    const payload = {
      ...DOCUMENTED_USAGE_PAYLOAD,
      credits: null,
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse(payload)));

    const result = await fetchQuota();

    expect(result.ok).toBe(true);
    expect(result.usage.windows.usage).toBeDefined();
    expect(result.usage.windows.usage.valueLabel).toBe('3,340,000 tokens');
  });

  it('reports an empty payload as no quota data', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse({ object: 'usage.report', credits: null, totals: null })));

    const result = await fetchQuota();

    expect(result).toMatchObject({ ok: false, configured: true, error: 'No quota data in response' });
  });

  it('maps 401/403 to a session expired message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse({}, { ok: false, status: 401 })));

    const result = await fetchQuota();

    expect(result).toMatchObject({ ok: false, configured: true, error: 'Session expired — please re-authenticate with NaN Builders' });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse({}, { ok: false, status: 403 })));
    expect((await fetchQuota()).error).toBe('Session expired — please re-authenticate with NaN Builders');
  });

  it('maps 402 to out of credits and other statuses to an API error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse({}, { ok: false, status: 402 })));
    expect((await fetchQuota()).error).toBe('Out of credits');

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse({}, { ok: false, status: 500 })));
    expect((await fetchQuota()).error).toBe('API error: 500');
  });

  it('names a request that ran out of time', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError')));
    expect((await fetchQuota()).error).toBe('Request timed out');
  });

  it('rejects redirects so the bearer token stays on the fixed usage origin', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockResponse(DOCUMENTED_USAGE_PAYLOAD));
    vi.stubGlobal('fetch', fetchMock);

    await fetchQuota();

    expect(fetchMock).toHaveBeenCalledWith('https://api.nan.builders/v1/usage', expect.objectContaining({
      method: 'GET',
      redirect: 'error',
    }));
  });
});
