import type { PageElement, PageEvent, PageRect, PageWindow } from "../dom";
import { pageSeam } from "../seam";
import { isInDialog } from "./strokes";

const QUEUED_MS = 1000;
const PRESS = ["pointerdown", "mousedown", "touchstart", "pointerup", "mouseup", "touchend", "pointercancel", "click"] as const;

type Page = Pick<PageWindow, "addEventListener" | "removeEventListener">;
type Clock = { readonly now: () => number; readonly afterFrame: (run: () => void) => void; readonly later: (run: () => void, ms: number) => void };

export function createEarlyField(page: Page, area: () => PageElement | null, { now, afterFrame, later }: Clock) {
  let box: PageRect | null = null;
  let isWatching = false;
  let isOver = false;
  let isHeld = false;
  let isLate = false;
  let drawnAt = Infinity;
  let focus = () => {};

  const read = () => {
    const field = isWatching ? area() : null;
    if (field?.isConnected) box = field.getBoundingClientRect();
  };
  const moved = ({ target }: PageEvent) => { if (area()?.contains(target)) read(); };
  const leave = () => {
    isWatching = false;
    page.removeEventListener("pointermove", moved, true);
  };

  const isMeant = (event: PageEvent) => {
    const { clientX: x, clientY: y, target } = event;
    return box !== null && event.button === 0 && event.timeStamp <= drawnAt
      && x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height
      && !area()?.contains(target) && !isInDialog(target);
  };
  const stop = () => { for (const type of PRESS) page.removeEventListener(type, pressed, true); };
  const release = () => {
    isHeld = false;
    if (isLate) stop();
  };
  const pressed = (event: PageEvent) => {
    if (event.type === "pointerdown") {
      isHeld = isMeant(event);
      if (!isHeld && event.timeStamp > drawnAt) return stop();
    }
    if (!isHeld || (event.type === "click" && event.detail === 0)) return;
    if (event.type === "pointercancel") return release();
    event.stopImmediatePropagation();
    if (event.type === "mousedown") {
      event.preventDefault();
      focus();
    } else if (event.type === "click") {
      event.preventDefault();
      release();
    }
  };

  return {
    watch(): (() => void) | undefined {
      if (isOver) return;
      if (!isWatching) page.addEventListener("pointermove", moved, true);
      isWatching = true;
      afterFrame(read);
      return leave;
    },
    chatShown(focusField: () => void) {
      if (isOver) return;
      isOver = true;
      leave();
      if (!box) return;
      focus = focusField;
      for (const type of PRESS) page.addEventListener(type, pressed, true);
      afterFrame(() => {
        drawnAt = now();
        later(() => {
          isLate = true;
          if (!isHeld) stop();
        }, QUEUED_MS);
      });
    },
  };
}

let early: ReturnType<typeof createEarlyField> | null = null;

export function watchEarlyField(): (() => void) | undefined {
  const root = pageSeam()?.root;
  if (!root) return;
  early ??= createEarlyField(root.ownerDocument.defaultView, () => root.querySelector("[data-testid=chat-input]"), {
    now: () => performance.now(),
    afterFrame: (run) => { requestAnimationFrame(() => { setTimeout(run, 0); }); },
    later: (run, ms) => { setTimeout(run, ms); },
  });
  return early.watch();
}

export function firstChatShown(focus: () => void): void {
  early?.chatShown(focus);
}
