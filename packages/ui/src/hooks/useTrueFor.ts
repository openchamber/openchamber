import React from 'react';

import { afterDelay } from '@/lib/timing/afterDelay';

export const useTrueFor = (value: boolean, ms: number): boolean => {
  const [held, setHeld] = React.useState(value);
  if (!value && held) setHeld(false);
  React.useEffect(() => {
    if (!value) return;
    return afterDelay(ms, () => setHeld(true));
  }, [ms, value]);
  return value && held;
};
