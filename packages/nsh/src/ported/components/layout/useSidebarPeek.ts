import { reduceMotion } from "nsh";
import type { ViewRef } from "nsh";

import { useLayoutEffect, useRef, useState } from "../../../state/hooks/react";

export type SidebarPeekState = false | "in" | "out";

export interface SidebarPeek {
  state: SidebarPeekState;
  animationMs: number;
  overlayRef: { current: ViewRef | null };
  overlayHandlers: {
    onPointerEnter: () => void;
    onPointerLeave: () => void;
    onAnimationEnd: () => void;
  };
}

type PeekEvent =
  | { type: "move"; pointer: string; buttons: number; fromStart: number; belowHeader: boolean }
  | { type: "window-exit" }
  | { type: "outside-press" }
  | { type: "escape"; composing: boolean; prevented: boolean };

type PeekHost = {
  subscribe: (listener: (event: PeekEvent) => void) => () => void;
  isHeldOpen: (overlay: ViewRef | null) => boolean;
};

export function useSidebarPeek({ enabled, layoutAnimationMs, host }: {
  enabled: boolean;
  layoutAnimationMs: number;
  host: PeekHost;
}): SidebarPeek {
  const [state, setState] = useState<SidebarPeekState>(false);
  const phase = useRef<SidebarPeekState>(false);
  const overlayRef = useRef<ViewRef | null>(null);
  const overlayHandlers = useRef<SidebarPeek["overlayHandlers"]>({
    onPointerEnter: () => {},
    onPointerLeave: () => {},
    onAnimationEnd: () => {},
  });
  const animationMs = reduceMotion() ? 0 : layoutAnimationMs;
  const animated = useRef(animationMs > 0);
  animated.current = animationMs > 0;

  useLayoutEffect(() => {
    const transition = (next: SidebarPeekState) => {
      phase.current = next;
      setState(next);
    };
    if (!enabled) {
      transition(false);
      return;
    }

    let dwell: ReturnType<typeof setTimeout> | undefined;
    let leave: ReturnType<typeof setTimeout> | undefined;
    const cancelDwell = () => {
      clearTimeout(dwell);
      dwell = undefined;
    };
    const cancelLeave = () => {
      clearTimeout(leave);
      leave = undefined;
    };
    const hide = () => {
      cancelDwell();
      cancelLeave();
      transition(phase.current === "in" && animated.current ? "out" : false);
    };
    const scheduleHide = () => {
      cancelLeave();
      leave = setTimeout(() => {
        if (host.isHeldOpen(overlayRef.current)) scheduleHide();
        else hide();
      }, 300);
    };

    overlayHandlers.current.onPointerEnter = () => {
      cancelLeave();
      if (phase.current === "out") transition("in");
    };
    overlayHandlers.current.onPointerLeave = () => {
      if (phase.current === "in") scheduleHide();
    };
    overlayHandlers.current.onAnimationEnd = () => {
      if (phase.current === "out") transition(false);
    };
    const stop = host.subscribe((event) => {
      if (phase.current === "in") {
        if (event.type === "window-exit") scheduleHide();
        if (event.type === "outside-press" || (event.type === "escape" && !event.composing &&
          !event.prevented && !host.isHeldOpen(overlayRef.current))) hide();
        return;
      }
      if (phase.current !== false) return;
      if (event.type === "window-exit") cancelDwell();
      if (event.type !== "move") return;
      if (event.pointer !== "mouse" || event.buttons !== 0 || event.fromStart > 18 || !event.belowHeader) {
        cancelDwell();
      } else {
        dwell ??= setTimeout(() => {
          dwell = undefined;
          transition("in");
        }, 50);
      }
    });
    return () => {
      stop();
      cancelDwell();
      cancelLeave();
      overlayHandlers.current.onPointerEnter = () => {};
      overlayHandlers.current.onPointerLeave = () => {};
      overlayHandlers.current.onAnimationEnd = () => {};
    };
  }, [enabled, host, setState]);

  return { state: enabled ? state : false, animationMs, overlayRef, overlayHandlers: overlayHandlers.current };
}
