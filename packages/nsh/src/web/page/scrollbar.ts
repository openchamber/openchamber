import type { PageComponent } from "./components";
import type { PageElement } from "./dom";
import { isNumber, isRef } from "./guards";
import type { PageLayer, PageSeam } from "./seam";
import { elementOf } from "./view-ref";

const HIDES_AFTER_MS = 1000;
const SHORTEST_THUMB = 32;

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
    const always = () => props.mode === "always";
    const show = (lit: boolean) => { track.style.opacity = lit ? "1" : "0"; };
    renderEffect(() => {
      const scroll = isRef(props.scroll) ? elementOf(props.scroll) : undefined;
      if (!scroll) return;
      const update = () => {
        const { clientHeight: view, scrollHeight: all } = scroll;
        const length = track.clientHeight;
        track.style.visibility = all > view + 1 ? "" : "hidden";
        if (all <= view + 1) return;
        const shortest = untracked(() => props.minThumbLength);
        const size = Math.max(isNumber(shortest) ? shortest : SHORTEST_THUMB, length * view / all);
        thumb.style.height = `${size}px`;
        thumb.style.top = `${(length - size) * scroll.scrollTop / (all - view)}px`;
      };
      const moved = () => {
        update();
        show(true);
        clearTimeout(hides);
        if (!untracked(always)) hides = setTimeout(() => show(false), HIDES_AFTER_MS);
      };
      scroll.addEventListener("scroll", moved, { passive: true });
      const sized = [scroll, scroll.firstElementChild].flatMap((target) => target?.$page ? [target] : []);
      for (const target of sized) {
        (target.$page!.sized ??= new Set()).add(update);
        observe(target);
      }
      cleanup(() => {
        clearTimeout(hides);
        scroll.removeEventListener("scroll", moved);
        for (const target of sized) target.$page!.sized?.delete(update);
      });
    });
    renderEffect(() => show(always()));
    return track;
  };
}
