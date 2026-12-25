import { colorScheme, effect, inputModality, keyboardFrame, lifecycle, network, pixelRatio, platform, reduceMotion, untracked, UrlScheme, wakeCount, windowSize } from "nsh";
import { Application, currentWindow } from "nsh/desktop";

import { getRuntimeApiBaseUrl, IN_APP_ORIGIN } from "../state/runtime-switch";
import { writeStorageNow } from "../state/storage";
import { Capacitor } from "./capacitor/core";
import { namedNodeMap } from "./attributes";
import { type FocusedField, focusedField } from "./focus";
import { openExternal } from "./open";
import { appPage, pageHasFocus } from "./page";
import { desktopWindowsAvailable as desktopAvailable } from "./desktop-windows";

export type HostListener = ((event: Event) => void) | { handleEvent(event: Event): void };

type MediaQuery = {
  readonly media: string;
  readonly matches: boolean;
  get onchange(): ((event: Event) => void) | null;
  set onchange(handler: ((event: Event) => void) | null);
  addEventListener(type: string, listener: HostListener): void;
  removeEventListener(type: string, listener: HostListener): void;
  addListener(listener: (event: Event) => void): void;
  removeListener(listener: (event: Event) => void): void;
};

const phone = platform.os === "ios" || platform.os === "android";

const touch = platform.idiom === "phone" || platform.idiom === "pad";

function noDom(name: string): never {
  throw new Error(`${name}: NSH has no DOM; a packages/ui path that builds or measures DOM nodes is hand work there`);
}

const windowEvents = new EventTarget();
const documentEvents = new EventTarget();
const viewportEvents = new EventTarget();

const fire = (target: EventTarget, type: string) => target.dispatchEvent(new Event(type));

function viewportHeight(): number {
  const keyboard = phone ? keyboardFrame().height : 0;
  return Math.max(0, windowSize().height - keyboard);
}

function evaluate(query: string): boolean {
  const clauses = query.split(/\s*,\s*/);
  return clauses.some((clause) => clause.split(/\s+and\s+/i).every((part) => feature(part.trim().replace(/^only\s+screen\s*/i, "").replace(/^screen\s*/i, ""))));
}

function feature(part: string): boolean {
  if (part === "" || part === "all") return true;
  const match = /^\(\s*([a-z-]+)\s*(?::\s*([^)]+?))?\s*\)$/i.exec(part);
  if (!match) return false;
  const [, name, rawValue] = match;
  const value = rawValue?.trim();
  const { width, height } = windowSize();
  const px = (text: string | undefined) => Number.parseFloat(text ?? "");
  switch (name) {
    case "prefers-color-scheme": return value === colorScheme();
    case "prefers-reduced-motion": return value === "reduce" ? reduceMotion() : value === "no-preference" ? !reduceMotion() : false;
    case "pointer": return value === "coarse" ? touch : value === "fine" ? !touch : false;
    case "any-pointer": return value === "coarse" ? touch : value === "fine" ? !touch : false;
    case "hover": return value === "none" ? touch : value === "hover" ? !touch : false;
    case "any-hover": return value === "none" ? touch : value === "hover" ? !touch : false;
    case "orientation": return value === "landscape" ? width >= height : value === "portrait" ? height > width : false;
    case "min-width": return width >= px(value);
    case "max-width": return width <= px(value);
    case "min-height": return height >= px(value);
    case "max-height": return height <= px(value);
    case "display-mode": {
      const page = appPage();
      return page === globalThis ? value === "standalone" : page.matchMedia(part).matches;
    }
    default: return false;
  }
}

type QueryEntry = { query: string; matches: boolean; target: EventTarget; list: MediaQuery };

const queries = new Set<QueryEntry>();

