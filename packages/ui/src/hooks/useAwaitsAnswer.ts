import React from 'react';

export function useAwaitsAnswer(listed: boolean) {
  const awaitsRef = React.useRef(true);
  React.useLayoutEffect(() => {
    awaitsRef.current = true;
    return () => {
      awaitsRef.current = false;
    };
  }, []);
  React.useLayoutEffect(() => {
    if (!listed) return;
    awaitsRef.current = true;
    return () => {
      awaitsRef.current = false;
    };
  }, [listed]);
  return awaitsRef;
}
