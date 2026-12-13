import React from 'react';

import { previewFramesIsolated } from '@/lib/browser/mobileDevTunnel';
import { isCapacitorApp } from '@/lib/platform';

export const usePreviewFramesIsolated = (): boolean | null => {
  const [isolated, setIsolated] = React.useState<boolean | null>(null);
  React.useEffect(() => {
    if (!isCapacitorApp()) {
      setIsolated(true);
      return;
    }
    let cancelled = false;
    void previewFramesIsolated().then((value) => {
      if (!cancelled) setIsolated(value);
    });
    return () => { cancelled = true; };
  }, []);
  return isolated;
};
