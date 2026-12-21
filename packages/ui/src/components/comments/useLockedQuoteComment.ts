import React from 'react';

export interface LockedQuoteComment {
  key: string;
  quote: string;
  anchor: { x: number; y: number };
}

export function useLockedQuoteComment() {
  const [anchor, setAnchor] = React.useState<{ x: number; y: number } | null>(null);
  const [locked, setLocked] = React.useState<LockedQuoteComment | null>(null);
  const commenting = React.useRef(false);
  const open = React.useCallback(() => {
    commenting.current = true;
  }, []);
  const close = React.useCallback(() => {
    commenting.current = false;
    setLocked(null);
    setAnchor(null);
  }, []);
  const onDirtyChange = React.useCallback((dirty: boolean, snapshot: () => LockedQuoteComment | null) => {
    setLocked((current) => (dirty ? (current ?? snapshot()) : null));
  }, []);
  return { anchor, setAnchor, locked, commenting, open, close, onDirtyChange };
}