function matchMedia(query: string): MediaQuery {
  const target = new EventTarget();
  const heard = new Set<HostListener>();
  let onchange: ((event: Event) => void) | null = null;
  const watch = () => {
    if (heard.size > 0 || onchange) {
      if (!queries.has(entry)) {
        entry.matches = untracked(() => evaluate(query));
        queries.add(entry);
      }
    } else queries.delete(entry);
  };
  const list: MediaQuery = {
    media: query,
    get matches() {
      return untracked(() => evaluate(query));
    },
    get onchange() {
      return onchange;
    },
    set onchange(handler) {
      onchange = handler;
      watch();
    },
    addEventListener: (type, listener) => {
      target.addEventListener(type, listener);
      if (type === "change") heard.add(listener);
      watch();
    },
    removeEventListener: (type, listener) => {
      target.removeEventListener(type, listener);
      if (type === "change") heard.delete(listener);
      watch();
    },
    addListener: (listener) => list.addEventListener("change", listener),
    removeListener: (listener) => list.removeEventListener("change", listener),
  };
  const entry: QueryEntry = { query, matches: false, target, list };
  return list;
}

function mediaChanged() {
  for (const entry of queries) {
    const next = evaluate(entry.query);
    if (next === entry.matches) continue;
    entry.matches = next;
    const event = Object.assign(new Event("change"), { matches: next, media: entry.query });
    entry.list.onchange?.(event);
    entry.target.dispatchEvent(event);
  }
}

type HistoryState = string | number | boolean | null | { readonly [key: string]: HistoryState } | readonly HistoryState[];

type HistoryEntry = { url: string; state: HistoryState };

const pageAddress = platform.os === "web" ? UrlScheme.url() : null;
const contextWindowId = pageAddress && URL.canParse(pageAddress) ? new URL(pageAddress).searchParams.get("contextWindow") : null;
const firstEntry: HistoryEntry = { url: contextWindowId ? `/?${new URLSearchParams({ contextWindow: contextWindowId })}` : "/", state: null };

const history = { entries: [firstEntry], index: 0 };

export function appOrigin(): string {
  try {
    return new URL(getRuntimeApiBaseUrl()).origin;
  } catch {
    return IN_APP_ORIGIN;
  }
}

const baseOrigin = appOrigin;

function currentUrl(): URL {
  const raw = history.entries[history.index]?.url ?? "/";
  try {
    return new URL(raw, `${baseOrigin()}/`);
  } catch {
    return new URL(`${baseOrigin()}/`);
  }
}

function sameApp(target: URL): boolean {
  return target.origin === baseOrigin();
}

function navigateInApp(url: string, mode: "push" | "replace") {
  const previousHash = currentUrl().hash;
  const target = new URL(url, currentUrl());
  const relative = `${target.pathname}${target.search}${target.hash}`;
  if (mode === "push") {
    history.entries = [...history.entries.slice(0, history.index + 1), { url: relative, state: null }];
    history.index = history.entries.length - 1;
  } else {
    history.entries[history.index] = { url: relative, state: null };
  }
  windowEvents.dispatchEvent(Object.assign(new Event("popstate"), { state: null }));
  if (target.hash !== previousHash) fire(windowEvents, "hashchange");
}

function reload() {
  if (desktopAvailable) Application.restart();
  else throw new Error("location.reload: the NSH phone build has no app restart yet");
}

const hostLocation = {
  get href() { return currentUrl().href; },
  set href(url: string) { hostLocation.assign(url); },
  get origin() { return currentUrl().origin; },
  get protocol() { return currentUrl().protocol; },
  get host() { return currentUrl().host; },
  get hostname() { return currentUrl().hostname; },
  get port() { return currentUrl().port; },
  get pathname() { return currentUrl().pathname; },
  get search() { return currentUrl().search; },
  get hash() { return currentUrl().hash; },
  assign(url: string) {
    const target = new URL(url, currentUrl());
    if (sameApp(target)) navigateInApp(target.href, "push");
    else openExternal(target.href);
  },
  replace(url: string) {
    const target = new URL(url, currentUrl());
    if (sameApp(target)) navigateInApp(target.href, "replace");
    else openExternal(target.href);
  },
  reload,
  toString() { return currentUrl().href; },
};

