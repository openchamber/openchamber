import type { Fiber, HostAdapter, HostNode, Node, Props } from "./fiber";
import { createHookRoot } from "./roots";

interface DomEvent {
  readonly type: string;
}

type DomListener = (event: DomEvent) => void;
type StyleValue = string | number | boolean | null | undefined;
type StyleMap = Readonly<Record<string, StyleValue>>;
type StyleProp = string | StyleMap | null | undefined;
type HtmlProp = { readonly __html?: string };
type DomProp = StyleValue | bigint | symbol | Props[keyof Props] | DomListener | StyleMap | HtmlProp;

interface DomProps extends Props {
  readonly [name: string]: DomProp;
  readonly style?: StyleProp;
  readonly dangerouslySetInnerHTML?: HtmlProp;
}

interface DomStyle {
  cssText: string;
  setProperty?(name: string, value: string, priority?: string): void;
  removeProperty?(name: string): void;
}

interface DomNode extends HostNode {
  ownerDocument?: DomDocument | null;
  insertBefore?(child: DomNode, before: DomNode | null): void;
  removeChild?(child: DomNode): void;
  parentNode?: DomNode | null;
  nextSibling?: DomNode | null;
  setAttribute?(name: string, value: string): void;
  removeAttribute?(name: string): void;
  addEventListener?(type: string, listener: DomListener, capture: boolean): void;
  removeEventListener?(type: string, listener: DomListener, capture: boolean): void;
  textContent?: string | null;
  data?: string;
  style?: DomStyle;
  innerHTML?: string;
  defaultValue?: string;
  defaultChecked?: boolean;
  value?: DomProp;
  checked?: DomProp;
  selected?: DomProp;
}

interface DomDocument extends DomNode {
  createElement(type: string): DomNode;
  createElementNS?(namespace: string, type: string): DomNode;
  createTextNode(text: string): DomNode;
}

const SVG = "http://www.w3.org/2000/svg";

function inSvg(fiber: Fiber): boolean {
  for (let at = fiber.parent; at; at = at.parent) {
    if (at.kind !== "host") continue;
    if (at.type === "foreignObject") return false;
    if (at.type === "svg") return true;
  }
  return false;
}

const EVENT_NAMES = new Map([
  ["doubleclick", "dblclick"],
  ["focus", "focusin"],
  ["blur", "focusout"],
]);

function changeEvent(tag: string, props: DomProps): string {
  if (tag === "select") return "change";
  if (tag !== "input") return "input";
  const kind = String(props.type ?? "text");
  if (kind === "checkbox" || kind === "radio") return "click";
  if (kind === "file") return "change";
  return "input";
}

function eventName(prop: string, tag: string, props: DomProps): { type: string; capture: boolean } | null {
  if (!/^on[A-Z]/.test(prop)) return null;
  const capture = prop.endsWith("Capture") && !/^on(Got|Lost)PointerCapture$/.test(prop);
  const raw = prop.slice(2, capture ? -7 : undefined).toLowerCase();
  if (raw === "change") return { type: changeEvent(tag, props), capture };
  return { type: EVENT_NAMES.get(raw) ?? raw, capture };
}

const listeners = new WeakMap<DomNode, Map<string, DomListener>>();

function isStyleMap(value: StyleProp): value is StyleMap {
  return Object(value) === value && !(value instanceof Function);
}

