import { effect, signal } from "nsh";
import type { Accessor } from "nsh";

import { afterPageShows } from "../host/open-reads";
import { inPage } from "../web/page/seam";

const ROWS_PER_FRAME = 10;

export function builtRows(first: number, total: Accessor<number>, perFrame = ROWS_PER_FRAME): Accessor<number> {
  if (inPage()) return total;
  const built = signal(first);
  const waiting = signal(true);
  effect(() => afterPageShows(() => waiting.set(false)));
  effect(() => {
    const count = built();
    if (waiting() || count >= total()) return;
    let next: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => { next = setTimeout(() => built.set(count + perFrame)); });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(next);
    };
  });
  return built;
}
