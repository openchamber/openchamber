import { afterEach, describe, expect, it, vi } from 'vitest';

import { fetchQuota as fetchDeepinfraQuota } from './deepinfra.js';

const readCredentials = async () => ({ deepinfra: { type: 'api', key: 'test-token' } });
const fetchQuota = () => fetchDeepinfraQuota({ readCredentials });

afterEach(() => {
  vi.unstubAllGlobals();
});

const mockResponse = (body, init = {}) => ({
  ok: true,
  status: 200,
  json: async () => body,
  ...init,
});

// Documented payload shape from https://docs.deepinfra.com/api-reference/account/me
// checklist.stripe_balance is negative when funds are ready to spend;
// checklist.recent is the usage since the most recent invoice, not yet taken off it.
const DOCUMENTED_PAYLOAD = {
  uid: 'test-user',
  checklist: {
    stripe_balance: -50.75,
    recent: 29.44,
    limit: null,
  },
};

describe('DeepInfra quota provider', () => {
  it('takes the usage since the last invoice off the credit balance', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse(DOCUMENTED_PAYLOAD)));

    const result = await fetchQuota();

    expect(result.ok).toBe(true);
    expect(result.providerId).toBe('deepinfra');
    expect(result.providerName).toBe('DeepInfra');

    const window = result.usage.windows.credits_balance;
    expect(window).toBeDefined();
    expect(window.valueLabel).toBe('$21.31');
    expect(window.usedPercent).toBeNull();
    expect(window.windowSeconds).toBeNull();
    expect(window.resetAt).toBeNull();
  });

  it('counts a blank usage since the last invoice as 0', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse({
      checklist: { stripe_balance: -50.75, recent: '' },
    })));

    const result = await fetchQuota();

    expect(result.ok).toBe(true);
    expect(result.usage.windows.credits_balance.valueLabel).toBe('$50.75');
  });

  it('shows money owed once the usage since the last invoice exceeds the credit', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse({
      checklist: { stripe_balance: -10, recent: 12.5 },
    })));

    const result = await fetchQuota();

    expect(result.ok).toBe(true);
    expect(result.usage.windows.credits_balance.valueLabel).toBe('-$2.50');
  });

  it('treats an unreadable usage since the last invoice as missing data, not as 0', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse({
      checklist: { stripe_balance: -50.75, recent: 'n/a' },
    })));

    const result = await fetchQuota();

    expect(result.ok).toBe(false);
    expect(result.error).toBe('No quota data in response');
  });

  it('shows $0.00 without a minus when usage passes the credit by less than a cent', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse({
      checklist: { stripe_balance: -10, recent: 10.004 },
    })));

    const result = await fetchQuota();

    expect(result.usage.windows.credits_balance.valueLabel).toBe('$0.00');
  });

  it('keeps a literal zero balance as a valid valueLabel', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse({
      checklist: { stripe_balance: 0 },
    })));

    const result = await fetchQuota();

    expect(result.ok).toBe(true);
    expect(result.usage.windows.credits_balance.valueLabel).toBe('$0.00');
  });

  it('treats a blank balance as missing data, not as $0.00', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse({
      checklist: { stripe_balance: '' },
    })));

    const result = await fetchQuota();

    expect(result.ok).toBe(false);
    expect(result.error).toBe('No quota data in response');
  });

  it('renders money owed (positive stripe_balance) as a negative balance', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse({
      checklist: { stripe_balance: 5.5 },
    })));

    const result = await fetchQuota();

    expect(result.ok).toBe(true);
    expect(result.usage.windows.credits_balance.valueLabel).toBe('-$5.50');
  });

  it('tolerates a numeric-string stripe_balance', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse({
      checklist: { stripe_balance: '-12.5' },
    })));

    const result = await fetchQuota();

    expect(result.ok).toBe(true);
    expect(result.usage.windows.credits_balance.valueLabel).toBe('$12.50');
  });

  it('maps 401 to session-expired error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({}) }));

    const result = await fetchQuota();

    expect(result.ok).toBe(false);
    expect(result.error).toBe('Session expired — please re-authenticate with DeepInfra');
  });

  it('maps 403 to session-expired error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403, json: async () => ({}) }));

    const result = await fetchQuota();

    expect(result.ok).toBe(false);
    expect(result.error).toBe('Session expired — please re-authenticate with DeepInfra');
  });

  it('reports invalid-response on JSON parse failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => { throw new SyntaxError('Unexpected token'); },
    }));

    const result = await fetchQuota();

    expect(result.ok).toBe(false);
    expect(result.error).toBe('Invalid response from provider');
  });

  it('reports a normalized timeout error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError')));

    const result = await fetchQuota();

    expect(result.ok).toBe(false);
    expect(result.error).toBe('Request timed out');
  });

  it('returns no-quota-data on a 200 payload with no usable balance', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse({ uid: 'test-user' })));

    const result = await fetchQuota();

    expect(result.ok).toBe(false);
    expect(result.configured).toBe(true);
    expect(result.error).toBe('No quota data in response');
    expect(result.usage).toBeNull();
  });
});
