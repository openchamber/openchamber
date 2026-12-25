import { cleanup, context } from "nsh";
import type { ViewProps } from "nsh";

export const RowPreviewMark = context<((over: boolean) => void) | null>(null);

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
