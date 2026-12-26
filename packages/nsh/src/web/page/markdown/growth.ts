import type { PageElement } from "../dom";
import type { PageSeam } from "../seam";

type Growing = {
  growingBlock?: number | null;
  growingHeight?: number;
  growingFeather?: number;
  onLastBlockLayout?: (block: { index: number; width: number; height: number }) => void;
};

export function growLast(root: PageElement, seam: PageSeam, props: Growing, drawn: () => readonly { element: PageElement }[], streaming: () => boolean): () => void {
  const { reactive } = seam;
  const window = root.ownerDocument.defaultView;
  const heights = new WeakMap<PageElement, number>();
  let watched: PageElement | undefined;
  let clipped: PageElement | undefined;
  const clip = () => {
    const index = props.growingBlock;
    const element = index == null ? undefined : drawn()[index]?.element;
    if (clipped && clipped !== element) for (const name of ["clipPath", "marginBottom", "maskImage"]) clipped.style[name] = "";
    clipped = element;
    if (!element) return;
    const natural = heights.get(element) ?? element.offsetHeight;
    const height = props.growingHeight ?? 0;
    const feather = props.growingFeather ?? 0;
    const cut = Math.max(0, natural - height);
    element.style.marginBottom = `${-cut}px`;
    element.style.clipPath = `inset(-100vh -100vw ${cut}px -100vw)`;
    element.style.maskImage = feather > 0 ? `linear-gradient(to bottom,#000 ${Math.max(0, height - feather)}px,transparent ${height}px)` : "";
  };
  const sizes = new window.ResizeObserver(() => reactive.batch(() => reactive.untracked(() => {
    if (!watched?.isConnected) return;
    const { width, height } = watched.getBoundingClientRect();
    heights.set(watched, height);
    props.onLastBlockLayout?.({ index: drawn().length - 1, width, height });
    clip();
  })));
  const watch = () => {
    const last = streaming() ? drawn().at(-1)?.element : undefined;
    if (last === watched) return;
    if (watched) sizes.unobserve(watched);
    watched = last;
    if (last) sizes.observe(last);
  };
  reactive.renderEffect(() => {
    void props.growingHeight;
    void props.growingFeather;
    clip();
  });
  return watch;
}
