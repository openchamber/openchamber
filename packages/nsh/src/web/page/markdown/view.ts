import type { JSX, Modifiers } from "nsh";
import type { TextViewClasses, TextViewCodeBlockLinks, TextViewCodeBlockSlot, TextViewCustomNode, TextViewImage, TextViewImageContext, TextViewTable } from "nsh/base";

import { hasRightToLeftText, proseTextDirection } from "@/lib/i18n/textDirection";

import { classes } from "../classes";
import type { PageElement } from "../dom";
import type { PageLayer, PageSeam } from "../seam";
import type { TableMeasures } from "./table";

export type PartName = keyof TextViewClasses;

export type Slot = { element: PageElement; drop(): void };

export type MarkdownView = {
  seam: PageSeam;
  layer: Pick<PageLayer, "prop" | "insert">;
  look(...parts: PartName[]): string;
  make(tag: string, base: string, ...parts: PartName[]): PageElement;
  press(element: PageElement, act: ((modifiers: Modifiers) => void) | undefined): void;
  slot(tag: "div" | "span", base: string, render: () => JSX.Element, made?: (element: PageElement) => void): Slot;
  codes: Set<{ links(): void; wrap(): void }>;
  tables: TableMeasures;
  options: {
    streaming(): boolean;
    pressable(code: string): boolean;
    pressCode(code: string, modifiers: Modifiers): void;
    pressLink(url: string, modifiers: Modifiers): void;
    links(code: string): TextViewCodeBlockLinks["ranges"];
    custom?: (node: TextViewCustomNode) => JSX.Element;
    image?: (image: TextViewImage, context: TextViewImageContext) => JSX.Element;
    near?: (element: PageElement, src: string) => { key: string; drop(): void };
    blockClass?(node: { name: string; attributes?: Record<string, string> }): string;
    code: {
      header(): boolean;
      numbers(): boolean;
      wrap(): boolean;
      actions?: (code: () => string) => JSX.Element;
      slotLanguages(): readonly string[];
      before?: (slot: TextViewCodeBlockSlot) => JSX.Element;
      below?: (slot: TextViewCodeBlockSlot) => JSX.Element;
    };
    table: {
      wrap(): boolean;
      fill(): boolean;
      blockCells(): boolean;
      headingScale(): number;
      actions?: (table: TextViewTable) => JSX.Element;
      expansion?: TableExpansion;
    };
  };
};

export type TableExpansion = {
  width(): number;
  expanded(key: string): boolean;
  toggle(key: string, expanded: boolean): void;
  button(expanded: () => boolean, press: () => void): JSX.Element;
};

export type Drawn<T> = {
  element: PageElement;
  change(next: T): boolean;
  drop?(): void;
};

const looks = new Map<string, string>();

export function lookOf(all: TextViewClasses, parts: readonly PartName[]): string {
  const text = parts.map((part) => all[part] ?? "").join(" ").trim();
  if (!text) return "";
  let look = looks.get(text);
  if (look === undefined) looks.set(text, look = classes(text));
  return look;
}

export function colorOf(look: string): string {
  const name = look.split(" ").findLast((word) => /^text-[a-z]/.test(word));
  if (!name) return "";
  return name === "text-current" ? "currentColor" : `var(--p-${name.slice("text-".length)})`;
}

export function read(element: PageElement, text: string, whenLtr = false): void {
  const direction = hasRightToLeftText(text) ? proseTextDirection(text) : whenLtr ? "ltr" : undefined;
  if (direction === (element.getAttribute("dir") ?? undefined)) return;
  if (direction) element.setAttribute("dir", direction);
  else element.removeAttribute("dir");
}

export function follow<T>(parent: PageElement, drawn: Drawn<T>[], next: readonly T[], make: (item: T, index: number) => Drawn<T>, from = 0, lead = 0): void {
  for (let i = drawn.length - 1; i >= next.length + from; i--) {
    drawn[i]!.drop?.();
    drawn[i]!.element.remove();
  }
  drawn.length = Math.min(drawn.length, next.length + from);
  next.forEach((item, offset) => {
    const i = from + offset;
    const now = drawn[i];
    if (now?.change(item)) return;
    const made = make(item, i);
    now?.drop?.();
    parent.insertBefore(made.element, now ? now.element : parent.childNodes[lead + i] ?? null);
    now?.element.remove();
    drawn[i] = made;
  });
}

export function dropAll(drawn: readonly { drop?(): void }[]): void {
  for (const one of drawn) one.drop?.();
}
