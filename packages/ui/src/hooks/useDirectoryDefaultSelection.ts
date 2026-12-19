import React from 'react';
import { useLatestRef } from './useLatestRef';

export function useDirectoryDefaultSelection<Defaults>(
  directory: string | undefined,
  resolve: (directory: string) => Promise<Defaults | null>,
  onResolved: (defaults: Defaults | null) => void,
): boolean {
  const latestOnResolved = useLatestRef(onResolved);
  const [settled, setSettled] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!directory) return;
    let current = true;
    const settle = (defaults: Defaults | null) => {
      if (!current) return;
      latestOnResolved.current(defaults);
      setSettled(directory);
    };
    void resolve(directory).then(settle, () => settle(null));
    return () => {
      current = false;
      setSettled(null);
    };
  }, [directory, resolve, latestOnResolved]);
  return Boolean(directory) && settled !== directory;
}
