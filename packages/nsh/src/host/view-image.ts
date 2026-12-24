import { platform } from "nsh";

type CssSheet = { readonly cssRules: ArrayLike<{ readonly cssText: string }> };
type PageElement = {
  readonly className: string;
  readonly offsetWidth: number;
  readonly offsetHeight: number;
  readonly scrollWidth: number;
  readonly clientWidth: number;
  readonly outerHTML: string;
  readonly parentElement: PageElement | null;
  readonly firstElementChild: PageElement | null;
  readonly style: Record<"cssText" | "direction" | "width" | "overflow" | "marginLeft", string>;
  cloneNode(deep: true): PageElement;
  after(node: PageElement): void;
  remove(): void;
  getBoundingClientRect(): { readonly left: number; readonly right: number };
  querySelectorAll(selector: "*"): ArrayLike<PageElement>;
  closest(selector: string): PageElement | null;
  querySelectorAll(selector: "img"): ArrayLike<PageImage>;
  querySelectorAll(selector: "canvas"): ArrayLike<PageCanvas>;
  replaceWith(node: PageImage): void;
};
type PageImage = PageElement & { src: string; decode(): Promise<void> };
type PageCanvas = PageElement & {
  width: number;
  height: number;
  getContext(kind: "2d"): { scale(x: number, y: number): void; drawImage(image: PageImage, x: number, y: number): void } | null;
  toDataURL(type: "image/png"): string;
};
type PageWindow = {
  getComputedStyle(node: PageElement): Record<"direction" | "overflowX", string>;
  readonly navigator: { readonly clipboard?: { write?(items: readonly object[]): Promise<void> } };
  readonly XMLSerializer: new () => { serializeToString(node: PageElement): string };
  readonly ClipboardItem?: new (data: Record<string, Blob>) => object;
};
type PageNode = { readonly nodeType: number };
type Page = PageNode & {
  readonly defaultView: PageWindow;
  readonly styleSheets: ArrayLike<CssSheet>;
  readonly adoptedStyleSheets: readonly CssSheet[];
  querySelector(selector: string): PageElement | null;
  createElement(tag: "img"): PageImage;
  createElement(tag: "canvas"): PageCanvas;
};
declare global {
  var frameElement: { readonly ownerDocument: PageNode } | null | undefined;
}

export type ImageFont = { family: string; url: string };

const MAX_CANVAS_PX = 16384;
const SETTLED_MS = 150;
const SETTLE_LIMIT_MS = 5000;

const pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

