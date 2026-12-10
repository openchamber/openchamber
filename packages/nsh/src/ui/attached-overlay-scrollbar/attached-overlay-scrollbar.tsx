import { OverlayScroll } from "../overlay-scrollbar/overlay-scrollbar";
import type { OverlayScrollProps, ScrollTargetBindings } from "../overlay-scrollbar/overlay-scrollbar";
import type { JSX } from "nsh";

type AttachedProps = Omit<OverlayScrollProps, "children" | "followTargetBounds" | "renderTarget" | "contentClass" | "scrollClass" | "fitContent"> & {
  renderTarget: (bindings: ScrollTargetBindings) => JSX.Element;
};

export function AttachedOverlayScrollbar(props: AttachedProps) {
  return <OverlayScroll {...props} />;
}

export function PopupOverlayScrollbar(props: AttachedProps) {
  return <OverlayScroll {...props} followTargetBounds />;
}
