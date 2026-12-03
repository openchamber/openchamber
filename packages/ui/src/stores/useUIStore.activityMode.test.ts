import { afterEach, describe, expect, test } from 'bun:test';
import { useUIStore } from './useUIStore';

const originalOptions = useUIStore.persist.getOptions();
const originalState = useUIStore.getState();
afterEach(() => {
  useUIStore.persist.setOptions(originalOptions);
  useUIStore.setState(originalState, true);
});

const rehydrate = async (version: number, activityRenderMode: string) => {
  const initial = { ...useUIStore.getInitialState(), keepEarlierReplies: false };
  useUIStore.persist.setOptions({ storage: {
    getItem: () => ({ version, state: JSON.parse(JSON.stringify({ ...initial, activityRenderMode })) }),
    setItem: () => undefined,
    removeItem: () => undefined,
  } });
  await useUIStore.persist.rehydrate();
  const state = useUIStore.getState();
  return { keepEarlierReplies: state.keepEarlierReplies, staleMode: 'activityRenderMode' in state };
};

describe('earlier replies stay open by default', () => {
  test('keeps earlier replies open for a new user', () => {
    expect(useUIStore.getInitialState().keepEarlierReplies).toBe(true);
  });

  test('turns it on once for a store saved before the default changed, and drops the stale mode', async () => {
    expect(await rehydrate(30, 'text')).toEqual({ keepEarlierReplies: true, staleMode: false });
    expect(await rehydrate(30, 'collapsed')).toEqual({ keepEarlierReplies: true, staleMode: false });
    expect(await rehydrate(32, 'collapsed')).toEqual({ keepEarlierReplies: true, staleMode: true });
  });

  test('keeps the choice of a store saved since', async () => {
    expect(await rehydrate(33, 'collapsed')).toEqual({ keepEarlierReplies: false, staleMode: true });
  });
});
