import React from 'react';

export const useRevealWhileOpen = <T extends HTMLElement>(open: boolean, hasContent: boolean): React.RefObject<T | null> => {
  const ref = React.useRef<T | null>(null);
  React.useLayoutEffect(() => {
    if (open) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [open, hasContent]);
  return ref;
};
