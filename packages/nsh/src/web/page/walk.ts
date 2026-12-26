import type { PageElement } from "./dom";

export const FIELD = "nsh-field";
export const KEEPS_KEYS = "input, textarea, select, iframe, video, [contenteditable]";
export const isField = (element: PageElement): boolean => element.matches(".pg-in, .nsh-field, [contenteditable=true]");

export const outward = (element: PageElement): PageElement | null => element.$page?.over ?? element.parentNode;
const domOutward = (element: PageElement): PageElement | null => element.parentNode;

function climb(target: PageElement | null, root: PageElement, next: typeof outward): PageElement[] {
  const path: PageElement[] = [];
  for (let element = target; element && element !== root; element = next(element)) if (element.$page) path.push(element);
  return path;
}

export function partAround(target: PageElement): PageElement | null {
  const nearest = target.$page ? null : target.closest(".pg, .pg-h");
  return nearest?.classList.contains("pg-h") ? nearest : null;
}

export const pathOf = (target: PageElement | null, root: PageElement): PageElement[] => climb(target, root, outward);
export const domPathOf = (target: PageElement | null, root: PageElement): PageElement[] => climb(target, root, domOutward);

export function isInside(outer: PageElement, inner: PageElement | null): boolean {
  for (let element = inner; element; element = outward(element)) if (element === outer) return true;
  return false;
}

export function adopt(element: PageElement, parent: PageElement): void {
  element.$page!.over = parent;
}

const FRAMES_TO_WAIT = 30;

export function whenConnected(element: PageElement, act: () => void): () => void {
  let frames = FRAMES_TO_WAIT;
  let waiting = true;
  const attempt = () => {
    if (!waiting) return;
    if (element.isConnected) act();
    else if (frames-- > 0) requestAnimationFrame(attempt);
  };
  if (element.isConnected) act();
  else queueMicrotask(attempt);
  return () => { waiting = false; };
}

export function mark(element: PageElement, name: string, on = true): void {
  if (element.classList.contains(name) === on) return;
  const words = (element.$page!.base ?? "").split(" ").filter((word) => word && word !== name);
  element.$page!.base = (on ? [...words, name] : words).join(" ");
  element.classList.toggle(name, on);
}
