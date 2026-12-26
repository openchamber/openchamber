import React from 'react';

export const usePendingWork = (): readonly [boolean, (work: Promise<unknown>) => void] => {
  const [work, setWork] = React.useState<Promise<unknown> | null>(null);
  const track = React.useCallback((next: Promise<unknown>) => {
    const settle = () => setWork((current) => (current === next ? null : current));
    setWork(next);
    void next.then(settle, settle);
  }, []);
  return [work !== null, track];
};