const historyApi = {
  get length() { return history.entries.length; },
  get state() { return history.entries[history.index]?.state ?? null; },
  scrollRestoration: "manual",
  pushState(state: HistoryState, _title: string, url?: string | URL | null) {
    const next = url == null ? history.entries[history.index].url : String(url);
    history.entries = [...history.entries.slice(0, history.index + 1), { url: next, state }];
    history.index = history.entries.length - 1;
  },
  replaceState(state: HistoryState, _title: string, url?: string | URL | null) {
    const next = url == null ? history.entries[history.index].url : String(url);
    history.entries[history.index] = { url: next, state };
  },
  go(delta = 0) {
    const index = Math.min(history.entries.length - 1, Math.max(0, history.index + delta));
    if (index === history.index) return;
    history.index = index;
    windowEvents.dispatchEvent(Object.assign(new Event("popstate"), { state: history.entries[index].state }));
  },
  back() { historyApi.go(-1); },
  forward() { historyApi.go(1); },
};

const hostViewport = Object.defineProperties(viewportEvents, {
  width: { get: () => untracked(windowSize).width, enumerable: true },
  height: { get: () => untracked(viewportHeight), enumerable: true },
  offsetTop: { value: 0, enumerable: true },
  offsetLeft: { value: 0, enumerable: true },
  pageTop: { value: 0, enumerable: true },
  pageLeft: { value: 0, enumerable: true },
  scale: { value: 1, enumerable: true },
});

const hostNodes = new WeakSet<object>();
const hostElements = new WeakSet<object>();
const hostMetaElements = new WeakSet<object>();

function asNode<Value extends object>(node: Value): Value {
  hostNodes.add(node);
  return node;
}

function asElement<Value extends object>(node: Value): Value {
  hostElements.add(node);
  return asNode(node);
}

export { asElement, asNode };

const NODE_TYPES = { ELEMENT_NODE: 1, TEXT_NODE: 3, COMMENT_NODE: 8, DOCUMENT_NODE: 9, DOCUMENT_TYPE_NODE: 10, DOCUMENT_FRAGMENT_NODE: 11 } as const;

function domClass(name: string, members: WeakSet<object>) {
  const DomClass = function (): never {
    throw new TypeError("Illegal constructor");
  };
  Object.defineProperty(DomClass, "name", { value: name });
  Object.defineProperty(DomClass, Symbol.hasInstance, { value: (candidate: Node) => members.has(candidate) });
  return DomClass;
}

function refusedByField(member: string) {
  return (): never => {
    throw new Error(`${member}: the focused field's stand-in has no place in a document tree`);
  };
}

