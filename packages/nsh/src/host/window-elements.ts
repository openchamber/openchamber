import { untracked, windowSize } from "nsh";

import { namedNodeMap } from "./attributes";
import type { FocusedField } from "./focus";
import { asElement, noDom } from "./window-element-model";

function refusedByField(member: string) {
  return (): never => {
    throw new Error(`${member}: the focused field's stand-in has no place in a document tree`);
  };
}

export function elementStub(tag: string) {
  const attributes = new Map<string, string>();
  const classes = new Set<string>();
  const style = new Map<string, string>();
  const dataset: Record<string, string> = {};
  return asElement({
    nodeType: 1,
    isContentEditable: false,
    tagName: tag.toUpperCase(),
    nodeName: tag.toUpperCase(),
    localName: tag.toLowerCase(),
    parentNode: null,
    firstChild: null,
    lastChild: null,
    get id() { return attributes.get("id") ?? ""; },
    set id(value: string) { attributes.set("id", value); },
    get className() { return attributes.get("class") ?? ""; },
    set className(value: string) { attributes.set("class", value); },
    get attributes() { return namedNodeMap([...attributes].map(([name, value]) => ({ name, value }))); },
    get innerHTML(): string { return noDom("innerHTML of the window seam's element stand-in"); },
    get outerHTML(): string { return noDom("outerHTML of the window seam's element stand-in"); },
    insertBefore: <Child>(child: Child) => child,
    prepend: () => undefined,
    dataset,
    get lang() { return attributes.get("lang") ?? ""; },
    set lang(value: string) { attributes.set("lang", value); },
    get dir() { return attributes.get("dir") ?? ""; },
    set dir(value: string) { attributes.set("dir", value); },
    get clientWidth() { return untracked(windowSize).width; },
    get clientHeight() { return untracked(windowSize).height; },
    getAttribute: (name: string) => attributes.get(name) ?? null,
    setAttribute: (name: string, value: string) => void attributes.set(name, String(value)),
    removeAttribute: (name: string) => void attributes.delete(name),
    hasAttribute: (name: string) => attributes.has(name),
    toggleAttribute: (name: string, force?: boolean) => {
      const on = force ?? !attributes.has(name);
      if (on) attributes.set(name, "");
      else attributes.delete(name);
      return on;
    },
    classList: {
      add: (...names: string[]) => names.forEach((name) => classes.add(name)),
      remove: (...names: string[]) => names.forEach((name) => classes.delete(name)),
      contains: (name: string) => classes.has(name),
      toggle: (name: string, force?: boolean) => {
        const on = force ?? !classes.has(name);
        if (on) classes.add(name);
        else classes.delete(name);
        return on;
      },
    },
    style: {
      setProperty: (name: string, value: string) => void style.set(name, String(value)),
      removeProperty: (name: string) => {
        const previous = style.get(name) ?? "";
        style.delete(name);
        return previous;
      },
      getPropertyValue: (name: string) => style.get(name) ?? "",
    },
    matches: () => false,
    contains: () => false,
    textContent: "",
    children: [],
    childNodes: [],
    appendChild: <Child>(child: Child) => child,
    removeChild: <Child>(child: Child) => child,
    append: () => undefined,
    remove: () => undefined,
    querySelector: <Found extends Element = Element>(_selector: string): Found | null => null,
    querySelectorAll: <Found extends Element = Element>(_selector: string): Found[] => [],
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    parentElement: null,
    closest: (_selector: string) => null,
    focus: () => undefined,
    blur: () => undefined,
  });
}
export function fieldElement(field: FocusedField) {
  const tagName = field.kind === "textarea" ? "TEXTAREA" : "INPUT";
  const element = {
    nodeType: 1,
    tagName,
    nodeName: tagName,
    localName: tagName.toLowerCase(),
    isConnected: true,
    isContentEditable: false,
    get textContent() { return ""; },
    set textContent(_value: string | null) { refusedByField("textContent")(); },
    get id() { return ""; },
    set id(_value: string) { refusedByField("id")(); },
    get className() { return ""; },
    set className(_value: string) { refusedByField("className")(); },
    attributes: namedNodeMap([]),
    innerHTML: "",
    get outerHTML() { return field.kind === "textarea" ? "<textarea></textarea>" : "<input>"; },
    childNodes: [],
    firstChild: null,
    lastChild: null,
    insertBefore: refusedByField("insertBefore"),
    appendChild: refusedByField("appendChild"),
    removeChild: refusedByField("removeChild"),
    prepend: refusedByField("prepend"),
    append: refusedByField("append"),
    setAttribute: refusedByField("setAttribute"),
    removeAttribute: refusedByField("removeAttribute"),
    querySelector: <Found extends Element = Element>(_selector: string): Found | null => null,
    querySelectorAll: <Found extends Element = Element>(_selector: string): Found[] => [],
    remove: () => undefined,
    blur: () => field.blur(),
    focus: () => undefined,
    type: field.kind === "input" ? "text" : "textarea",
    parentElement: null,
    parentNode: null,
    closest: (_selector: string) => null,
    matches: (_selector: string) => false,
    contains: (other: { readonly nodeType: number } | null) => other === element,
    getAttribute: (_name: string) => null,
    hasAttribute: (_name: string) => false,
    setSelectionRange: (_start: number, _end: number) => undefined,
    get value() { return field.value; },
    get selectionStart() { return field.selectionStart; },
    set selectionStart(_start: number | null | undefined) {},
    get selectionEnd() { return field.selectionEnd; },
    set selectionEnd(_end: number | null | undefined) {},
  };
  return asElement(element);
}
