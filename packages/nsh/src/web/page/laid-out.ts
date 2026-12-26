import type { PageElement, PageRect } from "./dom";

declare module "./dom" {
  interface PageStyle {
    transform: string;
    translate: string;
    scale: string;
    transformOrigin: string;
  }
}

export type Way = { from: number; move: number; scale: number };
type Moved = { left: number; top: number; across: Way; down: Way };

const numbers = (text: string): number[] => (text.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);

function movedBy(element: PageElement): Moved | undefined {
  const { transform, translate, scale, transformOrigin } = element.ownerDocument.defaultView.getComputedStyle(element);
  if (transform === "none" && translate === "none" && scale === "none") return undefined;
  const matrix = numbers(transform.slice(transform.indexOf("(")));
  const [a = 1, skewY = 0, skewX = 0, d = 1, x = 0, y = 0] = matrix.length === 6 ? matrix : [];
  const turned = skewX !== 0 || skewY !== 0;
  const [scaleX = 1, scaleY = scaleX] = numbers(scale);
  const [fromX = 0, fromY = 0] = numbers(transformOrigin);
  const [moveX = "0px", moveY = "0px"] = translate.split(" ");
  const length = (text: string, whole: number) => (Number.parseFloat(text) || 0) * (text.endsWith("%") ? whole / 100 : 1);
  const { left, top } = element.getBoundingClientRect();
  return {
    left, top,
    across: { from: fromX, move: length(moveX, element.offsetWidth) + x * scaleX, scale: (turned ? 1 : a) * scaleX || 1 },
    down: { from: fromY, move: length(moveY, element.offsetHeight) + y * scaleY, scale: (turned ? 1 : d) * scaleY || 1 },
  };
}

export function undo(before: (at: number) => number, start: number, { from, move, scale }: Way): (at: number) => number {
  const origin = before(start) - move + from * scale;
  return (at) => origin + (before(at) - origin - move) / scale;
}

export function laidOut(element: PageElement): PageRect {
  const outerFirst: Moved[] = [];
  for (let node: PageElement | null = element; node && !node.classList.contains("pg"); node = node.parentNode) {
    const moved = movedBy(node);
    if (moved) outerFirst.unshift(moved);
  }
  const { left, top, width, height } = element.getBoundingClientRect();
  let x = (at: number) => at;
  let y = x;
  for (const moved of outerFirst) {
    x = undo(x, moved.left, moved.across);
    y = undo(y, moved.top, moved.down);
  }
  return { left: x(left), top: y(top), width: x(left + width) - x(left), height: y(top + height) - y(top) };
}
