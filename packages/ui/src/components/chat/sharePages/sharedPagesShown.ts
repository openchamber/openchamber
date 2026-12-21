import { useSharedPagesFeeds } from '@/hooks/useSharedPagesFeeds';

import { hasReceivedPages, useReceivedPagesStore } from './received/receivedPagesStore';
import { hasWaitingAnswers, useWaitingAnswersStore } from './waitingAnswersStore';

export const isSharedPagesSurfaceShown = (): boolean => (
  hasWaitingAnswers(useWaitingAnswersStore.getState()) || hasReceivedPages(useReceivedPagesStore.getState())
);

export function useSharedPagesSurfaceShown(): boolean {
  useSharedPagesFeeds();
  const waiting = useWaitingAnswersStore(hasWaitingAnswers);
  const received = useReceivedPagesStore(hasReceivedPages);
  return waiting || received;
}
