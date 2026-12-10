import type { Fiber, HostAdapter, Props } from "./fiber";
import { createHookRoot } from "./roots";

type DomNode = {
  ownerDocument?: DomDocument | null;
  nodeType?: number;
  appendChild?(child: DomNode): unknown;
  insertBefore?(child: DomNode, before: DomNode | null): unknown;
  removeChild?(child: DomNode): unknown;
  remove?(): void;
  childNodes?: ArrayLike<DomNode>;
  parentNode?: DomNode | null;
  setAttribute?(name: string, value: string): void;
  removeAttribute?(name: string): void;
  addEventListener?(type: string, listener: (event: unknown) => void, options?: unknown): void;
  removeEventListener?(type: string, listener: (event: unknown) => void, options?: unknown): void;
  textContent?: string | null;
  data?: string;
  style?: { setProperty?(name: string, value: string): void; removeProperty?(name: string): void } & Record<string, unknown>;
} & Record<string, unknown>;

type DomDocument = { createElement(type: string): DomNode; createElementNS?(namespace: string, type: string): DomNode; createTextNode(text: string): DomNode };

const SVG = "http://www.w3.org/2000/svg";

function inSvg(fiber: Fiber): boolean {
  for (let at = fiber.parent; at; at = at.parent) {
    if (at.kind !== "host") continue;
    if (at.type === "foreignObject") return false;
    if (at.type === "svg") return true;
  }
  return false;
}

const EVENT_NAMES: Record<string, string> = { doubleclick: "dblclick", focus: "focusin", blur: "focusout" };

function changeEvent(tag: string, props: Props): string {
  if (tag === "select") return "change";
  if (tag !== "input") return "input";
  const kind = String(props.type ?? "text");
  if (kind === "checkbox" || kind === "radio") return "click";
  if (kind === "file") return "change";
  return "input";
}

function eventName(prop: string, tag: string, props: Props): { type: string; capture: boolean } | null {
  if (!/^on[A-Z]/.test(prop)) return null;
  const capture = prop.endsWith("Capture") && !/^on(Got|Lost)PointerCapture$/.test(prop);
  const raw = prop.slice(2, capture ? -7 : undefined).toLowerCase();
  if (raw === "change") return { type: changeEvent(tag, props), capture };
  return { type: EVENT_NAMES[raw] ?? raw, capture };
}

const listeners = new WeakMap<object, Map<string, (event: unknown) => void>>();

function setStyle(node: DomNode, next: unknown, previous: unknown) {
  const style = node.style;
  if (!style) return;
  if (typeof next === "string") {
    (style as Record<string, unknown>).cssText = next;
    return;
  }
  const before = (previous && typeof previous === "object" ? previous : {}) as Record<string, unknown>;
  const after = (next && typeof next === "object" ? next : {}) as Record<string, unknown>;
  const cssName = (name: string) => (name.startsWith("--") ? name : name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`));
  for (const name of Object.keys(before)) if (!(name in after)) style.removeProperty?.(cssName(name));
  for (const [name, value] of Object.entries(after)) {
    const text = value === null || value === undefined || value === false ? "" : typeof value === "number" && value !== 0 && !name.startsWith("--") ? `${value}px` : String(value);
    style.setProperty?.(cssName(name), text);
  }
}

export function domAdapter(): HostAdapter {
  return {
    createNode(type: string, fiber: Fiber) {
      const document = findDocument(fiber);
      if (type === "svg" || inSvg(fiber)) return document.createElementNS?.(SVG, type) ?? document.createElement(type);
      return document.createElement(type);
    },
    createText(text: string) {
      return currentDocument?.createTextNode(text) ?? { nodeType: 3, data: text, textContent: text };
    },
    setText(node, text) {
      const target = node as DomNode;
      target.data = text;
      target.textContent = text;
    },
    setProps(node, tag, next: Props, previous: Props | null) {
      const target = node as DomNode;
      const before = previous ?? {};
      const handlers = listeners.get(target) ?? new Map<string, (event: unknown) => void>();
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
          if (typeof value === "function") {
            const listener = value as (event: unknown) => void;
            handlers.set(slot, listener);
            target.addEventListener?.(event.type, listener, event.capture);
          } else handlers.delete(slot);
          continue;
        }
        if (name === "style") {
          setStyle(target, value, old);
          continue;
        }
        if (name === "dangerouslySetInnerHTML") {
          target.innerHTML = (value as { __html?: string } | undefined)?.__html ?? "";
          continue;
        }
        if (name === "defaultValue" || name === "defaultChecked") {
          const property = name === "defaultValue" ? "value" : "checked";
          target[name] = name === "defaultValue" ? String(value ?? "") : Boolean(value);
          if (!previous) target[property] = target[name];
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
      const target = parent as DomNode;
      if (!target?.insertBefore) return;
      const nodes = children as DomNode[];
      let anchor: DomNode | null = null;
      for (let at = nodes.length - 1; at >= 0; at--) {
        const node = nodes[at];
        if (node.parentNode !== target || (anchor !== null && !precedes(node, anchor))) target.insertBefore(node, anchor);
        anchor = node;
      }
    },
    remove(node) {
      const target = node as DomNode;
      target.parentNode?.removeChild?.(target);
    },
  };
}

let currentDocument: DomDocument | null = null;

function precedes(node: DomNode, later: DomNode): boolean {
  for (let at = node.nextSibling as DomNode | null | undefined; at; at = at.nextSibling as DomNode | null | undefined) if (at === later) return true;
  return false;
}

function findDocument(fiber: Fiber): DomDocument {
  const root = fiber.rootOf();
  const container = root.node as DomNode;
  const document = container?.ownerDocument ?? (container?.nodeType === 9 ? (container as unknown as DomDocument) : null);
  if (!document) throw new Error("This root's container has no ownerDocument to create elements in");
  currentDocument = document;
  return document;
}

export function createRoot(container: unknown) {
  const node = container as DomNode | null;
  currentDocument = node?.ownerDocument ?? currentDocument;
  return createHookRoot(container, typeof node?.ownerDocument?.createElement === "function" ? domAdapter() : null);
}

export function hydrateRoot(container: unknown, element: unknown) {
  const root = createRoot(container);
  root.render(element);
  return root;
}
