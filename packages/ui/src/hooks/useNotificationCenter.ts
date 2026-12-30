import React from 'react';

export const useNotificationOpenState = (enabled: boolean) => {
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    if (!enabled) setOpen(false);
  }, [enabled]);
  return { open: enabled && open, setOpen };
};

export const useRestoreListScroll = (
  listRef: React.RefObject<HTMLDivElement | null>,
  pendingScrollTopRef: React.RefObject<number | null>,
): void => {
  React.useLayoutEffect(() => {
    const scrollTop = pendingScrollTopRef.current;
    const listEl = listRef.current;
    if (scrollTop == null || !listEl) return;
    listEl.scrollTop = scrollTop;
    pendingScrollTopRef.current = null;
  });
};
