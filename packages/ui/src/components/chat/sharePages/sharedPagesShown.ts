import { useSharedPagesFeeds } from '@/hooks/useSharedPagesFeeds';
import { isVSCodeRuntime } from '@/lib/desktop';

import { useReceivedPagesStore } from './received/receivedPagesStore';
import { useSentPagesStore } from './sentPagesStore';

const pagesSupported = (receivedOff: boolean, sentOff: boolean): boolean => !isVSCodeRuntime() && !(receivedOff && sentOff);

export const isSharedPagesSurfaceShown = (): boolean => (
  pagesSupported(useReceivedPagesStore.getState().turnedOff, useSentPagesStore.getState().turnedOff)
);

export function useSharedPagesSurfaceShown(): boolean {
  useSharedPagesFeeds();
  const receivedOff = useReceivedPagesStore((state) => state.turnedOff);
  const sentOff = useSentPagesStore((state) => state.turnedOff);
  return pagesSupported(receivedOff, sentOff);
}
