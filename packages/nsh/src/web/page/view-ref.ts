import type { InputRef, ScrollRef, ViewRef } from "nsh";

import type { PageElement } from "./dom";
import { focusElement } from "./focus";
import { laidOut } from "./laid-out";
import { lacks } from "./lacks";
import { animateLayout } from "./motion";
import { placeIn } from "./place";
import type { PageSeam } from "./seam";
import { clearSelection, selectAll } from "./selection";
import { isField, whenConnected } from "./walk";

export type PageRef = InputRef & ScrollRef;

const elements = new WeakMap<ViewRef, PageElement>();
export const elementOf = (ref: ViewRef): PageElement | undefined => elements.get(ref);
export const refersTo = (ref: ViewRef, element: PageElement): void => { elements.set(ref, element); };

export function nameRef(ref: ViewRef, element: PageElement): void {
  elements.set(ref, element);
}

export function viewRef(element: PageElement, seam: PageSeam): ViewRef {
  const facts = element.$page!;
  if (facts.ref) return facts.ref;
  const ref: PageRef = {
    focus: () => focusElement(element),
    blur: () => element.blur(),
    clearSelection: () => clearSelection(element),
    selectAll: () => isField(element) ? element.select?.() : selectAll(element),
    setSelection: (start, end = start) => element.setSelectionRange?.(start, end),
    insertText: () => lacks("insertText"),
    commitComposition: () => lacks("commitComposition"),
    zoomTo: () => lacks("zoomTo"),
    animateLayout: (transition) => animateLayout(element, transition),
    measure: async () => {
      await Promise.resolve();
      if (!element.isConnected) return null;
      const box = laidOut(element);
      const page = seam.root.getBoundingClientRect();
      return { bounds: { origin: placeIn(element), size: { width: box.width, height: box.height } }, pagePosition: { x: box.left - page.left, y: box.top - page.top } };
    },
    reveal: (options) => void whenConnected(element, () => element.scrollIntoView({ block: options?.vertical ?? "start", inline: options?.horizontal ?? "nearest", behavior: options?.animated === false ? "instant" : "smooth" })),
    scrollTo: (to) => element.scrollTo({ left: to.x, top: to.y, behavior: to.animated === false ? "instant" : "smooth" }),
    scrollToEnd: (options) => element.scrollTo({ top: element.scrollHeight, behavior: options?.animated === false ? "instant" : "smooth" }),
  };
  elements.set(ref, element);
  return facts.ref = ref;
}
