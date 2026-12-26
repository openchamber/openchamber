import type { PageElement, Value } from "./dom";
import type { PageSeam } from "./seam";

type Drawing = { svg: PageElement | null; waiting: Set<PageElement> };

export function createImages(seam: PageSeam): (element: PageElement) => void {
  const document = seam.root.ownerDocument;
  const window = document.defaultView;
  const drawings = new Map<string, Drawing>();
  const ready = (drawing: Drawing, picture: PageElement) => {
    drawing.svg = picture;
    for (const element of drawing.waiting) show(element);
    drawing.waiting.clear();
  };
  const read = (source: string, drawing: Drawing, text: string) => {
    const svg = new window.DOMParser().parseFromString(text, "image/svg+xml").documentElement;
    if (svg.tagName !== "svg" || svg.querySelector("linearGradient, radialGradient, mask, pattern, filter")) {
      const mask = document.createElement("div");
      mask.className = "pg-mask";
      mask.style.setProperty("--pg-mask", `url("${source}")`);
      return ready(drawing, mask);
    }
    for (const node of [svg, ...svg.querySelectorAll("*")]) for (const name of ["fill", "stroke"]) {
      const paint = node.getAttribute(name);
      if (paint && paint !== "none") node.setAttribute(name, "currentColor");
    }
    if (!svg.hasAttribute("fill")) svg.setAttribute("fill", "currentColor");
    svg.removeAttribute("width");
    svg.removeAttribute("height");
    svg.setAttribute("class", "pg-svg");
    ready(drawing, document.importNode(svg, true));
  };
  const drawingOf = (source: string) => {
    const known = drawings.get(source);
    if (known) return known;
    const drawing: Drawing = { svg: null, waiting: new Set() };
    drawings.set(source, drawing);
    const inline = /^data:image\/svg\+xml,(.*)$/s.exec(source);
    if (inline) read(source, drawing, decodeURIComponent(inline[1]!));
    else window.fetch(source).then((answer) => answer.text()).then((text) => read(source, drawing, text)).catch(() => drawings.delete(source));
    return drawing;
  };
  const show = (element: PageElement) => {
    const facts = element.$page!;
    const { source } = facts;
    if (!source || facts.class === undefined) return;
    const tinted = facts.class.includes("tint-") || facts.style?.color != null;
    const key = `${tinted} ${source}`;
    if (facts.shown === key) return;
    if (tinted) {
      const drawing = drawingOf(source);
      if (!drawing.svg) {
        drawing.waiting.add(element);
        return;
      }
      element.replaceChildren(drawing.svg.cloneNode(true));
    } else {
      const image = document.createElement("img");
      const tell = (name: "onLoad" | "onError", payload: Value) => {
        const handler = facts.handlers.get(name);
        if (handler && facts.source === source && image.parentNode === element) {
          seam.reactive.batch(() => seam.reactive.runWithOwner(facts.owner, () => seam.reactive.untracked(() => seam.reactive.protect(() => handler(payload)))));
        }
      };
      image.addEventListener("load", () => tell("onLoad", { size: { width: image.naturalWidth, height: image.naturalHeight } }));
      image.addEventListener("error", () => tell("onError", { message: source }));
      image.src = source;
      element.replaceChildren(image);
    }
    facts.shown = key;
  };
  return show;
}
