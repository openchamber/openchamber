import { create } from 'zustand';

import { isVSCodeRuntime } from '@/lib/desktop';
import { phoneAccountsOn } from '@/lib/account/phoneAccountSwitch';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { fetchReceivedPages, type ReceivedPageItem } from '@/lib/received-pages/api';
import { getRuntimeKey, subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';
import { isSharingTurnedOff } from '@/lib/share-pages/api';

type ReceivedPagesState = {
  pages: ReceivedPageItem[] | null;
  error: string | null;
  turnedOff: boolean;
};

export const useReceivedPagesStore = create<ReceivedPagesState>()(() => ({ pages: null, error: null, turnedOff: false }));

let sequence = 0;
let feedKey: string | null = null;
let stopFeed: (() => void) | null = null;

const reload = async () => {
  const request = ++sequence;
  try {
    const pages = await fetchReceivedPages();
    if (request === sequence) useReceivedPagesStore.setState({ pages, error: null, turnedOff: false });
  } catch (error) {
    if (request !== sequence) return;
    const failure = error instanceof Error ? error : new Error(String(error));
    useReceivedPagesStore.setState(isSharingTurnedOff(failure)
      ? { pages: [], error: null, turnedOff: true }
      : { error: failure.message });
  }
};

export const ensureReceivedPagesFeed = (enterpriseMode: boolean) => {
  if (isVSCodeRuntime()) return;
  const key = `${getRuntimeKey()}\n${enterpriseMode}`;
  if (feedKey === key) return;
  stopFeed?.();
  feedKey = key;
  sequence += 1;
  useReceivedPagesStore.setState({ pages: null, error: null, turnedOff: false });
  void reload();
  let connected = false;
  const stopEvents = subscribeOpenchamberEvents((event) => {
    if (event.type === 'event-stream-ready') {
      if (connected || useReceivedPagesStore.getState().pages === null) void reload();
      connected = true;
    }
    if (event.type === 'received-page-changed') void reload();
  });
  const stopSwitch = subscribeRuntimeEndpointWillChange(() => {
    stopFeed?.();
    stopFeed = null;
    feedKey = null;
  });
  let stopPhone = () => {};
  if (phoneAccountsOn()) {
    void import('@/lib/account/phonePagesNative').then(({ phonePages }) => {
      if (feedKey !== key) return;
      stopPhone = phonePages().subscribe(() => { void reload(); });
    });
  }
  stopFeed = () => {
    stopEvents();
    stopSwitch();
    stopPhone();
  };
};

export const hasReceivedPages = (state: ReceivedPagesState): boolean => !state.turnedOff && (state.pages?.length ?? 0) > 0;

export const reloadReceivedPages = () => { void reload(); };
