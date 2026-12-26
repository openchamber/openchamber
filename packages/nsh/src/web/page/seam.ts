import type { Accessor } from "nsh";

import type { EngineNode, PageElement, PageNode, Template, Value, Values } from "./dom";

export type Owner = EngineNode | null;

export type PageProps = Values;

export type PageLayer = {
  owns(value: Value): boolean;
  element(tag: string): PageElement;
  text(value: Value): PageNode;
  ref(element: PageElement): EngineNode;
  made(template: Template): PageNode[];
  prop(element: PageElement, name: string, value: Value): void;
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

export type PageSeam = {
  install(layer: PageLayer): void;
  paged(): boolean;
  within<T>(on: boolean, render: () => T): T;
  field(place: (field: PageElement) => void, report: (name: string, payload: Value) => void, hears: (name: string) => boolean): PageField;
  hold(node: EngineNode, element: PageElement): void;
  place(node: EngineNode, element: PageElement): void;
  mirror(node: EngineNode, scroller: PageElement): void;
  settle(): void;
  takesInside(target: PageElement, element: PageElement, kind: "press" | "wheel" | "menu" | "file"): boolean;
  follow(node: EngineNode, element: PageElement | null): void;
  engine: {
    element(tag: string): EngineNode;
    prop(node: EngineNode, name: string, value: Value): void;
    append(parent: EngineNode, child: Value): void;
    remove(parent: EngineNode, node: Value): void;
    isNode(value: Value): boolean;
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
};

declare global {
  var __nsh_page: PageSeam | undefined;
}

export const pageSeam = (): PageSeam | undefined => globalThis.__nsh_page;

export const inPage = (): boolean => pageSeam()?.paged() === true;
