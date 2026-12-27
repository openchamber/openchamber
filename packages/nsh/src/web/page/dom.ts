import type { ViewRef } from "nsh";

export interface PageEvent {
  type: string;
  target: PageElement;
  currentTarget: PageElement;
  timeStamp: number;
  detail: number;
  button: number;
  pointerId: number;
  clientX: number;
  clientY: number;
  key: string;
  code: string;
  keyCode: number;
  repeat: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  touches?: { readonly length: number };
  isComposing: boolean;
  buttons: number;
  relatedTarget: PageElement | null;
  pointerType: string;
  pressure: number;
  tiltX: number;
  tiltY: number;
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  dataTransfer: PageTransfer | null;
  readonly clipboardData?: { getData(type: string): string; setData(type: string, value: string): void } | null;
  getCoalescedEvents?(): readonly PageEvent[];
  preventDefault(): void;
  stopPropagation(): void;
  stopImmediatePropagation(): void;
}

export type PageTransfer = {
  readonly types: readonly string[];
  readonly items: Iterable<{ kind: string; type: string; getAsFile(): File | null; webkitGetAsEntry?(): { isDirectory: boolean } | null }>;
  dropEffect: string;
  getData(type: string): string;
};

export type DragMoves = { move(event: PageEvent): void; end(): void };

export type PageRect = { left: number; top: number; width: number; height: number };

export interface PageNode {
  readonly nodeType: number;
  readonly parentNode: PageElement | null;
  readonly _keyFocus?: boolean;
  readonly previousSibling: PageNode | null;
  readonly nextSibling: PageNode | null;
  readonly firstChild: PageNode | null;
  readonly isConnected: boolean;
  data?: string;
  cloneNode(deep: boolean): PageNode;
  remove(): void;
}

export type PageFrame = { width: number; height: number };

export type PageAnimationRun = {
  readonly finished: Promise<void>;
  readonly playState: string;
  readonly effect: { getComputedTiming(): { endTime?: number }; getKeyframes(): readonly Record<string, string | number | null | undefined>[] } | null;
};

export type PageAnimation = { onfinish: (() => void) | null; cancel(): void };

export type EngineNode = ViewRef;

export type Value = string | number | bigint | boolean | null | undefined | File | Uint8Array | PageNode | EngineNode | PageAnimated | Handler | (() => Value) | readonly Value[] | Values;

export type PageAnimated = { set(value: number): void; getValue(): Promise<number> };

export type Values = { [name: string]: Value };

export type Template = readonly [tag: string, kept: number, props: readonly Value[] | string, ...children: (string | Template)[]];

export type Handler = (payload: Value) => void;

export interface PageFacts {
  tag: string;
  owner: Value;
  handlers: Map<string, Handler>;
  heard?: Set<string>;
  pressable?: boolean;
  class?: string;
  given?: Value;
  listed?: string;
  base?: string;
  style?: Values;
  state?: Values;
  disabled?: boolean;
  focusable?: boolean;
  hidden?: boolean;
  selectable?: boolean;
  said?: Values;
  over?: PageElement;
  also?: Map<string, Set<Handler>>;
  keys?: (event: PageEvent) => boolean;
  drag?: (event: PageEvent) => DragMoves | undefined;
  dragTouch?: string;
  capture?: Value;
  longPress?: number;
  activation?: Values;
  pan?: Values;
  role?: string;
  named?: Values;
  source?: string;
  shown?: string;
  sized?: Set<() => void>;
  ref?: ViewRef;
  content?: PageElement;
  guest?: EngineNode;
  spread?: (props: Values) => void;
  set?: (name: string, value: Value) => void;
  settle?: () => void;
  frame?: PageFrame;
  gliding?: PageAnimation;
  follows?: { node: EngineNode; moves: readonly string[]; end(): void };
}

