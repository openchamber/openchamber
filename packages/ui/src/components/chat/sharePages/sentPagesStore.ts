import { create } from 'zustand';

import { isVSCodeRuntime } from '@/lib/desktop';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { fetchSentPages, isSharingTurnedOff, type SentPageItem } from '@/lib/share-pages/api';
import { getRuntimeKey, subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';

type SentPagesState = {
  pages: SentPageItem[] | null;
  error: string | null;
  turnedOff: boolean;
};

export const useSentPagesStore = create<SentPagesState>()(() => ({ pages: null, error: null, turnedOff: false }));

let sequence = 0;
let feedKey: string | null = null;
let stopFeed: (() => void) | null = null;

const reload = async () => {
  const request = ++sequence;
  try {
    const pages = await fetchSentPages();
    if (request === sequence) useSentPagesStore.setState({ pages, error: null, turnedOff: false });
  } catch (error) {
    if (request !== sequence) return;
    const failure = error instanceof Error ? error : new Error(String(error));
    useSentPagesStore.setState(isSharingTurnedOff(failure)
      ? { pages: [], error: null, turnedOff: true }
      : { error: failure.message });
  }
};

export const ensureSentPagesFeed = (enterpriseMode: boolean) => {
  if (isVSCodeRuntime()) return;
  const key = `${getRuntimeKey()}\n${enterpriseMode}`;
  if (feedKey === key) return;
  stopFeed?.();
  feedKey = key;
  sequence += 1;
  useSentPagesStore.setState({ pages: null, error: null, turnedOff: false });
  void reload();
  let connected = false;
  const stopEvents = subscribeOpenchamberEvents((event) => {
    if (event.type === 'event-stream-ready') {
      if (connected || useSentPagesStore.getState().pages === null) void reload();
      connected = true;
    }
    if (event.type === 'share-page-changed') void reload();
  });
  const stopSwitch = subscribeRuntimeEndpointWillChange(() => {
    stopFeed?.();
    stopFeed = null;
    feedKey = null;
    sequence += 1;
    useSentPagesStore.setState({ pages: null, error: null, turnedOff: false });
  });
  stopFeed = () => {
    stopEvents();
    stopSwitch();
  };
};

export const reloadSentPages = () => { void reload(); };

export const markSentPageArchived = (sessionId: string, callId: string, archivedAt: number | null) => {
  useSentPagesStore.setState((state) => ({
    pages: state.pages?.map((page) => (page.sessionId === sessionId && page.callId === callId ? { ...page, archivedAt } : page)) ?? null,
  }));
  void reload();
};
