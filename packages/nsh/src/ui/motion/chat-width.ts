import { signal, untracked } from "nsh";

const SETTLED_FRAMES = 2;

const width = signal(0);
let shown = 0;
let shownBefore = 0;
let notes = 0;

export function noteChatWidth(next: number): void {
  notes += 1;
  if (next !== shown) shownBefore = shown;
  shown = next;
  width.set(next);
}

export function expectChatGrowth(growth: number): void {
  if (shown === 0 || growth === 0) return;
  width.set(Math.max(0, untracked(width) + growth));
  const asked = notes;
  let frames = SETTLED_FRAMES;
  const settle = () => {
    if (asked !== notes) return;
    frames -= 1;
    if (frames > 0) requestAnimationFrame(settle);
    else width.set(shown);
  };
  requestAnimationFrame(settle);
}

export function comingChatWidth(measured: number): number {
  const coming = width();
  return measured > 0 && (measured === shown || measured === shownBefore) ? coming : measured;
}
