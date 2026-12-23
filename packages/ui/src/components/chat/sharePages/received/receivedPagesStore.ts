import { create } from 'zustand';

import { isVSCodeRuntime } from '@/lib/desktop';
import { phoneAccountsOn } from '@/lib/account/phoneAccountSwitch';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { fetchReceivedPages, type ReceivedPageItem, type ReceivedPageSender } from '@/lib/received-pages/api';
import { getRuntimeKey, subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';
import { isSharingTurnedOff } from '@/lib/share-pages/api';
import { afterDelay } from '@/lib/timing/afterDelay';
import { takesAnswerNow } from './status';

type WaitingReceivedPage = ReceivedPageItem & { sender: ReceivedPageSender };

type ReceivedPagesState = {
  pages: ReceivedPageItem[] | null;
  waitingForAnswer: WaitingReceivedPage[];
  error: string | null;
  turnedOff: boolean;
};

const emptyFeed: ReceivedPagesState = { pages: null, waitingForAnswer: [], error: null, turnedOff: false };
export const useReceivedPagesStore = create<ReceivedPagesState>()(() => emptyFeed);

let sequence = 0;
let feedKey: string | null = null;
let stopFeed: (() => void) | null = null;
let cancelExpiry: (() => void) | undefined;

const publishPages = (pages: ReceivedPageItem[] | null, turnedOff: boolean, error: string | null = null) => {
  cancelExpiry?.();
  const now = Date.now();
  const waitingForAnswer = (pages ?? []).filter((page): page is WaitingReceivedPage =>
    page.via === 'account' && page.sender !== null && !page.archivedAt && takesAnswerNow(page) && (page.expiresAt === null || page.expiresAt > now));
  useReceivedPagesStore.setState({ pages, waitingForAnswer, error, turnedOff });

  const expiresNext = waitingForAnswer.reduce((next, page) => Math.min(next, page.expiresAt ?? Infinity), Infinity);
  cancelExpiry = expiresNext < Infinity
    ? afterDelay(Math.min(expiresNext - now, 2_147_483_647), () => {
      publishPages(pages, turnedOff, useReceivedPagesStore.getState().error);
    })
    : undefined;
};

const reload = async () => {
  const request = ++sequence;
  try {
    const pages = await fetchReceivedPages();
    if (request === sequence) publishPages(pages, false);
  } catch (error) {
    if (request !== sequence) return;
    const failure = error instanceof Error ? error : new Error(String(error));
    if (isSharingTurnedOff(failure)) publishPages([], true);
    else useReceivedPagesStore.setState({ error: failure.message });
  }
};

export const ensureReceivedPagesFeed = (enterpriseMode: boolean) => {
  if (isVSCodeRuntime()) return;
  const key = `${getRuntimeKey()}\n${enterpriseMode}`;
  if (feedKey === key) return;
  stopFeed?.();
  feedKey = key;
  sequence += 1;
  publishPages(null, false);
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
    sequence += 1;
    publishPages(null, false);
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

export const countWaitingReceivedPages = (state: ReceivedPagesState): number => state.waitingForAnswer.length;

export const reloadReceivedPages = () => { void reload(); };

export const markReceivedPageArchived = (receivedId: string, archivedAt: number | null) => {
  const { pages, turnedOff, error } = useReceivedPagesStore.getState();
  if (!pages) return;
  publishPages(pages.map((page) => (page.receivedId === receivedId ? { ...page, archivedAt } : page)), turnedOff, error);
  void reload();
};
