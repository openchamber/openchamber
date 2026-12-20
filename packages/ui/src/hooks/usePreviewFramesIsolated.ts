import React from 'react';

import { previewFramesIsolated } from '@/lib/browser/mobileDevTunnel';
import { isCapacitorApp } from '@/lib/platform';

let answered: boolean | null = null;

export const usePreviewFramesIsolated = (): boolean | null => {
  const [isolated, setIsolated] = React.useState<boolean | null>(() => (isCapacitorApp() ? answered : true));
  React.useEffect(() => {
    if (isolated !== null) return;
    let cancelled = false;
    void previewFramesIsolated().then((value) => {
      answered = value;
      if (!cancelled) setIsolated(value);
    });
    return () => { cancelled = true; };
  }, [isolated]);
  return isolated;
};