export interface PageElement extends PageNode {
  $page?: PageFacts;
  $pageSheets?: PageSheet[];
  readonly tagName: string;
  readonly ownerDocument: PageDocument;
  readonly firstElementChild: PageElement | null;
  readonly firstChild: PageNode | null;
  readonly children: Iterable<PageElement>;
  readonly offsetParent: PageElement | null;
  readonly clientTop: number;
  readonly clientLeft: number;
  readonly classList: { add(name: string): void; remove(name: string): void; toggle(name: string, on?: boolean): boolean; contains(name: string): boolean };
  readonly style: Record<string, string> & { setProperty(name: string, value: string): void };
  readonly clientWidth: number;
  readonly clientHeight: number;
  readonly offsetLeft: number;
  readonly offsetTop: number;
  readonly offsetWidth: number;
  readonly offsetHeight: number;
  readonly scrollWidth: number;
  readonly scrollHeight: number;
  scrollLeft: number;
  scrollTop: number;
  className: string;
  tabIndex: number;
  value: string;
  disabled: boolean;
  readOnly: boolean;
  rows: number;
  src: string;
  appendChild(node: PageNode): PageNode;
  insertBefore(node: PageNode, before: PageNode | null): PageNode;
  replaceChildren(...nodes: PageNode[]): void;
  cloneNode(deep: boolean): PageElement;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  removeAttribute(name: string): void;
  hasAttribute(name: string): boolean;
  getAttributeNames(): string[];
  matches(selector: string): boolean;
  contains(node: PageNode | null): boolean;
  moveBefore?(node: PageNode, before: PageNode | null): void;
  querySelectorAll(selector: string): Iterable<PageElement>;
  querySelector(selector: string): PageElement | null;
  closest(selector: string): PageElement | null;
  compareDocumentPosition(node: PageNode): number;
  getClientRects(): { readonly length: number };
  checkVisibility?(options: { visibilityProperty: boolean }): boolean;
  setPointerCapture(pointer: number): void;
  scrollBy(options: { left?: number; top?: number; behavior?: "smooth" | "instant" }): void;
  id: string;
  inert: boolean;
  readonly textContent: string | null;
  addEventListener(type: string, listener: (event: PageEvent) => void, options?: { passive?: boolean; capture?: boolean }): void;
  removeEventListener(type: string, listener: (event: PageEvent) => void, options?: { capture?: boolean }): void;
  getBoundingClientRect(): PageRect;
  setPointerCapture(pointerId: number): void;
  getAnimations(): readonly PageAnimationRun[];
  animate(frames: readonly Record<string, string>[], options: { duration: number; delay: number; easing: string; fill: string }): PageAnimation;
  focus(options?: { preventScroll?: boolean; focusVisible?: boolean }): void;
  blur(): void;
  select?(): void;
  setSelectionRange?(start: number, end: number): void;
  scrollTo(options: { left?: number; top?: number; behavior?: "smooth" | "instant" }): void;
  scrollIntoView(options: { block?: string; inline?: string; behavior?: "smooth" | "instant" }): void;
}

export type PageSheet = { replaceSync(css: string): void };

export interface PageDocument {
  readonly defaultView: PageWindow;
  adoptedStyleSheets: PageSheet[];
  readonly activeElement: PageElement | null;
  readonly body: PageElement;
  addEventListener(type: string, listener: (event: PageEvent) => void, options?: { capture?: boolean; passive?: boolean }): void;
  elementFromPoint(x: number, y: number): PageElement | null;
  createElement(tag: string): PageElement;
  createTextNode(text: string): PageNode;
  createRange(): { selectNodeContents(node: PageNode): void; getClientRects(): Iterable<PageRect> };
  importNode(node: PageElement, deep: boolean): PageElement;
}

export type PageSize = { target: PageElement; contentRect: PageRect; borderBoxSize: readonly { inlineSize: number; blockSize: number }[] };

export interface PageStyle {
  fontFamily: string;
  lineHeight: string;
  display: string;
  flexDirection: string;
  width: string;
  height: string;
  paddingTop: string;
  paddingBottom: string;
  paddingLeft: string;
  paddingRight: string;
  userSelect: string;
  overflowX: string;
  overflowY: string;
  direction: string;
  whiteSpace: string;
}

export type PageRange = { getBoundingClientRect(): PageRect; intersectsNode(node: PageNode): boolean; toString(): string; selectNodeContents(node: PageNode): void; setEnd(node: PageNode, offset: number): void; readonly startContainer: PageNode; readonly startOffset: number; readonly endContainer: PageNode; readonly endOffset: number; cloneRange(): PageRange };

export type PageSelection = {
  readonly rangeCount: number;
  readonly isCollapsed: boolean;
  readonly anchorNode: PageNode | null;
  readonly focusNode: PageNode | null;
  getRangeAt(index: number): PageRange;
  removeAllRanges(): void;
  selectAllChildren(node: PageNode): void;
  toString(): string;
};

export interface PageWindow {
  readonly event?: { readonly type: string };
  readonly location: { search: string; origin: string; href: string };
  readonly localStorage: { readonly length: number; key(index: number): string | null; getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void };
  readonly CSSStyleSheet: new () => PageSheet;
  readonly MutationObserver: new (changed: () => void) => { observe(target: PageElement, options: { childList: boolean }): void; disconnect(): void };
  readonly DOMParser: new () => { parseFromString(text: string, type: string): { documentElement: PageElement } };
  readonly ResizeObserver: new (changed: (entries: readonly PageSize[]) => void) => { observe(element: PageElement): void; unobserve(element: PageElement): void; disconnect(): void };
  matchMedia(query: string): { readonly matches: boolean };
  getSelection(): PageSelection | null;
  readonly CSS: { supports(name: string, value: string): boolean };
  getComputedStyle(element: PageElement): PageStyle;
  fetch(url: string, init?: { method: string; headers: Record<string, string>; redirect: "manual"; body?: Uint8Array }): Promise<PageAnswer>;
}

export type PageAnswer = {
  readonly type: string;
  readonly status: number;
  readonly headers: { forEach(each: (value: string, name: string) => void): void };
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
};
