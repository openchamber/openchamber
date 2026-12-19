import { computed, effect, signal, untracked, windowSize, type ViewRef } from "nsh";

export type PopupSide = "top" | "bottom";

const MIN_ROOM = 240;

export function choosePopupSide(
  preferred: PopupSide,
  trigger: { top: number; bottom: number },
  bounds: { top: number; bottom: number },
): PopupSide {
  const room = { top: trigger.top - bounds.top, bottom: bounds.bottom - trigger.bottom };
  const other = preferred === "top" ? "bottom" : "top";
  return room[preferred] < MIN_ROOM && room[other] > room[preferred] ? other : preferred;
}

export function createPopupSide(
  open: () => boolean,
  main: (() => ViewRef | null) | null,
  preferred: PopupSide,
) {
  let trigger: ViewRef | null = null;
  const placed = signal<PopupSide | null>(null);
  effect(() => {
    if (!open()) {
      placed.set(null);
      return;
    }
    let current = true;
    const boundary = untracked(() => main?.());
    void Promise.all([trigger?.measure(), boundary?.measure()])
      .then(([at, within]) => {
        if (!current) return;
        const bottom = untracked(windowSize).height;
        placed.set(at ? choosePopupSide(
          preferred,
          { top: at.pagePosition.y, bottom: at.pagePosition.y + at.bounds.size.height },
          { top: Math.max(0, within?.pagePosition.y ?? 0), bottom: Math.min(bottom, within ? within.pagePosition.y + within.bounds.size.height : bottom) },
        ) : preferred);
      })
      .catch(() => { if (current) placed.set(preferred); });
    return () => { current = false; };
  });
  return {
    side: computed(() => placed() ?? preferred),
    ready: computed(() => placed() !== null),
    ref: (node: ViewRef | null) => { trigger = node; },
  };
}

export function onPopupClosed(open: () => boolean, closed: (wasOpen: boolean) => void) {
  let wasOpen = false;
  effect(() => {
    const now = open();
    if (!now) closed(wasOpen);
    wasOpen = now;
  });
}
