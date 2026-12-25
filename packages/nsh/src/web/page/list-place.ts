import type { PageElement } from "./dom";
import type { PageSeam } from "./seam";

export function topIn(element: PageElement, scroller: PageElement): number {
  let top = 0;
  for (let at: PageElement | null = element; at && at !== scroller; at = at.offsetParent) {
    top += at.offsetTop;
    if (at.offsetParent && at.offsetParent !== scroller) top += at.offsetParent.clientTop;
  }
  return top;
}

export const heightOf = (element: PageElement): number => {
  const { height } = element.getBoundingClientRect();
  const laidOut = element.offsetHeight;
  return Math.abs(height - laidOut) < 1 ? height : laidOut;
};

export function scrollerAround(view: PageElement): PageElement | undefined {
  for (let at = view.parentNode; at; at = at.parentNode) {
    if (at.$page?.tag === "scroll" && !at.classList.contains("pg-sx")) return at;
    if (at.classList.contains("pg")) return at;
  }
  return undefined;
}

export function changesAbove(view: PageElement, scroller: PageElement): Set<PageElement> {
  const around = new Set<PageElement>([scroller, ...scroller.children]);
  for (let at = view.parentNode; at && at !== scroller; at = at.parentNode) around.add(at);
  return around;
}

export function createWays(seam: PageSeam) {
  const window = seam.root.ownerDocument.defaultView;
  return {
    smooth: (animated: boolean) => animated && !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    selects(element: PageElement): boolean {
      const selection = window.getSelection();
      return !!selection && !selection.isCollapsed && (element.contains(selection.anchorNode) || element.contains(selection.focusNode));
    },
  };
}