async function dataUrl(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not read ${url}: ${response.status}`);
  const type = response.headers.get("content-type") ?? "application/octet-stream";
  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = "";
  for (let start = 0; start < bytes.length; start += 0x2000) binary += String.fromCharCode(...bytes.subarray(start, start + 0x2000));
  return `data:${type};base64,${btoa(binary)}`;
}

function sheetText(sheet: CssSheet): string {
  try {
    return Array.from(sheet.cssRules, (rule) => rule.cssText).join("\n");
  } catch {
    return "";
  }
}

async function fontFaces(fonts: readonly ImageFont[], css: string): Promise<string> {
  const used = fonts.filter(({ family }) => css.includes(family));
  const faces = await Promise.all(used.map(async ({ family, url }) => {
    const source = await dataUrl(url).catch(() => null);
    const weight = /-wght-/.test(url) ? "100 900" : /-(\d{3})-/.exec(url)?.[1] ?? (/Medium/.test(url) ? "500" : /SemiBold/.test(url) ? "600" : "400");
    return source ? `@font-face { font-family: "${family}"; src: url(${source}); font-weight: ${weight}; }` : "";
  }));
  return faces.join("\n");
}

async function settledView(page: Page, testID: string): Promise<PageElement> {
  const limit = Date.now() + SETTLE_LIMIT_MS;
  let drawn = "";
  let since = Date.now();
  for (;;) {
    const view = page.querySelector(`[data-testid=${JSON.stringify(testID)}]`);
    const now = view ? view.outerHTML : "";
    if (now !== drawn) {
      drawn = now;
      since = Date.now();
    }
    const done = Date.now() - since >= SETTLED_MS || Date.now() > limit;
    if (view && view.offsetHeight > 0 && done) return view;
    if (Date.now() > limit) throw new Error(`The view ${testID} was not drawn`);
    await pause(30);
  }
}

export const canDrawViewImage = platform.os === "web";

const isPage = (value: PageNode): value is Page => "styleSheets" in value && "adoptedStyleSheets" in value;

function browserPage(): Page {
  const page = globalThis.frameElement?.ownerDocument ?? document;
  if (!isPage(page)) throw new Error("The app is not drawn in a browser page");
  return page;
}

export function drawnWidth(testID: string): number | null {
  if (!canDrawViewImage) return null;
  return browserPage().querySelector(`[data-testid=${JSON.stringify(testID)}]`)?.offsetWidth || null;
}

export function canCopyPng(): boolean {
  if (!canDrawViewImage) return false;
  const { ClipboardItem, navigator } = browserPage().defaultView;
  return Boolean(ClipboardItem && navigator.clipboard?.write);
}

export async function copyPng(blob: Blob): Promise<boolean> {
  try {
    const view = browserPage().defaultView;
    if (!view.ClipboardItem || !view.navigator.clipboard?.write) throw new Error("The browser has no image clipboard");
    await view.navigator.clipboard.write([new view.ClipboardItem({ "image/png": blob })]);
    return true;
  } catch (error) {
    console.warn("Failed to copy image:", error);
    return false;
  }
}

function widenOverflow(page: Page, root: PageElement): void {
  const content = root.firstElementChild;
  if (!content) return;
  const styleOf = (node: PageElement) => page.defaultView.getComputedStyle(node);
  const width = root.offsetWidth;
  const box = content.getBoundingClientRect();
  const past = (node: PageElement) => {
    const { left, right } = node.getBoundingClientRect();
    return { left: box.left - left, right: right - box.right };
  };
  root.style.direction = styleOf(root).direction;
  let left = 0;
  let right = 0;
  const scrollers = Array.from(content.querySelectorAll("*")).filter((node) =>
    /auto|scroll/.test(styleOf(node).overflowX) && node.scrollWidth - node.clientWidth > 1);
  for (const scroller of scrollers) {
    const reach = Array.from(scroller.querySelectorAll("*"), past);
    const most = { left: Math.max(...reach.map((each) => each.left)), right: Math.max(...reach.map((each) => each.right)) };
    for (let node: PageElement | null = scroller; node && node !== root; node = node.parentElement) {
      const edge = past(node);
      if (most.left - edge.left > 1 || most.right - edge.right > 1) node.style.overflow = "visible";
    }
    left = Math.max(left, Math.ceil(most.left));
    right = Math.max(right, Math.ceil(most.right));
  }
  root.style.width = `${width + left + right}px`;
  content.style.marginLeft = `${left}px`;
}

export async function viewImage(testID: string, fonts: readonly ImageFont[]): Promise<string> {
  if (!canDrawViewImage) throw new Error("Drawing a view as an image needs a browser");
  const page = browserPage();
  const view = await settledView(page, testID);
  const clone = view.cloneNode(true);
  view.after(clone);
  let width: number;
  let height: number;
  try {
    widenOverflow(page, clone);
    width = clone.offsetWidth;
    height = clone.offsetHeight;
  } finally {
    clone.remove();
  }
  const canvases = Array.from(view.querySelectorAll("canvas"));
  Array.from(clone.querySelectorAll("canvas")).forEach((canvas, index) => {
    const picture = page.createElement("img");
    picture.style.cssText = canvas.style.cssText;
    picture.src = canvases[index].toDataURL("image/png");
    canvas.replaceWith(picture);
  });
  await Promise.all(Array.from(clone.querySelectorAll("img"), async (image) => {
    if (image.src && !image.src.startsWith("data:")) image.src = await dataUrl(image.src).catch(() => "data:,");
  }));
  clone.style.cssText += `;left:0;top:0;width:${width}px;height:${height}px;opacity:1`;

  const css = [...Array.from(page.styleSheets), ...page.adoptedStyleSheets].map(sheetText).join("\n");
  const styles = `${css}\n${await fontFaces(fonts, css)}`.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
  const body = new page.defaultView.XMLSerializer().serializeToString(clone);
  const rootClass = view.closest(".nsh-root")?.className ?? "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><style>${styles}</style><foreignObject x="0" y="0" width="${width}" height="${height}"><div xmlns="http://www.w3.org/1999/xhtml" class="${rootClass}" style="position:relative;left:0;top:0;width:${width}px;height:${height}px;overflow:hidden">${body}</div></foreignObject></svg>`;

  const picture = page.createElement("img");
  picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await picture.decode();
  const ratio = Math.max(0.5, Math.min(2, Math.floor((MAX_CANVAS_PX / Math.max(1, width, height)) * 100) / 100));
  const canvas = page.createElement("canvas");
  canvas.width = Math.floor(width * ratio);
  canvas.height = Math.floor(height * ratio);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The browser gave no canvas");
  context.scale(ratio, ratio);
  context.drawImage(picture, 0, 0);
  return canvas.toDataURL("image/png");
}
