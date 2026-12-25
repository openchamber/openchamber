import React from 'react';
import { afterPaint, isRunningAfterPaint } from '@/lib/timing/afterPaint';
import { isApplyingServerEvents } from '@/sync/server-event-turn';

const sameFields = <T extends object>(left: T, right: T): boolean => {
  const before = new Map(Object.entries(left));
  return Object.entries(right).every(([key, value]) => Object.is(before.get(key), value));
};

export const useAfterChatPaint = <T extends object>(latest: T, step = 0): T => {
  const shownRef = React.useRef(latest);
  const seenRef = React.useRef(latest);
  const dueRef = React.useRef(false);
  const [, draw] = React.useReducer((count: number) => count + 1, 0);
  const arrivedAtOnce = !sameFields(seenRef.current, latest) && !isApplyingServerEvents() && !isRunningAfterPaint();
  seenRef.current = latest;
  if ((dueRef.current || arrivedAtOnce) && !sameFields(shownRef.current, latest)) shownRef.current = latest;
  dueRef.current = false;
  const waits = !sameFields(shownRef.current, latest);
  React.useEffect(() => waits ? afterPaint(() => {
    dueRef.current = true;
    draw();
  }, step) : undefined, [step, waits]);
  return shownRef.current;
};
