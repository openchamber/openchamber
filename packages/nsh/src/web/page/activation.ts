import type { PageElement, Values } from "./dom";
import { fieldsOf, isNumber } from "./guards";

const EDGE = 20;
const AWAY = new Map([["left", "right"], ["right", "left"], ["top", "down"], ["bottom", "up"]]);

export function wayOf(activation: Values): string | undefined {
  return AWAY.get(String(activation.edge)) ?? (activation.direction == null ? undefined : String(activation.direction));
}

export function decide(activation: Values, dx: number, dy: number): boolean | undefined {
  const { activeOffsetX: ax, activeOffsetY: ay, failOffsetX: fx, failOffsetY: fy } = activation;
  const past = (limit: Values[string], distance: number) => isNumber(limit) && Math.abs(distance) > limit;
  if (past(fx, dx) || past(fy, dy)) return false;
  const way = wayOf(activation);
  if (!way) return (ax == null && ay == null ? Math.hypot(dx, dy) > 10 : past(ax, dx) || past(ay, dy)) || undefined;
  const horizontal = way === "left" || way === "right";
  const along = (way === "right" || way === "down" ? 1 : -1) * (horizontal ? dx : dy);
  const across = Math.abs(horizontal ? dy : dx);
  const given = horizontal ? ax : ay;
  const limit = isNumber(given) ? given : 10;
  if (along > limit && along >= across) return true;
  return -along > limit || ((horizontal ? fy : fx) == null && across > limit && across > along) ? false : undefined;
}

export function startsAt(activation: Values | undefined, x: number, y: number, root: PageElement): boolean {
  switch (activation?.edge) {
    case "left": return x <= EDGE;
    case "right": return x >= root.clientWidth - EDGE;
    case "top": return y <= EDGE;
    case "bottom": return y >= root.clientHeight - EDGE;
    default: return true;
  }
}

export function axesOf(activation: Values | undefined) {
  if (!activation) return { x: true, y: true };
  const way = wayOf(activation);
  if (way) return { x: way === "left" || way === "right", y: way === "up" || way === "down" };
  const x = activation.activeOffsetX != null || activation.failOffsetY != null;
  const y = activation.activeOffsetY != null || activation.failOffsetX != null;
  return x === y ? { x: true, y: true } : { x, y };
}

export function touchAction(element: PageElement): void {
  const facts = element.$page!;
  if (facts.drag) element.style.touchAction = facts.dragTouch ?? "none";
  else if (facts.activation || facts.pan || facts.handlers.has("onPanStart") || facts.handlers.has("onPanEnd")) {
    const { x, y } = axesOf(fieldsOf(facts.activation ?? {}));
    const given = facts.activation && x !== y;
    element.style.touchAction = !given ? (facts.activation && !facts.pan ? "" : "none") : x ? "pan-y" : "pan-x";
  }
}
