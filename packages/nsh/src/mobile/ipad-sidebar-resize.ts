import { cleanup, effect, reduceMotion, signal, untracked } from "nsh";
import type { GestureResponderEvent } from "nsh";

import { localStorage, storageReady } from "../state/storage";

export const IPAD_LEFT_SIDEBAR_WIDTH = 320;
export const IPAD_RIGHT_SIDEBAR_WIDTH = 380;
export const IPAD_WORKSPACE_SIDEBAR_MAX_WIDTH = 900;

const MIN_WIDTH = 280;
const MAX_WIDTH = 560;
const PANEL_SLIDE_MS = 200;

type Side = "left" | "right";

type SidebarResizeOptions = {
  side: Side;
  storageKey: string;
  defaultWidth: number;
  maxWidth?: number;
  direction: () => "ltr" | "rtl";
};

export function createIpadSidebarResize({ side, storageKey, defaultWidth, maxWidth = MAX_WIDTH, direction }: SidebarResizeOptions) {
  const clamp = (value: number) => Math.min(maxWidth, Math.max(MIN_WIDTH, Math.round(value)));
  const readWidth = () => {
    const stored = Number.parseInt(localStorage.getItem(storageKey) ?? "", 10);
    return Number.isFinite(stored) ? clamp(stored) : defaultWidth;
  };
  const width = signal(readWidth());
  const isResizing = signal(false);
  let drag: { id: number; x: number; width: number; sign: number } | undefined;
  let mayRestore = true;
  void storageReady.then(() => {
    if (mayRestore) width.set(readWidth());
  });
  cleanup(() => { mayRestore = false; });

  const start = (event: GestureResponderEvent) => {
    if (drag) return;
    mayRestore = false;
    drag = {
      id: event.identifier,
      x: event.pageX,
      width: untracked(width),
      sign: (side === "left" ? 1 : -1) * (direction() === "rtl" ? -1 : 1),
    };
    isResizing.set(true);
  };
  const move = (event: GestureResponderEvent) => {
    if (drag?.id !== event.identifier) return;
    const next = clamp(drag.width + (event.pageX - drag.x) * drag.sign);
    if (next !== untracked(width)) width.set(next);
  };
  const finish = (event: GestureResponderEvent) => {
    if (drag?.id !== event.identifier) return;
    drag = undefined;
    isResizing.set(false);
    localStorage.setItem(storageKey, String(clamp(untracked(width))));
  };
  return { width, isResizing, handleProps: { onPointerDown: start, onPointerMove: move, onPointerUp: finish, onPointerCancel: finish } };
}

export function createIpadPanelSlide(open: () => boolean) {
  const mounted = signal(untracked(open));
  effect(() => {
    if (open()) {
      mounted.set(true);
      return;
    }
    if (!untracked(mounted)) return;
    if (reduceMotion()) {
      mounted.set(false);
      return;
    }
    const timer = setTimeout(() => mounted.set(false), PANEL_SLIDE_MS);
    return () => clearTimeout(timer);
  });
  return { placed: () => open() || mounted(), inPlace: open };
}
