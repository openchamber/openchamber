import type { PageElement, Value } from "./dom";
import type { PageEvents } from "./events";
import { isRecord } from "./guards";
import { lacks } from "./lacks";
import { defineProps } from "./props";
import type { PageSeam } from "./seam";

const RESTS_AFTER_MS = 150;
const BAR_STAYS_MS = 700;
const BAR_THICK = 4;
const BAR_MARGIN = 2;
const SHORTEST_THUMB = 32;

export type Scrolling = {
  touches(element: PageElement): boolean;
  dragging(scroller: PageElement): boolean;
  onRest(run: () => void): () => void;
};

export function createScrolling(seam: PageSeam, events: () => PageEvents): Scrolling {
  const { root } = seam;
  const bars = new WeakMap<PageElement, { bar: PageElement; thumb: PageElement; hides?: ReturnType<typeof setTimeout> }>();
  const resting = new Set<() => void>();
  const barless = new WeakSet<PageElement>();
  let touched: PageElement | null = null;
  let dragged: PageElement | null = null;
  let released = false;
  let rests: ReturnType<typeof setTimeout> | undefined;

  const call = (scroller: PageElement, name: string) => {
    const handler = scroller.$page?.handlers.get(name);
    if (handler) events().run(scroller, handler, { offset: { x: scroller.scrollLeft, y: scroller.scrollTop } });
  };
  const rest = () => {
    clearTimeout(rests);
    if (!released || !dragged) return;
    dragged = null;
    for (const run of resting) run();
  };
  const moved = new Set<PageElement>();
  const showSoon = (scroller: PageElement) => {
    if (moved.size === 0) requestAnimationFrame(() => {
      for (const one of moved) if (one.isConnected) show(one);
      moved.clear();
    });
    moved.add(scroller);
  };
  const show = (scroller: PageElement) => {
    if (barless.has(scroller) || !root.ownerDocument.defaultView.matchMedia("(pointer: fine)").matches) return;
    const across = scroller.classList.contains("pg-sx");
    const view = across ? scroller.clientWidth : scroller.clientHeight;
    const all = across ? scroller.scrollWidth : scroller.scrollHeight;
    const track = view - 2 * BAR_MARGIN;
    let own = bars.get(scroller);
    if (all <= view + 0.5 || track <= 2 * BAR_MARGIN) {
      if (own) own.thumb.style.opacity = "0";
      return;
    }
    if (!own) {
      const bar = root.ownerDocument.createElement("div");
      const thumb = root.ownerDocument.createElement("div");
      bar.className = "pg-bar";
      bar.appendChild(thumb);
      scroller.insertBefore(bar, scroller.firstChild);
      own = { bar, thumb };
      bars.set(scroller, own);
    }
    const { bar, thumb } = own;
    const [inner, outer] = [bar.getBoundingClientRect(), scroller.getBoundingClientRect()];
    const [x, y] = [inner.left - outer.left - scroller.clientLeft, inner.top - outer.top - scroller.clientTop];
    const length = Math.min(track, Math.max(SHORTEST_THUMB, track * view / all));
    const gone = Math.min(1, Math.abs(across ? scroller.scrollLeft : scroller.scrollTop) / (all - view));
    const along = BAR_MARGIN + (across && scroller.scrollLeft < 0 ? 1 - gone : gone) * (track - length);
    const edge = (across ? scroller.clientHeight : scroller.clientWidth) - BAR_THICK - BAR_MARGIN;
    thumb.style.width = `${across ? length : BAR_THICK}px`;
    thumb.style.height = `${across ? BAR_THICK : length}px`;
    thumb.style.transform = across ? `translate(${along - x}px,${edge - y}px)` : `translate(${edge - x}px,${along - y}px)`;
    thumb.style.opacity = "1";
    clearTimeout(own.hides);
    own.hides = setTimeout(() => { thumb.style.opacity = "0"; }, BAR_STAYS_MS);
  };

  defineProps({
    scrollbar(element, value: Value) {
      if (value === false || isRecord(value)) barless.add(element);
      else barless.delete(element);
      if (isRecord(value)) lacks("a scrollbar theme of its own");
      const own = bars.get(element);
      if (own && value === false) own.thumb.style.opacity = "0";
    },
    scrollable: (element, value) => { element.style.overflow = value === false ? "hidden" : ""; },
  });
  root.addEventListener("scroll", ({ target }) => {
    if (target.$page?.tag !== "scroll") return;
    showSoon(target);
    if (dragged === target) {
      clearTimeout(rests);
      if (released) rests = setTimeout(rest, RESTS_AFTER_MS);
    } else if (touched && target.contains(touched)) {
      dragged = target;
      call(target, "onScrollDragStart");
    }
  }, { capture: true, passive: true });
  root.addEventListener("scrollend", rest, { capture: true, passive: true });
  root.addEventListener("touchstart", ({ target }) => {
    touched = target;
    dragged = null;
    released = false;
  }, { capture: true, passive: true });
  const lift = ({ touches }: { touches?: { readonly length: number } }) => {
    if (touches?.length) return;
    touched = null;
    if (!dragged) return;
    released = true;
    call(dragged, "onScrollDragEnd");
    clearTimeout(rests);
    rests = setTimeout(rest, RESTS_AFTER_MS);
  };
  root.addEventListener("touchend", lift, { capture: true, passive: true });
  root.addEventListener("touchcancel", lift, { capture: true, passive: true });

  return {
    touches: (element) => touched !== null && element.contains(touched),
    dragging: (scroller) => dragged === scroller,
    onRest(run) {
      resting.add(run);
      return () => { resting.delete(run); };
    },
  };
}
