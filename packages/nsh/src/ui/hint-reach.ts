import { cleanup, inputModality, signal } from "nsh";
import type { MouseEvent, Point, ViewRef } from "nsh";

import { hintPath } from "./hint-path";
import type { Box } from "./hint-path";

const PATH_PAUSE = 80;
const SLOW = 0.1;

type Leaving = { from: Point; at: Point; time: number; landed: boolean; moved: boolean; boxes?: { trigger: Box; hint: Box } };
type Change = (open: boolean) => void;

const lingering = new Set<() => void>();

export const hintLingers = () => lingering.size > 0;

export function closeLingeringHints() {
  for (const close of [...lingering]) close();
}

const boxOf = async (view: ViewRef | null): Promise<Box | null> => {
  const measured = await view?.measure();
  return measured ? { ...measured.pagePosition, ...measured.bounds.size } : null;
};

export function createHintReach({ closeDelay = 0, accepts = () => true }: { closeDelay?: number; accepts?: () => boolean } = {}) {
  const shown = signal(false);
  const covered = signal(false);
  let trigger: ViewRef | null = null;
  let hint: ViewRef | null = null;
  let over = false;
  let byFocus = false;
  let focused = false;
  let marks = 0;
  let onHint = false;
  let leaving: Leaving | null = null;
  let change: Change | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let askTimer: ReturnType<typeof setTimeout> | undefined;
  let coverTimer: ReturnType<typeof setTimeout> | undefined;

  const hide = () => {
    stay();
    onHint = false;
    if (!shown()) return;
    shown.set(false);
    change?.(false);
  };
  const stay = () => {
    clearTimeout(closeTimer);
    leaving = null;
    lingering.delete(hide);
  };
  const closeIn = (delay: number) => {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(hide, delay);
  };
  cleanup(() => {
    stay();
    clearTimeout(askTimer);
    clearTimeout(coverTimer);
  });

  const decide = (state: Leaving, slow: boolean) => {
    if (!state.boxes) return;
    const path = hintPath(state.from, state.at, state.boxes.trigger, state.boxes.hint);
    if (path === "held") clearTimeout(closeTimer);
    else if (path === "away" || slow || state.landed) hide();
    else closeIn(PATH_PAUSE);
  };
  const leave = (event: MouseEvent, landed: boolean) => {
    if (!shown()) return;
    const state: Leaving = { from: event.pagePosition, at: event.pagePosition, time: performance.now(), landed, moved: false };
    leaving = state;
    lingering.add(hide);
    closeIn(closeDelay || PATH_PAUSE);
    if (closeDelay > 0) return;
    void Promise.all([boxOf(trigger), boxOf(hint)]).then(([from, to]) => {
      if (leaving !== state || !from || !to) return;
      state.boxes = { trigger: from, hint: to };
      decide(state, false);
    });
  };

  const reach = {
    open: () => shown() && (byFocus || !covered()),
    hide,
    over: () => over,
    attach: (tell: Change) => { change = tell; },
    focus: {
      onFocus: () => { focused = true; },
      onBlur: () => {
        focused = false;
        if (byFocus && change) reach.ask(false, change);
      },
    },
    menuClosed: () => {
      if (!focused || inputModality() !== "keyboard") return;
      clearTimeout(askTimer);
      askTimer = setTimeout(() => {
        if (!focused || !accepts()) return;
        stay();
        byFocus = true;
        shown.set(true);
        change?.(true);
      }, 0);
    },
    ask: (open: boolean, tell: Change) => {
      change = tell;
      clearTimeout(askTimer);
      if (open) {
        if (!accepts()) return;
        stay();
        if (shown()) return;
        askTimer = setTimeout(() => {
          if (!accepts()) return;
          byFocus = !over;
          shown.set(true);
          if (reach.open()) tell(true);
        }, 0);
      } else {
        askTimer = setTimeout(() => {
          if (!leaving && !onHint) hide();
        }, 0);
      }
    },
    setOverMark: (on: boolean) => {
      marks += on ? 1 : -1;
      clearTimeout(coverTimer);
      if (marks > 0) {
        covered.set(true);
        return;
      }
      coverTimer = setTimeout(() => {
        if (!over && !byFocus) hide();
        covered.set(false);
        if (shown() && !byFocus) change?.(true);
      }, 0);
    },
    triggerRef: (node: ViewRef | null) => { trigger = node; },
    hintRef: (node: ViewRef | null) => { hint = node; },
    trigger: {
      onMouseEnter: () => {
        over = true;
        stay();
      },
      onMouseLeave: (event: MouseEvent) => {
        over = false;
        leave(event, false);
      },
    },
    hint: {
      onMouseEnter: () => {
        onHint = true;
        stay();
      },
      onMouseLeave: (event: MouseEvent) => {
        onHint = false;
        leave(event, true);
      },
    },
    area: {
      onMouseMove: (event: MouseEvent) => {
        const state = leaving;
        if (!state || closeDelay > 0) return;
        const now = performance.now();
        const distance = Math.hypot(event.pagePosition.x - state.at.x, event.pagePosition.y - state.at.y);
        if (distance === 0) return;
        const slow = state.moved && now > state.time && distance / (now - state.time) < SLOW;
        state.moved = true;
        state.at = event.pagePosition;
        state.time = now;
        decide(state, slow);
      },
      onMouseLeave: () => {
        if (leaving && closeDelay === 0) closeIn(PATH_PAUSE);
      },
    },
  };
  return reach;
}

export function createApartHint() {
  const open = signal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let change: Change | undefined;
  cleanup(() => clearTimeout(timer));
  const leave = () => {
    clearTimeout(timer);
    if (!open()) return;
    open.set(false);
    change?.(false);
  };
  return {
    open,
    leave,
    ask: (next: boolean, delay: number, tell: Change) => {
      change = tell;
      clearTimeout(timer);
      const show = () => {
        open.set(next);
        tell(next);
      };
      if (next && hintLingers()) timer = setTimeout(show, delay);
      else if (next || open()) show();
    },
  };
}

export type ApartHint = ReturnType<typeof createApartHint>;
export type HintReach = ReturnType<typeof createHintReach>;
