import { beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { createRoutingStore, routingStoreForMachine, useRoutingStore, selectAutoReady, selectSafetyNetAvailable } from './useRoutingStore';
import * as api from '@/lib/routing/routingApi';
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

  test('a paired read cannot restore a snapshot from before a successful write', async () => {
    let finishRead!: (state: api.RoutingState) => void;
    const pending = new Promise<api.RoutingState>((resolve) => { finishRead = resolve; });
    spyOn(api, 'fetchRoutingState').mockReturnValue(pending);
    spyOn(api, 'saveRoutingToken').mockResolvedValue({ ...ROUTING_UNAVAILABLE, tokenPresent: true });
    try {
      const store = createRoutingStore('/nodes/fixture@settings');
      const load = store.getState().load();
      await store.getState().setToken('fixture');
      finishRead(ROUTING_UNAVAILABLE);
      await load;
      expect(store.getState().tokenPresent).toBe(true);
    } finally {
      mock.restore();
    }
  });

  test('a second classifier write waits for the first response', async () => {
    let finish!: (state: api.RoutingState) => void;
    const first = new Promise<api.RoutingState>((resolve) => { finish = resolve; });
    const write = spyOn(api, 'saveRoutingToken').mockReturnValue(first);
    const clear = spyOn(api, 'clearRoutingToken').mockResolvedValue(ROUTING_UNAVAILABLE);
    try {
      const save = routingStoreForMachine('123456789abc').getState().setToken('fixture');
      const store = routingStoreForMachine('123456789abc');
      const remove = store.getState().clearToken();
      await Promise.resolve();
      expect(write).toHaveBeenCalledTimes(1);
      expect(clear).not.toHaveBeenCalled();
      finish({ ...ROUTING_UNAVAILABLE, tokenPresent: true });
      await Promise.all([save, remove]);
      expect(clear).toHaveBeenCalledTimes(1);
      expect(store.getState().tokenPresent).toBe(false);
    } finally {
      mock.restore();
    }
  });
});
