import type { ViewRef } from "nsh";

import type { PageEvent } from "./dom";
import { elementOf } from "./view-ref";

declare module "./dom" {
  interface PageEvent {
    changedTouches?: readonly { readonly clientX: number; readonly clientY: number }[];
  }
}

export function onFingerLift(view: ViewRef, lifted: (by: { x: number; y: number }) => void): boolean {
  const element = elementOf(view);
  if (!element) return false;
  let start: { clientX: number; clientY: number } | undefined;
  element.addEventListener("touchstart", ({ changedTouches }: PageEvent) => { start = changedTouches?.[0]; }, { capture: true, passive: true });
  element.addEventListener("touchend", ({ changedTouches }: PageEvent) => {
    const end = changedTouches?.[0];
    if (start && end) lifted({ x: end.clientX - start.clientX, y: end.clientY - start.clientY });
    start = undefined;
  }, { capture: true, passive: true });
  element.addEventListener("touchcancel", () => { start = undefined; }, { capture: true, passive: true });
  return true;
}
