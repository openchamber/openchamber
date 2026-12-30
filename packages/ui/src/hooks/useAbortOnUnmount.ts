import React from 'react';

export function useAbortOnUnmount(): React.RefObject<AbortController | null> {
  const controller = React.useRef<AbortController | null>(null);
  React.useEffect(() => () => controller.current?.abort(), []);
  return controller;
}
