import React from "react";
import type { Point, ViewRef } from "nsh";

type RowTarget = { view: ViewRef; label: () => string | undefined };

export interface RowTooltipHandlers {
  moveTo: (target: RowTarget | null) => void;
  close: () => void;
  refreshLabel: () => void;
  startPress: (target: RowTarget | null, point: Point) => void;
  movePress: (point: Point) => void;
  endPress: () => void;
  click: () => boolean;
  contextMenu: () => boolean;
}

export interface RowTooltipContainer {
  observe: (handlers: RowTooltipHandlers) => () => void;
}

const OPEN_DELAY_MS = 300;
const LONG_PRESS_MS = 600;
const LONG_PRESS_CLOSE_MS = 1600;
const MOVE_TOLERANCE = 10;

export function useDelegatedTooltipAnchor(containerRef: React.RefObject<RowTooltipContainer | null>) {
  const [shown, setShown] = React.useState<{ anchor: ViewRef; label: string } | null>(null);
  const closeRef = React.useRef<(() => void) | undefined>(undefined);
  const container = containerRef.current;

  React.useEffect(() => {
    if (!container) return;
    let current: RowTarget | null = null;
    let open = false;
    let suppressClick = false;
    let pressStart: Point | null = null;
    let delay: ReturnType<typeof setTimeout> | undefined;
    let press: ReturnType<typeof setTimeout> | undefined;
    let dismiss: ReturnType<typeof setTimeout> | undefined;

    const close = () => {
      clearTimeout(delay);
      current = null;
      open = false;
      setShown(null);
    };
    const show = (target: RowTarget) => {
      const label = target.label();
      if (label === undefined) {
        close();
        return;
      }
      open = true;
      setShown((previous) => previous?.anchor === target.view && previous.label === label ? previous : { anchor: target.view, label });
    };
    const cancelPress = () => {
      clearTimeout(press);
      pressStart = null;
    };
    closeRef.current = close;
    const release = container.observe({
      close,
      moveTo: (target) => {
        if (target?.view === current?.view) return;
        clearTimeout(delay);
        current = target;
        if (!target) close();
        else if (open) show(target);
        else delay = setTimeout(() => show(target), OPEN_DELAY_MS);
      },
      refreshLabel: () => { if (current && open) show(current); },
      startPress: (target, point) => {
        cancelPress();
        clearTimeout(dismiss);
        suppressClick = false;
        close();
        if (!target) return;
        pressStart = point;
        press = setTimeout(() => {
          if (target.label() === undefined) return;
          suppressClick = true;
          current = target;
          show(target);
        }, LONG_PRESS_MS);
      },
      movePress: (point) => {
        if (pressStart && (Math.abs(point.x - pressStart.x) > MOVE_TOLERANCE || Math.abs(point.y - pressStart.y) > MOVE_TOLERANCE)) cancelPress();
      },
      endPress: () => {
        cancelPress();
        if (!suppressClick) return;
        clearTimeout(dismiss);
        dismiss = setTimeout(() => {
          suppressClick = false;
          close();
        }, LONG_PRESS_CLOSE_MS);
      },
      click: () => {
        if (suppressClick) {
          suppressClick = false;
          return true;
        }
        close();
        return false;
      },
      contextMenu: () => suppressClick,
    });
    return () => {
      closeRef.current = undefined;
      close();
      cancelPress();
      clearTimeout(dismiss);
      release();
    };
  }, [container]);

  return { anchor: shown?.anchor ?? null, label: shown?.label ?? null, close: () => closeRef.current?.() };
}

export function useHoverTooltipAnchor() {
  const [anchor, setAnchor] = React.useState<ViewRef | null>(null);
  const delay = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  React.useEffect(() => () => clearTimeout(delay.current), []);

  return {
    anchor,
    focus: (target: ViewRef) => {
      clearTimeout(delay.current);
      setAnchor(target);
    },
    enter: (target: ViewRef) => {
      clearTimeout(delay.current);
      delay.current = setTimeout(() => setAnchor(target), OPEN_DELAY_MS);
    },
    close: () => {
      clearTimeout(delay.current);
      setAnchor(null);
    },
  };
}
