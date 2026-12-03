import { afterEach, describe, expect, test } from 'bun:test';
import { useUIStore } from './useUIStore';

const originalOptions = useUIStore.persist.getOptions();
const originalState = useUIStore.getState();
afterEach(() => {
  useUIStore.persist.setOptions(originalOptions);
  useUIStore.setState(originalState, true);
});

const rehydrate = async (version: number, activityRenderMode: string) => {
  const { keepEarlierReplies: _unset, ...initial } = useUIStore.getInitialState();
  useUIStore.setState({ keepEarlierReplies: false });
  useUIStore.persist.setOptions({ storage: {
    getItem: () => ({ version, state: JSON.parse(JSON.stringify({ ...initial, activityRenderMode })) }),
    setItem: () => undefined,
    removeItem: () => undefined,
  } });
  await useUIStore.persist.rehydrate();
  const state = useUIStore.getState();
  return { keepEarlierReplies: state.keepEarlierReplies, staleMode: 'activityRenderMode' in state };
};

describe('removed activity modes', () => {
  test('folds earlier replies for a new user', () => {
    expect(useUIStore.getInitialState().keepEarlierReplies).toBe(false);
  });

  test('keeps earlier replies open for a store saved in Show notes mode', async () => {
    expect(await rehydrate(30, 'text')).toEqual({ keepEarlierReplies: true, staleMode: false });
  });

  test('leaves earlier replies folded for a store saved in any other mode', async () => {
    expect(await rehydrate(30, 'summary')).toEqual({ keepEarlierReplies: false, staleMode: false });
    expect(await rehydrate(30, 'collapsed')).toEqual({ keepEarlierReplies: false, staleMode: false });
  });
});
