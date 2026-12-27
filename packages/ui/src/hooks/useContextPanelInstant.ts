import React from 'react';
import { onNextPaint } from '@/lib/timing/onNextPaint';
import { useUIStore } from '@/stores/useUIStore';

export const useContextPanelInstant = (directoryKey: string | null, chatCovered: boolean): boolean => {
  const coveredRef = React.useRef(chatCovered);
  const coverChanged = coveredRef.current !== chatCovered;
  React.useLayoutEffect(() => {
    coveredRef.current = chatCovered;
  }, [chatCovered]);

  const sharesPanels = useUIStore((state) => state.sharedContextPanels !== null);
  const shownDirectoryRef = React.useRef<string | null>(directoryKey);
  const directoryChanged = !sharesPanels && shownDirectoryRef.current !== directoryKey;
  React.useLayoutEffect(() => {
    if (shownDirectoryRef.current === directoryKey) return;
    shownDirectoryRef.current = null;
    return onNextPaint(() => { shownDirectoryRef.current = directoryKey; });
  }, [directoryKey]);

  return coverChanged || directoryChanged;
};
