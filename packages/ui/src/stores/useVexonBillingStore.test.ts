import { beforeEach, describe, expect, test } from 'bun:test';
import {
  formatVexonBalance,
  formatVexonBalanceDelta,
  formatVexonPricePerMillion,
  lookupVexonModelPrice,
  useVexonBillingStore,
} from './useVexonBillingStore';

describe('useVexonBillingStore', () => {
  beforeEach(() => {
    useVexonBillingStore.getState().resetBalance();
  });

  test('formats balance, deltas, and per-million model prices', () => {
    expect(formatVexonBalance(1, 'credit', 'USD')).toBe('1 credit');
    expect(formatVexonBalance(124.5, 'credit', 'USD')).toBe('124.5 credits');
    expect(formatVexonBalanceDelta(-1, 'credit', 'USD')).toBe('-1 credit');
    expect(formatVexonBalanceDelta(5, 'credit', 'USD')).toBe('+5 credits');
    expect(formatVexonPricePerMillion(2.5, 'USD', 'USD')).toBe('$2.50');
    expect(formatVexonPricePerMillion(10, 'credit', 'USD')).toBe('10 credits');
  });

  test('looks up model prices by provider/model and bare model id', () => {
    const pricing = {
      'vexon-anthropic/claude-sonnet-4-5': { input: 3, output: 15, cacheRead: 0.3 },
      'gpt-5.4': { input: 2.5, output: 10 },
    };
    expect(lookupVexonModelPrice(pricing, 'vexon-anthropic', 'claude-sonnet-4-5')?.output).toBe(15);
    expect(lookupVexonModelPrice(pricing, 'vexon-codex', 'gpt-5.4')?.input).toBe(2.5);
    expect(lookupVexonModelPrice(pricing, 'vexon-codex', 'unknown-model')).toBeNull();
  });

  test('emits a -1 credit delta event on realtime balance drop and deduplicates by txId', () => {
    const store = useVexonBillingStore.getState();
    store.applyRealtimeBalance({ signedIn: true, balance: 100, unit: 'credit', currency: 'USD' });
    expect(useVexonBillingStore.getState().balance).toBe(100);
    expect(useVexonBillingStore.getState().recentDeltas).toHaveLength(0);

    store.applyRealtimeBalance({
      signedIn: true,
      balance: 99,
      delta: -1,
      txId: 'tx_100',
      model: 'claude-sonnet-4-5',
      unit: 'credit',
      currency: 'USD',
    });
    expect(useVexonBillingStore.getState().balance).toBe(99);
    expect(useVexonBillingStore.getState().recentDeltas).toHaveLength(1);
    expect(useVexonBillingStore.getState().recentDeltas[0]?.delta).toBe(-1);

    // Duplicate txId does not re-emit animation
    store.applyRealtimeBalance({
      signedIn: true,
      balance: 99,
      delta: -1,
      txId: 'tx_100',
      unit: 'credit',
      currency: 'USD',
    });
    expect(useVexonBillingStore.getState().recentDeltas).toHaveLength(1);
  });
});
