import type { PageElement } from "./dom";
import { lacks } from "./lacks";
import type { PageSeam } from "./seam";

type Drawing = { svg: PageElement | null; waiting: Set<PageElement> };

export function createImages(seam: PageSeam): (element: PageElement) => void {
  const document = seam.root.ownerDocument;
  const window = document.defaultView;
  const drawings = new Map<string, Drawing>();
  const read = (source: string, drawing: Drawing, text: string) => {
    const svg = new window.DOMParser().parseFromString(text, "image/svg+xml").documentElement;
    if (svg.tagName !== "svg") return lacks(`tint of ${source.slice(0, 80)}`);
    for (const node of [svg, ...svg.querySelectorAll("*")]) for (const name of ["fill", "stroke"]) {
      const paint = node.getAttribute(name);
      if (paint && paint !== "none") node.setAttribute(name, "currentColor");
    }
    if (!svg.hasAttribute("fill")) svg.setAttribute("fill", "currentColor");
    svg.removeAttribute("width");
    svg.removeAttribute("height");
    svg.setAttribute("class", "pg-svg");
    drawing.svg = document.importNode(svg, true);
    for (const element of drawing.waiting) show(element);
    drawing.waiting.clear();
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
    const tinted = facts.class.includes("tint-");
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
      image.src = source;
      element.replaceChildren(image);
    }
    facts.shown = key;
  };
  return show;
}
