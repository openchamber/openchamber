import { expect } from "nsh/test";
import type { App } from "nsh/test";

/** Whether React's box has no area, after checking that NSH draws none there either.
 * React lists such a box as 0 px. NSH keeps no layout for it, so it does not count as shown. */
export function isEmptyInBoth(app: App, id: string, react: { bounds: { width: number; height: number } }): boolean {
  if (react.bounds.width > 0 && react.bounds.height > 0) return false;
  const drawn = app.layout(`id:${id}`);
  expect({ id, area: drawn ? drawn.width * drawn.height : 0 }).toEqual({ id, area: 0 });
  return true;
}
