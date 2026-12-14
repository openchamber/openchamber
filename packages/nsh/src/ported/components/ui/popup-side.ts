import { useLayoutEffect, useState } from "../../../state/hooks/react";
import { choosePopupSide, type PopupSide } from "../../../ui/popup-side";

export { choosePopupSide, type PopupSide };

type Edges = { top: number; bottom: number };
export type PopupSideLayout = {
  trigger: Edges;
  viewport: Edges;
  main?: Edges;
};

export function usePopupSideOnOpen(
  open: boolean,
  triggerRef: { current: PopupSideLayout | null },
  preferred: PopupSide = "bottom",
): PopupSide {
  const [side, setSide] = useState(preferred);
  useLayoutEffect(() => {
    const layout = triggerRef.current;
    if (!open || !layout) return;
    const { trigger, viewport, main } = layout;
    setSide(choosePopupSide(preferred, trigger, {
      top: Math.max(viewport.top, main?.top ?? viewport.top),
      bottom: Math.min(viewport.bottom, main?.bottom ?? viewport.bottom),
    }));
  }, [open, preferred, triggerRef]);
  return side;
}

export const commandSearchAtBottomClass = "flex-col-reverse";
