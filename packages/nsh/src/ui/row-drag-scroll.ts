import { cleanup, signal } from "nsh";
import type { ScrollEvent, ScrollRef } from "nsh";

export type ListBounds = { top: number; bottom: number };

export type RowDragScroll = {
  begin: (y: number | null, onScrolled: () => void) => void;
  move: (y: number) => void;
  end: () => void;
  bounds: () => ListBounds | null;
  reported: (event: ScrollEvent) => void;
};

const EDGE_SHARE = 0.08;
const EDGE_SPEED = 1.6;
const LONGEST_STEP_MS = 50;
const REPORT_WAIT_MS = 100;

export function singleFlight(run: () => Promise<void>): () => void {
  let running = false;
  let again = false;
  const start = async () => {
    running = true;
    try {
      do {
        again = false;
        await run();
      } while (again);
    } finally {
      running = false;
    }
  };
  return () => {
    if (running) again = true;
    else void start();
  };
}

export function edgeVelocity(y: number, { top, bottom }: ListBounds): number {
  const edge = (bottom - top) * EDGE_SHARE;
  if (edge <= 0) return 0;
  if (y <= top + edge) return -EDGE_SPEED * ((top + edge - y) / edge);
  if (y >= bottom - edge) return EDGE_SPEED * ((y - bottom + edge) / edge);
  return 0;
}

export function rowDragScroll(scroll: () => ScrollRef | null): RowDragScroll {
  const bounds = signal<ListBounds | null>(null);
  let offset = 0;
  let drag: { y: number | null; towards: Set<number>; onScrolled: () => void } | null = null;
  let frame: number | undefined;
  let sentAt: number | null = null;
  let steppedAt = 0;

  const velocity = () => {
    const list = bounds();
    if (!drag || drag.y === null || !list) return 0;
    const speed = edgeVelocity(drag.y, list);
    return drag.towards.has(Math.sign(speed)) ? speed : 0;
  };
  const stop = () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    sentAt = null;
  };
  const step = () => {
    frame = undefined;
    const now = performance.now();
    const speed = velocity();
    if (speed === 0) {
      sentAt = null;
      return;
    }
    frame = requestAnimationFrame(step);
    if (sentAt !== null && now - sentAt < REPORT_WAIT_MS) return;
    const next = Math.max(0, offset + speed * Math.min(now - steppedAt, LONGEST_STEP_MS));
    steppedAt = now;
    if (next === offset) return;
    sentAt = now;
    scroll()?.scrollTo({ y: next, animated: false });
  };
  const run = () => {
    if (frame !== undefined || velocity() === 0) return;
    steppedAt = performance.now();
    frame = requestAnimationFrame(step);
  };
  const end = () => {
    stop();
    drag = null;
    bounds.set(null);
  };
  cleanup(end);

  return {
    bounds,
    begin: (y, onScrolled) => {
      end();
      const current = { y, towards: new Set<number>(), onScrolled };
      drag = current;
      void scroll()?.measure().then((measured) => {
        if (drag !== current || !measured) return;
        const top = measured.pagePosition.y;
        bounds.set({ top, bottom: top + measured.bounds.size.height });
        run();
      });
    },
    move: (y) => {
      if (!drag) return;
      if (drag.y !== null && y !== drag.y) drag.towards.add(Math.sign(y - drag.y));
      drag.y = y;
      run();
    },
    end,
    reported: (event) => {
      offset = event.offset.y;
      sentAt = null;
      drag?.onScrolled();
    },
  };
}
