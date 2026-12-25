import { cleanup, context, signal } from "nsh";
import type { ViewProps } from "nsh";

export const RowPreviewMark = context<((over: boolean) => void) | null>(null);

export function useRowPreview() {
  const open = signal(false);
  let asked: "hover" | "focus" | null = null;
  let marks = 0;
  let opening: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(opening));
  const settle = () => {
    clearTimeout(opening);
    if (asked === "focus" || (asked === "hover" && marks === 0)) opening = setTimeout(() => open.set(true), 0);
    else open.set(false);
  };
  const ask = (by: "hover" | "focus" | null) => {
    asked = by;
    settle();
  };
  return {
    open,
    show: (by: "hover" | "focus") => ask(by),
    close: () => ask(null),
    setOverMark: (over: boolean) => {
      marks += over ? 1 : -1;
      settle();
    },
  };
}

export function useMarkOverRowPreview(): Pick<ViewProps, "onMouseEnter" | "onMouseLeave"> {
  const report = RowPreviewMark();
  if (!report) return {};
  let over = false;
  const set = (next: boolean) => {
    if (over === next) return;
    over = next;
    report(next);
  };
  cleanup(() => set(false));
  return { onMouseEnter: () => set(true), onMouseLeave: () => set(false) };
}
