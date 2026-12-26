import React from 'react';
import { afterDelay } from '@/lib/timing/afterDelay';

export function useTransientFlag(ms = 2000): [boolean, () => void] {
  const [raised, setRaised] = React.useState(false);
  const cancel = React.useRef<(() => void) | null>(null);
  React.useEffect(() => () => cancel.current?.(), []);
  const raise = React.useCallback(() => {
    setRaised(true);
    cancel.current?.();
    cancel.current = afterDelay(ms, () => setRaised(false));
  }, [ms]);
  return [raised, raise];
}
