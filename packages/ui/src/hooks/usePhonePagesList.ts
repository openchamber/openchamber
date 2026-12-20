import React from 'react';

import type { ReceivedPageItem } from '@/lib/received-pages/api';

export function usePhonePagesList(): ReceivedPageItem[] | null {
  const [pages, setPages] = React.useState<ReceivedPageItem[] | null>(null);
  React.useEffect(() => {
    let live = true;
    let stop: (() => void) | null = null;
    void import('@/lib/account/phonePagesNative').then(({ phonePages, syncPhonePages }) => {
      if (!live) return;
      const read = () => phonePages().list().then((next) => { if (live) setPages(next); }, () => { if (live) setPages([]); });
      stop = phonePages().subscribe(() => { void read(); });
      void read();
      void syncPhonePages();
    });
    return () => {
      live = false;
      stop?.();
    };
  }, []);
  return pages;
}
