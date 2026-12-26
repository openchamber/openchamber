import type { PageElement, Value } from "./dom";
import { fieldsOf, isRecord } from "./guards";
import type { SetProp } from "./props";

export function createStartPlace(observe: (scroller: PageElement) => void): SetProp {
  const wanted = new WeakMap<PageElement, { left: number; top: number }>();
  const place = (scroller: PageElement): boolean => {
    const to = wanted.get(scroller);
    if (!to) return true;
    if (!scroller.isConnected || !scroller.offsetWidth || !scroller.offsetHeight) return false;
    wanted.delete(scroller);
    scroller.scrollTo({ ...to, behavior: "instant" });
    return true;
  };
  const wait = (scroller: PageElement) => {
    const waiting = scroller.$page!.sized ??= new Set();
    const sized = () => { if (place(scroller)) waiting.delete(sized); };
    waiting.add(sized);
    observe(scroller);
  };
  return (scroller: PageElement, value: Value) => {
    if (!isRecord(value)) return;
    const { x = 0, y = 0 } = fieldsOf(value);
    const waits = wanted.has(scroller);
    wanted.set(scroller, { left: Number(x), top: Number(y) });
    if (waits) return;
    if (scroller.isConnected) queueMicrotask(() => { if (!place(scroller)) wait(scroller); });
    else wait(scroller);
  };
}
