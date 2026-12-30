import React from 'react';

export function useSharedPageActionFit() {
  const row = React.useRef<HTMLDivElement>(null);
  const full = React.useRef<HTMLDivElement>(null);
  const [compact, setCompact] = React.useState(false);
  React.useLayoutEffect(() => {
    const available = row.current;
    const required = full.current;
    if (!available || !required || !globalThis.ResizeObserver) return;
    const fit = () => setCompact(required.getBoundingClientRect().width > available.getBoundingClientRect().width);
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(available);
    observer.observe(required);
    return () => observer.disconnect();
  }, []);
  return { row, full, compact };
}
