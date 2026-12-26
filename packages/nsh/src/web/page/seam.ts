import type { Accessor } from "nsh";

import type { EngineNode, PageElement, PageNode, Template, Value, Values, PageEvent } from "./dom";

export type Owner = EngineNode | null;

export type PageProps = Values;

export type PageLayer = {
  owns(value: Value): boolean;
  element(tag: string): PageElement;
  text(value: Value): PageNode;
  ref(element: PageElement): EngineNode;
  made(template: Template): PageNode[];
  prop(element: PageElement, name: string, value: Value): void;
  bind(element: PageElement, name: string, read: () => Value): boolean;
  insert(parent: PageElement, value: Value, before?: PageNode | null): void;
  append(parent: PageElement, child: Value): void;
  spread(element: PageElement, props: PageProps): void;
  component(name: string, props: PageProps, engine: (props: PageProps) => Value): Value;
};

export type PageField = {
  config(config: Values, decorated: boolean): void;
  value(text: string): void;
  decorations(list: readonly Values[]): void;
  command(name: string, ...args: (string | number)[]): void;
  release(): void;
};

export type PageInput = {
  keys(event: PageEvent, focus: PageElement | null, binding: number): boolean;
  keyDown(event: PageEvent, focus: PageElement, inside?: boolean): boolean;
  keyUp(event: PageEvent, inside?: boolean): boolean;
  presses(focus: PageElement): boolean;
  pressKey(event: PageEvent, focus: PageElement): void;
  tab(back: boolean, focus: PageElement | null): boolean;
  scrollKey(event: PageEvent, focus: PageElement | null, hover: readonly [number, number] | undefined): boolean;
  pointerDown(event: PageEvent): boolean | "own";
  pointerMove(event: PageEvent): void;
  pointerUp(event: PageEvent, cancelled: boolean): void;
  click(event: PageEvent): boolean;
  contextMenu(event: PageEvent, keyboard: boolean): boolean | undefined;
  wheel(event: PageEvent, guarded: boolean): boolean;
  selects(target: PageElement): boolean;
  pressFocus(target: PageElement): boolean;
  blocks(): boolean;
  fileOver(event: PageEvent): boolean;
  fileLeave(event: PageEvent): void;
  fileDrop(event: PageEvent): boolean;
};

export type EngineInput = {
  point(event: { clientX: number; clientY: number; target: PageElement }): readonly [number, number];
  guardedWheel(event: PageEvent): void;
  keyCode(event: { key: string; code?: string; shiftKey?: boolean; altKey?: boolean }): number;
  readonly apple: boolean;
  focused(element: PageElement, on: boolean): void;
  modals(): readonly PageElement[];
  keepPointer(pointer: number): void;
  newestBinding(): number;
  overFocused(binding: number): boolean;
  isBinding(binding: number): boolean;
};

export type TouchPhase = "start" | "move" | "end" | "cancel";

export type PageTouches = {
  isProp(name: string): boolean;
  set(element: PageElement, name: string, value: Value, owner: Value): void;
  gate(element: PageElement, value: Value): void;
  hears(element: PageElement): boolean;
  dispatch(touch: { phase: TouchPhase; points: readonly Record<string, Value | readonly PageElement[]>[]; activated?: PageElement }): void;
};

export type GuestInput = "press" | "touch" | "pan" | "wheel" | "scroll" | "menu" | "file";

export interface PageSeam {
  input(hooks: PageInput): EngineInput;
  touches(place: { inside(outer: PageElement, inner: PageElement): boolean; responder(element: PageElement | null, block: boolean): void }): PageTouches;
  install(layer: PageLayer): void;
  paged(): boolean;
  within<T>(on: boolean, render: () => T): T;
  field(place: (field: PageElement) => void, report: (name: string, payload: Value) => void, hears: (name: string) => boolean): PageField;
  hold(node: EngineNode, element: PageElement): void;
  place(node: EngineNode, element: PageElement): void;
  mirror(node: EngineNode, scroller: PageElement): void;
  back(listener: () => void): () => void;
  settle(): void;
  takesInside(target: PageElement, element: PageElement, kind: GuestInput): boolean;
  follow(node: EngineNode, element: PageElement | null): void;
  engine: {
    element(tag: string): EngineNode;
    prop(node: EngineNode, name: string, value: Value): void;
    append(parent: EngineNode, child: Value): void;
    remove(parent: EngineNode, node: Value): void;
    isNode(value: Value): boolean;
    viewOf(node: EngineNode): PageElement | null;
    isSignal(value: Value): boolean;
  };
  reactive: {
    signal<T>(value: T): Accessor<T> & { set(value: T): void };
    computed<T>(read: () => T): Accessor<T>;
    renderEffect(run: () => void): void;
    batch<T>(run: () => T): T;
    untracked<T>(run: () => T): T;
    protect<T>(run: () => T): T;
    cleanup(run: () => void): void;
    root<T>(run: (dispose: () => void) => T): T;
    getOwner(): Owner;
    runWithOwner<T>(owner: Value, run: () => T): T;
  };
  is: {
    callable(value: Value): boolean;
    text(value: Value): boolean;
    number(value: Value): boolean;
    record(value: Value): boolean;
    nothing(value: Value): boolean;
  };
  dynamic(value: Value): boolean;
  memoize(value: Value): Value;
  root: PageElement;
  asset(uri: string): string;
  token(name: string): string | null | undefined;
}

declare global {
  var __nsh_page: PageSeam | undefined;
}

export const pageSeam = (): PageSeam | undefined => globalThis.__nsh_page;

export const inPage = (): boolean => pageSeam()?.paged() === true;
