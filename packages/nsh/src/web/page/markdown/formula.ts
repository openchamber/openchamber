import type { PageDocument, PageElement } from "../dom";
import { lacks } from "../lacks";

type Options = { displayMode: boolean; throwOnError: boolean; strict?: "ignore"; errorColor?: string };
type Katex = { render(tex: string, element: PageElement, options: Options): void };

declare module "../dom" {
  interface PageDocument {
    readonly head: PageElement;
    readonly fonts: { load(font: string): Promise<readonly object[]>; addEventListener(type: "loadingdone", listener: () => void): void };
    querySelector(selector: string): PageElement | null;
  }
  interface PageWindow {
    readonly katex?: Katex;
  }
}

type Loader = { katex?: Katex; loading?: Promise<void>; failed?: number };

const ERROR_COLOR = "var(--p-muted-foreground)";
const RETRY_MS = 10_000;
const FIRST_FONTS = ["16px KaTeX_Main", "italic 16px KaTeX_Math"];
const loaders = new WeakMap<PageDocument, Loader>();

function loaderOf(document: PageDocument): Loader {
  const known = loaders.get(document);
  if (known) return known;
  const made: Loader = {};
  loaders.set(document, made);
  return made;
}

function add(document: PageDocument, tag: "script" | "link", given: Record<string, string>): Promise<void> {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(given)) element.setAttribute(name, value);
  return new Promise((resolve, reject) => {
    element.addEventListener("load", () => resolve());
    element.addEventListener("error", () => {
      element.remove();
      reject(new Error(`${given.src ?? given.href} did not load`));
    });
    document.head.appendChild(element);
  });
}

async function load(document: PageDocument, loader: Loader): Promise<void> {
  const [script, sheet] = document.querySelector('meta[name="openchamber-formulas"]')?.getAttribute("content")?.split(" ") ?? [];
  if (!script || !sheet) throw new Error("This page came without KaTeX");
  await Promise.all([add(document, "script", { src: script }), add(document, "link", { rel: "stylesheet", href: sheet })]);
  await Promise.allSettled(FIRST_FONTS.map((font) => document.fonts.load(font)));
  loader.katex = document.defaultView.katex;
}

function typeset(katex: Katex, element: PageElement, tex: string, displayMode: boolean): void {
  try {
    katex.render(tex, element, { displayMode, throwOnError: true });
  } catch {
    try {
      katex.render(tex, element, { displayMode, throwOnError: false, strict: "ignore", errorColor: ERROR_COLOR });
    } catch (error) {
      const source = element.ownerDocument.createElement("span");
      source.className = "katex-error";
      source.setAttribute("title", String(error));
      source.style.setProperty("color", ERROR_COLOR);
      source.appendChild(element.ownerDocument.createTextNode(tex));
      element.replaceChildren(source);
    }
  }
}

export function drawFormula(element: PageElement, tex: string, display: boolean, plain: () => PageElement): PageElement {
  const document = element.ownerDocument;
  const loader = loaderOf(document);
  if (loader.katex) {
    typeset(loader.katex, element, tex, display);
    return element;
  }
  const source = plain();
  source.appendChild(document.createTextNode(tex));
  element.appendChild(source);
  if (!loader.loading && loader.failed !== undefined && performance.now() - loader.failed < RETRY_MS) return element;
  if (loader.failed === undefined) element.setAttribute("data-waits", "");
  loader.loading ??= load(document, loader).catch((error: Error) => {
    if (loader.failed === undefined) console.warn(`Formulas show as TeX: ${error.message}`);
    loader.failed = performance.now();
    lacks("a formula in Markdown");
  }).finally(() => { loader.loading = undefined; });
  void loader.loading.then(() => {
    if (loader.katex) typeset(loader.katex, element, tex, display);
    element.removeAttribute("data-waits");
  });
  return element;
}

export function whenFormulasDrawn(within: PageElement, act: () => void): boolean {
  const { loading } = loaderOf(within.ownerDocument);
  if (!loading || !within.querySelector("[data-waits]")) return false;
  void loading.then(() => {}).then(act);
  return true;
}
