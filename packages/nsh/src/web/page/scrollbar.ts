import type { PageComponent } from "./components";
import type { PageElement, PageEvent } from "./dom";
import { isNumber, isRef } from "./guards";
import type { PageLayer, PageSeam } from "./seam";
import { elementOf } from "./view-ref";

const HIDES_AFTER_MS = 1000;
const SHORTEST_THUMB = 32;

function dragsAcross(track: PageElement, thumb: PageElement, scroll: PageElement): () => void {
  let held: { x: number; left: number } | null = null;
  const press = (event: PageEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const box = thumb.getBoundingClientRect();
    if (event.clientX < box.left) scroll.scrollBy({ left: -scroll.clientWidth });
    else if (event.clientX > box.left + box.width) scroll.scrollBy({ left: scroll.clientWidth });
    else {
      track.setPointerCapture(event.pointerId);
      held = { x: event.clientX, left: scroll.scrollLeft };
    }
  };
  const drag = (event: PageEvent) => {
    const room = track.clientWidth - thumb.offsetWidth;
    if (held && room > 0) scroll.scrollLeft = held.left + (event.clientX - held.x) * (scroll.scrollWidth - scroll.clientWidth) / room;
  };
  const drop = () => { held = null; };
  const listeners = [["pointerdown", press], ["pointermove", drag], ["pointerup", drop], ["pointercancel", drop]] as const;
  for (const [type, listener] of listeners) track.addEventListener(type, listener);
  return () => { for (const [type, listener] of listeners) track.removeEventListener(type, listener); };
}

export function createScrollbar(seam: PageSeam, element: PageLayer["element"], prop: PageLayer["prop"], observe: (target: PageElement) => void): PageComponent {
  const { renderEffect, untracked, cleanup } = seam.reactive;
  return (props) => {
    const track = element("view");
    const thumb = element("view");
    renderEffect(() => prop(track, "class", props.class));
    renderEffect(() => prop(track, "style", props.style));
    renderEffect(() => prop(thumb, "class", `relative ${props.thumbClass ?? ""}`));
    track.appendChild(thumb);
    track.style.transition = "opacity 200ms";
    let hides: ReturnType<typeof setTimeout> | undefined;
    const across = untracked(() => props.axis === "horizontal");
    const always = () => props.mode === "always";
    const show = (lit: boolean) => { track.style.opacity = lit ? "1" : "0"; track.style.pointerEvents = lit ? "" : "none"; };
    renderEffect(() => {
      const scroll = isRef(props.scroll) ? elementOf(props.scroll) : undefined;
      if (!scroll) return;
      const update = () => {
        const view = across ? scroll.clientWidth : scroll.clientHeight;
        const all = across ? scroll.scrollWidth : scroll.scrollHeight;
        const length = across ? track.clientWidth : track.clientHeight;
        track.style.visibility = all > view + 1 ? "" : "hidden";
        if (all <= view + 1) return;
        const shortest = untracked(() => props.minThumbLength);
        const size = Math.max(isNumber(shortest) ? shortest : SHORTEST_THUMB, length * view / all);
        thumb.style[across ? "width" : "height"] = `${size}px`;
        thumb.style[across ? "left" : "top"] = `${(length - size) * (across ? scroll.scrollLeft : scroll.scrollTop) / (all - view)}px`;
      };
      const moved = () => {
        update();
        show(true);
        clearTimeout(hides);
        if (!untracked(always)) hides = setTimeout(() => show(false), HIDES_AFTER_MS);
      };
      scroll.addEventListener("scroll", moved, { passive: true });
      const release = across ? dragsAcross(track, thumb, scroll) : undefined;
      const sized = [scroll, scroll.firstElementChild].flatMap((target) => target?.$page ? [target] : []);
      for (const target of sized) {
        (target.$page!.sized ??= new Set()).add(update);
        observe(target);
      }
      cleanup(() => {
        clearTimeout(hides);
        scroll.removeEventListener("scroll", moved);
        release?.();
        for (const target of sized) target.$page!.sized?.delete(update);
      });
    });
    renderEffect(() => show(always()));
    return track;
  };
}