function setStyle(node: DomNode, next: StyleProp, previous: StyleProp) {
  const style = node.style;
  if (!style) return;
  if (Object(next) !== next && next === String(next)) {
    style.cssText = next;
    return;
  }
  const before: StyleMap = isStyleMap(previous) ? previous : {};
  const after: StyleMap = isStyleMap(next) ? next : {};
  const cssName = (name: string) => (name.startsWith("--") ? name : name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`));
  for (const name of Object.keys(before)) if (!(name in after)) style.removeProperty?.(cssName(name));
  for (const [name, value] of Object.entries(after)) {
    const numeric = Number.isFinite(value) || Number.isNaN(value) || value === Infinity || value === -Infinity;
    const text = value === null || value === undefined || value === false ? "" : numeric && value !== 0 && !name.startsWith("--") ? `${value}px` : String(value);
    style.setProperty?.(cssName(name), text);
  }
}

function asDomProps(props: Props): DomProps {
  // SAFETY: the reconciler calls setProps only with intrinsic element props, so the extra keys are DOM attributes, styles, or listeners.
  return props as DomProps;
}

export function domAdapter(): HostAdapter {
  return {
    createNode(type: string, fiber: Fiber) {
      const document = findDocument(fiber);
      if (type === "svg" || inSvg(fiber)) return document.createElementNS?.(SVG, type) ?? document.createElement(type);
      return document.createElement(type);
    },
    createText(text: string) {
      const node: DomNode = currentDocument?.createTextNode(text) ?? { nodeType: 3, data: text, textContent: text };
      return node;
    },
    setText(node, text) {
      const target: DomNode = node;
      target.data = text;
      target.textContent = text;
    },
    setProps(node, tag, props, previous) {
      const target: DomNode = node;
      const next = asDomProps(props);
      const before: DomProps = previous ? asDomProps(previous) : {};
      const handlers = listeners.get(target) ?? new Map<string, DomListener>();
      listeners.set(target, handlers);
      for (const name of new Set([...Object.keys(before), ...Object.keys(next)])) {
        if (name === "children" || name === "key" || name === "ref") continue;
        const value = next[name];
        const old = before[name];
        if (Object.is(value, old) && previous) continue;
        const event = eventName(name, tag, next);
        if (event) {
          const slot = `${event.type}:${event.capture}`;
          const existing = handlers.get(slot);
          if (existing) target.removeEventListener?.(event.type, existing, event.capture);
          if (value instanceof Function) {
            // SAFETY: callable onX props are registered directly as native DOM event listeners.
            const listener = value as DomListener;
            handlers.set(slot, listener);
            target.addEventListener?.(event.type, listener, event.capture);
          } else handlers.delete(slot);
          continue;
        }
        if (name === "style") {
          setStyle(target, next.style, before.style);
          continue;
        }
        if (name === "dangerouslySetInnerHTML") {
          target.innerHTML = next.dangerouslySetInnerHTML?.__html ?? "";
          continue;
        }
        if (name === "defaultValue") {
          target.defaultValue = String(value ?? "");
          if (!previous) target.value = target.defaultValue;
          continue;
        }
        if (name === "defaultChecked") {
          target.defaultChecked = Boolean(value);
          if (!previous) target.checked = target.defaultChecked;
          continue;
        }
        if (name === "value" || name === "checked" || name === "selected") {
          target[name] = value;
          continue;
        }
        const attribute = name === "className" ? "class" : name === "htmlFor" ? "for" : name;
        const stringified = /^(aria|data)-/.test(attribute);
        if (value === null || value === undefined || (value === false && !stringified)) target.removeAttribute?.(attribute);
        else target.setAttribute?.(attribute, value === true && !stringified ? "" : String(value));
      }
    },
    place(parent, children) {
      const target: DomNode = parent;
      if (!target?.insertBefore) return;
      let anchor: DomNode | null = null;
      for (let at = children.length - 1; at >= 0; at--) {
        const node: DomNode = children[at];
        if (node.parentNode !== target || (anchor !== null && !precedes(node, anchor))) target.insertBefore(node, anchor);
        anchor = node;
      }
    },
    remove(node) {
      const target: DomNode = node;
      target.parentNode?.removeChild?.(target);
    },
    hide(node, hidden) {
      const target: DomNode = node;
      if (hidden) target.style?.setProperty?.("display", "none", "important");
      else target.style?.removeProperty?.("display");
    },
  };
}

let currentDocument: DomDocument | null = null;

function precedes(node: DomNode, later: DomNode): boolean {
  for (let at = node.nextSibling; at; at = at.nextSibling) if (at === later) return true;
  return false;
}

function findDocument(fiber: Fiber): DomDocument {
  const container: DomNode | null = fiber.rootOf().node;
  // SAFETY: a DOM node of type 9 is itself a Document.
  const document = container?.ownerDocument ?? (container?.nodeType === 9 ? container as DomDocument : null);
  if (!document) throw new Error("This root's container has no ownerDocument to create elements in");
  currentDocument = document;
  return document;
}

export function createRoot(container: DomNode | null | undefined) {
  currentDocument = container?.ownerDocument ?? currentDocument;
  return createHookRoot(container ?? null, container?.ownerDocument?.createElement instanceof Function ? domAdapter() : null);
}

export function hydrateRoot(container: DomNode | null | undefined, element: Node) {
  const root = createRoot(container);
  root.render(element);
  return root;
}