function elementStub(tag: string) {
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

function hidden(): boolean {
  return lifecycle() === "background";
}

function fieldElement(field: FocusedField) {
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

type FieldElement = ReturnType<typeof fieldElement>;

const elementOfFocusedField = new WeakMap<FocusedField, FieldElement>();

function focusedFieldElement(): FieldElement | null {
  const field = untracked(focusedField);
  if (!field) return null;
  const known = elementOfFocusedField.get(field);
  if (known) return known;
  const element = fieldElement(field);
  elementOfFocusedField.set(field, element);
  return element;
}

type DocumentState = {
  readonly visibilityState: "hidden" | "visible";
  readonly hidden: boolean;
  readonly defaultView: typeof globalThis;
  readonly activeElement: FieldElement | null;
};

function focused(): boolean {
  return lifecycle() === "active";
}

// SAFETY: the descriptors below add exactly DocumentState's getters to documentEvents.
const hostDocument = Object.assign(Object.defineProperties(documentEvents, {
  visibilityState: { get: () => (untracked(hidden) ? "hidden" : "visible"), enumerable: true },
  hidden: { get: () => untracked(hidden), enumerable: true },
  defaultView: { get: () => globalThis, enumerable: true },
  activeElement: { get: focusedFieldElement, enumerable: true },
}) as typeof documentEvents & DocumentState, {
  nodeType: 9,
  hasFocus: () => untracked(focused),
  documentElement: elementStub("html"),
  body: elementStub("body"),
  head: elementStub("head"),
  title: "",
  referrer: "",
  createElement: (tag: string) => elementStub(tag),
  createElementNS: (_namespace: string, tag: string) => elementStub(tag),
  createTextNode: (text: string) => asNode({ nodeType: 3, textContent: text }),
  createRange: () => noDom("document.createRange"),
  createTreeWalker: () => noDom("document.createTreeWalker"),
  getElementById: () => null,
  querySelector: <Found extends Element = Element>(_selector: string): Found | null => null,
  querySelectorAll: <Found extends Element = Element>(_selector: string): Found[] => [],
  getSelection: () => null,
  elementFromPoint: () => null,
  execCommand: () => false,
});
asNode(hostDocument);

const domClasses = {
  Node: Object.assign(domClass("Node", hostNodes), NODE_TYPES),
  Element: domClass("Element", hostElements),
  HTMLElement: domClass("HTMLElement", hostElements),
  HTMLMetaElement: domClass("HTMLMetaElement", hostMetaElements),
};

const windowProperties = {
  window: { value: globalThis, writable: true },
  self: { value: globalThis, writable: true },
  document: { value: hostDocument, writable: true },
  location: { get: () => hostLocation, set: (url: string) => hostLocation.assign(url) },
  history: { value: historyApi, writable: true },
  visualViewport: { value: hostViewport, writable: true },
  innerWidth: { get: () => untracked(windowSize).width },
  innerHeight: { get: () => untracked(viewportHeight) },
  outerWidth: { get: () => untracked(windowSize).width },
  outerHeight: { get: () => untracked(windowSize).height },
  devicePixelRatio: { get: () => untracked(pixelRatio) },
  screen: {
    value: {
      get width() { return untracked(windowSize).width; },
      get height() { return untracked(windowSize).height; },
      get availWidth() { return untracked(windowSize).width; },
      get availHeight() { return untracked(windowSize).height; },
      get orientation() { const { width, height } = untracked(windowSize); return { type: width >= height ? "landscape-primary" : "portrait-primary", angle: 0 }; },
    },
    writable: true,
  },
  isSecureContext: { value: true, writable: true },
  matchMedia: { value: matchMedia, writable: true },
  open: {
    value: (url?: string | URL, target?: string, features?: string) => {
      return url ? openExternal(String(new URL(String(url), currentUrl())), target, features) : null;
    },
    writable: true,
  },
  focus: { value: () => { if (desktopAvailable) currentWindow().focus(); }, writable: true },
  close: { value: () => { if (desktopAvailable) currentWindow().close(); }, writable: true },
  // The host has no idle signal, so an idle period starts on a timer turn, before
  // any timeout. As in a browser, the deadline's timeRemaining() counts down that
  // period, 50 ms at most (https://w3c.github.io/requestidlecallback/).
  requestIdleCallback: {
    value: (callback: (deadline: { readonly didTimeout: boolean; timeRemaining(): number }) => void, options?: { timeout?: number }) =>
      setTimeout(() => {
        const end = Date.now() + 50;
        callback({ didTimeout: false, timeRemaining: () => Math.max(0, end - Date.now()) });
      }, Math.min(options?.timeout ?? 1, 50)),
    writable: true,
  },
  cancelIdleCallback: { value: (handle: ReturnType<typeof setTimeout>) => clearTimeout(handle), writable: true },
  addEventListener: { value: (type: string, listener: HostListener | null, options?: Parameters<EventTarget["addEventListener"]>[2]) => listener && windowEvents.addEventListener(type, listener, options), writable: true },
  removeEventListener: { value: (type: string, listener: HostListener | null, options?: Parameters<EventTarget["removeEventListener"]>[2]) => listener && windowEvents.removeEventListener(type, listener, options), writable: true },
  dispatchEvent: { value: (event: Event) => windowEvents.dispatchEvent(event), writable: true },
} satisfies PropertyDescriptorMap;

export const installed = !("window" in globalThis);

const PLAYER_FRAME_SIZE_PROPERTIES = ["innerWidth", "innerHeight", "outerWidth", "outerHeight", "screen", "visualViewport", "matchMedia"] as const;

if (!installed && platform.os === "web") {
  effect(() => Application.on("quit", () => {
    fire(globalThis, "pagehide");
    fire(document, "freeze");
    writeStorageNow();
  }));
  for (const name of PLAYER_FRAME_SIZE_PROPERTIES) Object.defineProperty(globalThis, name, { ...windowProperties[name], configurable: true, enumerable: true });
  let webSize = untracked(windowSize);
  effect(() => {
    const next = windowSize();
    untracked(() => {
      if (next.width === webSize.width && next.height === webSize.height) return;
      webSize = next;
      globalThis.dispatchEvent(new Event("resize"));
      mediaChanged();
    });
  });
  effect(() => {
    colorScheme();
    reduceMotion();
    inputModality();
    untracked(mediaChanged);
  });
  Object.defineProperty(document, "hasFocus", { value: () => pageHasFocus() ?? untracked(focused), configurable: true });
  let webFocused = untracked(focused);
  effect(() => {
    const next = focused();
    untracked(() => {
      if (next === webFocused) return;
      webFocused = next;
      fire(globalThis, next ? "focus" : "blur");
    });
  });
}

if (installed) {
  for (const [name, descriptor] of Object.entries(windowProperties)) Object.defineProperty(globalThis, name, { ...descriptor, configurable: true, enumerable: true });
  for (const [name, value] of Object.entries(domClasses)) {
    if (!(name in globalThis)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  if (phone) Object.defineProperty(globalThis, "Capacitor", { value: Capacitor, configurable: true, writable: true });

  let size = untracked(windowSize);
  let landscape = size.width >= size.height;
  let viewport = untracked(viewportHeight);
  effect(() => {
    const next = windowSize();
    const nextViewport = viewportHeight();
    untracked(() => {
      if (next.width !== size.width || next.height !== size.height) {
        size = next;
        fire(windowEvents, "resize");
        if (landscape !== next.width >= next.height) {
          landscape = next.width >= next.height;
          fire(windowEvents, "orientationchange");
        }
      }
      if (nextViewport !== viewport || next.width !== size.width) {
        viewport = nextViewport;
        fire(viewportEvents, "resize");
      }
      mediaChanged();
    });
  });
  effect(() => {
    colorScheme();
    reduceMotion();
    inputModality();
    untracked(mediaChanged);
  });
  let wasHidden = untracked(hidden);
  let wasFocused = untracked(focused);
  effect(() => {
    const nowHidden = hidden();
    const nowFocused = focused();
    untracked(() => {
      if (nowFocused !== wasFocused) {
        wasFocused = nowFocused;
        fire(windowEvents, nowFocused ? "focus" : "blur");
      }
      if (nowHidden !== wasHidden) {
        wasHidden = nowHidden;
        if (nowHidden) fire(windowEvents, "pagehide");
        fire(documentEvents, "visibilitychange");
        if (nowHidden) fire(documentEvents, "freeze");
        else {
          fire(documentEvents, "resume");
          fire(windowEvents, "pageshow");
        }
      }
    });
  });
  let wakes = untracked(wakeCount);
  effect(() => {
    const now = wakeCount();
    untracked(() => {
      if (now === wakes) return;
      wakes = now;
      fire(windowEvents, "openchamber:system-resume");
    });
  });
  let wasOnline = untracked(network).online;
  effect(() => {
    const online = network().online;
    untracked(() => {
      if (online === wasOnline) return;
      wasOnline = online;
      fire(windowEvents, online ? "online" : "offline");
    });
  });
}

export type DesktopShellIdentity = {
  electron: { runtime: string; arch: string; trayEnabled: boolean; nativeFrame: boolean; transparentWindow: boolean };
  platform: "darwin" | "win32" | "linux";
};

export function installDesktopShell<Bridge extends object>(bridge: Bridge, identity: DesktopShellIdentity): void {
  Object.assign(globalThis, {
    __OPENCHAMBER_DESKTOP__: bridge,
    __OPENCHAMBER_ELECTRON__: identity.electron,
    __OPENCHAMBER_PLATFORM__: identity.platform,
  });
}

export function emitToPackagesUi<Detail>(event: string, detail?: Detail): void {
  windowEvents.dispatchEvent(detail === undefined ? new Event(event) : new CustomEvent(event, { detail }));
}

type HostWindowEvents = Pick<EventTarget, "addEventListener" | "removeEventListener" | "dispatchEvent">;

declare global {
  interface Window {
    screen: typeof windowProperties.screen.value;
    open: typeof windowProperties.open.value;
    requestIdleCallback: typeof windowProperties.requestIdleCallback.value;
    cancelIdleCallback: typeof windowProperties.cancelIdleCallback.value;
    parent?: Pick<typeof globalThis, "location" | "history" | "navigator" | "Notification" | "matchMedia">;
  }

  interface Node {
    readonly nodeType: number;
    readonly nodeName: string;
    textContent: string | null;
    readonly childNodes: readonly Node[];
    readonly parentNode: Node | null;
    readonly firstChild: Node | null;
    readonly lastChild: Node | null;
    insertBefore<Inserted extends Node>(node: Inserted, child: Node | null): Inserted;
    appendChild<Appended extends Node>(node: Appended): Appended;
    removeChild<Removed extends Node>(child: Removed): Removed;
  }

  interface Element extends Node {
    readonly tagName: string;
    readonly localName: string;
    id: string;
    className: string;
    readonly parentElement: Element | null;
    readonly attributes: NamedNodeMap;
    readonly innerHTML: string;
    readonly outerHTML: string;
    closest(selector: string): Element | null;
    matches(selector: string): boolean;
    contains(other: Node | null): boolean;
    getAttribute(name: string): string | null;
    hasAttribute(name: string): boolean;
    setAttribute(name: string, value: string): void;
    removeAttribute(name: string): void;
    querySelector<Found extends Element = Element>(selectors: string): Found | null;
    querySelectorAll<Found extends Element = Element>(selectors: string): Found[];
    prepend(...nodes: (Node | string)[]): void;
    append(...nodes: (Node | string)[]): void;
    remove(): void;
  }

  interface HTMLElement {
    readonly isContentEditable: boolean;
    focus(): void;
    blur(): void;
  }

  var Node: { readonly prototype: Node; new (): never } & typeof NODE_TYPES;
  var Element: { readonly prototype: Element; new (): never };
  var HTMLElement: { readonly prototype: HTMLElement; new (): never };
  var HTMLMetaElement: { readonly prototype: HTMLMetaElement; new (): never };

  var window: typeof globalThis & Window;
  var document: typeof hostDocument;
  var location: typeof hostLocation;
  var history: typeof historyApi;
  var visualViewport: typeof hostViewport;
  var innerWidth: number;
  var innerHeight: number;
  var devicePixelRatio: number;
  var matchMedia: (query: string) => MediaQuery;
  var addEventListener: HostWindowEvents["addEventListener"];
  var removeEventListener: HostWindowEvents["removeEventListener"];
  var dispatchEvent: HostWindowEvents["dispatchEvent"];
}
