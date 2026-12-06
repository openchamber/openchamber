import { beforeEach, describe, expect, test } from 'bun:test';
import { useRoutingStore, selectAutoReady, selectSafetyNetAvailable } from './useRoutingStore';
import { ROUTING_UNAVAILABLE } from '@/lib/routing/routingApi';

describe('useRoutingStore', () => {
  beforeEach(() => {
    useRoutingStore.setState({ ...ROUTING_UNAVAILABLE, loaded: false, loadError: null, decisions: {} });
  });

  test('offers Auto only when the server says routing is available and ready', () => {
    expect(selectAutoReady(useRoutingStore.getState())).toBe(false);
    useRoutingStore.getState().applyState({ ...ROUTING_UNAVAILABLE, available: true, autoReady: true, tokenPresent: true });
    expect(selectAutoReady(useRoutingStore.getState())).toBe(true);
    useRoutingStore.getState().applyState({ ...ROUTING_UNAVAILABLE, available: true, autoReady: false, tokenPresent: true });
    expect(selectAutoReady(useRoutingStore.getState())).toBe(false);
  });

  test('offers the safety net only while a classification provider answers', () => {
    expect(selectSafetyNetAvailable(useRoutingStore.getState())).toBe(false);
    useRoutingStore.getState().applyState({ ...ROUTING_UNAVAILABLE, available: true, jevAvailable: true });
    expect(selectSafetyNetAvailable(useRoutingStore.getState())).toBe(true);
    useRoutingStore.getState().applyState({ ...ROUTING_UNAVAILABLE, available: true, jevAvailable: false });
    expect(selectSafetyNetAvailable(useRoutingStore.getState())).toBe(false);
  });

  test('records the latest decision per session', () => {
    const store = useRoutingStore.getState();
    store.recordDecision({ sessionId: 's1', at: 1, category: 'hard', confidence: 0.9, reason: 'routed' });
    store.recordDecision({ sessionId: 's1', at: 2, category: null, confidence: 0.3, reason: 'low-confidence' });
    expect(useRoutingStore.getState().decisions.s1.reason).toBe('low-confidence');
  });

  test('a runtime switch drops the previous server state before the new load', () => {
    const store = useRoutingStore.getState();
    store.applyState({ ...ROUTING_UNAVAILABLE, available: true, autoReady: true, tokenPresent: true });
    store.resetForRuntime();
    const next = useRoutingStore.getState();
    expect(selectAutoReady(next)).toBe(false);
    expect(next.loaded).toBe(false);
  });
});
