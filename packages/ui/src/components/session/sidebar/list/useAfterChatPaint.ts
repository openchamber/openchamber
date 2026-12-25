import React from 'react';
import { afterPaint, isRunningAfterPaint } from '@/lib/timing/afterPaint';
import { isApplyingServerEvents } from '@/sync/server-event-turn';

const sameFields = <T extends object>(left: T, right: T): boolean => (
  (Object.keys(right) as (keyof T)[]).every((key) => Object.is(left[key], right[key]))
);

/**
 * What the list shows of `latest`. One server event batch changes the open chat
 * and this list, and drawing both in one frame drops frames of the chat's
 * animation, so the list follows a frame later. Everything else, the user's own
 * actions included, shows at once. What a held change leads to further down
 * waits for a frame of its own in turn. `step` is its place in that order: with
 * changes coming every frame, one is drawn to the end before the next begins.
 */
export const useAfterChatPaint = <T extends object>(latest: T, step = 0): T => {
  const shownRef = React.useRef(latest);
  const seenRef = React.useRef(latest);
  const dueRef = React.useRef(false);
  const [, draw] = React.useReducer((count: number) => count + 1, 0);
  // Decided when a change arrives: a render for another reason must not let a held change through.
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
