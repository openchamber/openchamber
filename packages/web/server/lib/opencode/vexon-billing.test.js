import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearVexonPricingCache,
  fetchVexonBalance,
  fetchVexonPricing,
  findVexonApiKey,
  lookupVexonModelPrice,
  normalizeVexonBalancePayload,
  normalizeVexonPricingPayload,
} from './vexon-billing.js';

describe('vexon-billing', () => {
  beforeEach(() => {
    clearVexonPricingCache();
  });

  it('normalizes pricing object maps and array formats', () => {
    const mapPricing = normalizeVexonPricingPayload({
      currency: 'USD',
      unit: 'USD',
      updatedAt: '2026-12-01T00:00:00Z',
      models: {
        'claude-sonnet-4-5': { input: 3, output: 15, cache_read: 0.3, cache_write: 3.75 },
      },
    });
    expect(mapPricing?.models['claude-sonnet-4-5']).toEqual({
      input: 3,
      output: 15,
      cacheRead: 0.3,
      cacheWrite: 3.75,
      currency: 'USD',
      unit: 'USD',
    });

    const arrayPricing = normalizeVexonPricingPayload({
      unit: 'credit',
      models: [
        { id: 'gpt-5.4', providerId: 'vexon-codex', input: 2.5, output: 10 },
      ],
    });
    expect(lookupVexonModelPrice(arrayPricing, 'vexon-codex', 'gpt-5.4')).toMatchObject({
      input: 2.5,
      output: 10,
      unit: 'credit',
    });
  });

  it('normalizes balance snapshots and transactions', () => {
    const snapshot = normalizeVexonBalancePayload({
      balance: 99,
      currency: 'USD',
      unit: 'credit',
      updatedAt: '2026-12-01T01:00:00Z',
      lastTransaction: {
        id: 'tx_1',
        delta: -1,
        model: 'claude-sonnet-4-5',
      },
    });
    expect(snapshot).toEqual({
      balance: 99,
      currency: 'USD',
      unit: 'credit',
      updatedAt: '2026-12-01T01:00:00Z',
      lastTransaction: {
        id: 'tx_1',
        delta: -1,
        reason: undefined,
        model: 'claude-sonnet-4-5',
        createdAt: undefined,
      },
    });
  });

  it('finds a stored Vexon API key from credentials', () => {
    expect(findVexonApiKey({
      openai: { type: 'api', key: 'sk-other' },
      'vexon-anthropic': { type: 'api', key: 'vx-secret-key' },
    })).toBe('vx-secret-key');
    expect(findVexonApiKey({ openai: { type: 'api', key: 'sk-other' } })).toBeNull();
  });

  it('fails over across gateway URLs when fetching pricing and balance', async () => {
    const seenUrls = [];
    const fetchImpl = async (url) => {
      seenUrls.push(String(url));
      if (String(url).startsWith('https://first.test')) {
        return new Response('down', { status: 502 });
      }
      if (String(url).endsWith('/pricing')) {
        return Response.json({
          currency: 'USD',
          unit: 'USD',
          models: { 'gpt-5.4': { input: 2.5, output: 10 } },
        });
      }
      return Response.json({ balance: 42, unit: 'credit', currency: 'USD' });
    };

    const pricing = await fetchVexonPricing({
      baseURLs: ['https://first.test/v1', 'https://second.test/v1'],
      fetchImpl,
      force: true,
    });
    expect(pricing.ok).toBe(true);
    if (pricing.ok) {
      expect(pricing.pricing.models['gpt-5.4']?.input).toBe(2.5);
    }

    const balance = await fetchVexonBalance({
      apiKey: 'vx-key',
      baseURLs: ['https://first.test/v1', 'https://second.test/v1'],
      fetchImpl,
    });
    expect(balance.ok).toBe(true);
    if (balance.ok) {
      expect(balance.balance.balance).toBe(42);
    }
    expect(seenUrls).toEqual([
      'https://first.test/v1/pricing',
      'https://second.test/v1/pricing',
      'https://first.test/v1/account/balance',
      'https://second.test/v1/account/balance',
    ]);
  });
});
