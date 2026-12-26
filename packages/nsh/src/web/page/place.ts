import type { PageElement } from "./dom";

export type Place = { x: number; y: number };

export function placeIn(element: PageElement): Place {
  const { offsetParent: around, offsetLeft, offsetTop } = element;
  let parent = element.parentNode;
  while (parent && parent !== around && !parent.offsetParent) parent = parent.parentNode;
  if (!parent || !around || around === parent || parent.offsetParent !== around) return { x: offsetLeft, y: offsetTop };
  return { x: offsetLeft - parent.offsetLeft - parent.clientLeft, y: offsetTop - parent.offsetTop - parent.clientTop };
}
