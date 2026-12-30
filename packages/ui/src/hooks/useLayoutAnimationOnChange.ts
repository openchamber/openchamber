import React from 'react';
import { beginLayoutAnimation } from '@/lib/layoutAnimation';

export const useLayoutAnimationOnChange = (value: boolean, durationMs: number): void => {
  const previous = React.useRef(value);
  React.useLayoutEffect(() => {
    if (previous.current === value) return;
    previous.current = value;
    beginLayoutAnimation(durationMs);
  }, [durationMs, value]);
};
