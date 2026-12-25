import React from 'react';

import { afterDelay } from '@/lib/timing/afterDelay';

/** True from mount or once `value` has stayed true for `ms`; false in the same render `value` turns false. */
export const useTrueFor = (value: boolean, ms: number): boolean => {
  const [held, setHeld] = React.useState(value);
  if (!value && held) setHeld(false);
  React.useEffect(() => {
    if (!value) return;
    return afterDelay(ms, () => setHeld(true));
  }, [ms, value]);
  return value && held;
};
