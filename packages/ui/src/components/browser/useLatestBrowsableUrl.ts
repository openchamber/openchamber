import * as React from 'react';

import { resolveBrowsableUrl } from '@/lib/browser/devTunnel';

type ResolveLatest = (url: string, onTarget: (target: string) => void, onError: (error: unknown) => void) => void;

export const useLatestBrowsableUrl = (directory: string): ResolveLatest => {
  const requestRef = React.useRef(0);
  React.useEffect(() => () => { requestRef.current += 1; }, []);
  return React.useCallback((url, onTarget, onError) => {
    const request = ++requestRef.current;
    const isLatest = () => request === requestRef.current;
    void resolveBrowsableUrl(url, directory)
      .then((target) => { if (isLatest()) onTarget(target); })
      .catch((error: unknown) => { if (isLatest()) onError(error); });
  }, [directory]);
};
