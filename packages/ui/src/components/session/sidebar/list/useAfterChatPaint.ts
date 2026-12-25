import React from 'react';
import { afterPaint } from '@/lib/timing/afterPaint';
import { isApplyingServerEvents } from '@/sync/server-event-turn';

const sameFields = <T extends object>(left: T, right: T): boolean => (
  (Object.keys(right) as (keyof T)[]).every((key) => Object.is(left[key], right[key]))
);

/**
 * What the list shows of `latest`. One server event batch changes the open chat
 * and this list, and drawing both in one frame drops frames of the chat's
 * animation, so the list follows a frame later. Everything else, the user's own
 * actions included, shows at once. `released` is true in the render that takes
 * a held change; passed on as `follows`, it gives what is worked out from the
 * change a frame of its own.
 */
export const useAfterChatPaint = <T extends object>(latest: T, follows = false): { shown: T; released: boolean } => {
  const shownRef = React.useRef(latest);
  const dueRef = React.useRef(false);
  const [, draw] = React.useReducer((count: number) => count + 1, 0);
  const released = dueRef.current;
  if (!sameFields(shownRef.current, latest) && (released || !(follows || isApplyingServerEvents()))) shownRef.current = latest;
  dueRef.current = false;
  const waits = !sameFields(shownRef.current, latest);
  React.useEffect(() => waits ? afterPaint(() => {
    dueRef.current = true;
    draw();
  }) : undefined, [waits]);
  return { shown: shownRef.current, released };
};
