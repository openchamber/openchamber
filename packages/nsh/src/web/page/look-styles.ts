import type { PageElement, PageSheet, Value } from "./dom";
import { defineProps, type SetProp } from "./props";
import type { PageSeam } from "./seam";
import { collectStyle, cssOf } from "./style";

const LOOKS = [
  ["selectedStyle", '[aria-selected="true"]'], ["checkedStyle", '[aria-checked="true"]'], ["hoverStyle", ":hover"], ["focusStyle", ":focus"],
  ["focusWithinStyle", ":focus-within"], ["focusVisibleStyle", ":focus-visible"], ["activeStyle", ":active"], ["disabledStyle", "[data-off]"],
] as const;

const kebab = (name: string) => name.replace(/^webkit/, "-webkit").replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
export function createLooks(seam: PageSeam): void {
  const { root } = seam;
  let sheet: PageSheet | undefined;
  const adopted = () => {
    const document = root.ownerDocument;
    const made = new document.defaultView.CSSStyleSheet();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, made];
    root.$pageSheets?.push(made);
    return made;
  };
  const names = new Map<string, string>();
  const rules = LOOKS.map((): string[] => []);
  const nameOf = (state: number, css: string) => {
    const known = names.get(`${state} ${css}`);
    if (known) return known;
    const name = `data-look-${names.size}`;
    names.set(`${state} ${css}`, name);
    const live = state === LOOKS.length - 1 ? "" : ":not([data-off])";
    rules[state]!.push(`[${name}]${LOOKS[state]![1]}${live}{${css}}`);
    sheet ??= adopted();
    sheet.replaceSync(rules.flat().join("\n"));
    return name;
  };
  const held = new WeakMap<PageElement, Map<number, string>>();
  const look = (state: number): SetProp => (element: PageElement, value: Value) => {
    const css = Object.entries(cssOf(collectStyle(value))).map(([key, text]) => `${kebab(key)}:${String(text)}!important;`).join("");
    const own = held.get(element) ?? new Map<number, string>();
    held.set(element, own);
    const next = css ? nameOf(state, css) : undefined;
    const before = own.get(state);
    if (before === next) return;
    if (before) element.removeAttribute(before);
    if (next) {
      element.setAttribute(next, "");
      own.set(state, next);
    } else own.delete(state);
  };
  defineProps(Object.fromEntries(LOOKS.map(([name], state) => [name, look(state)])));
}
