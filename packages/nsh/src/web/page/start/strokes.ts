import type { PageElement, PageEvent, PageWindow } from "../dom";
import { isField } from "../walk";

declare module "../dom" {
  interface PageEvent {
    readonly defaultPrevented: boolean;
    getModifierState?(name: string): boolean;
    readonly clipboardData?: { getData(type: string): string } | null;
    composedPath(): readonly PageElement[];
  }
  interface PageElement {
    readonly shadowRoot: { readonly activeElement: PageElement | null } | null;
    dispatchEvent(event: PageEvent): boolean;
    getRootNode(): { readonly host?: PageElement };
  }
  interface PageDocument {
    execCommand(command: string, dialog: boolean, value?: string): boolean;
  }
  interface PageWindow {
    readonly KeyboardEvent: new (type: string, init: { key: string; code: string; shiftKey: boolean; bubbles: boolean; composed: boolean; cancelable: boolean }) => PageEvent;
    addEventListener(type: string, listener: (event: PageEvent) => void, capture?: boolean): void;
    removeEventListener(type: string, listener: (event: PageEvent) => void, capture?: boolean): void;
  }
}

export type Stroke = { readonly key: string; readonly code: string; readonly shift: boolean; readonly pasted?: true };

type Caret = { modify(how: "move" | "extend", direction: "left" | "right" | "backward" | "forward", by: "character" | "line" | "lineboundary"): void };

const COMMANDS = new Map([["Backspace", "delete"], ["Delete", "forwardDelete"], ["Enter", "insertLineBreak"]]);
type Step = [direction: Parameters<Caret["modify"]>[1], by: Parameters<Caret["modify"]>[2]];
const MOVES = new Map<string, Step>([
  ["ArrowLeft", ["left", "character"]], ["ArrowRight", ["right", "character"]], ["ArrowUp", ["backward", "line"]], ["ArrowDown", ["forward", "line"]],
  ["Home", ["backward", "lineboundary"]], ["End", ["forward", "lineboundary"]],
]);

export const isText = ({ key, pasted }: Stroke): boolean => pasted === true || [...key].length === 1;

export function strokeOf(event: PageEvent, apple: boolean): Stroke | null {
  const { key, code, shiftKey: shift } = event;
  if (event.metaKey || event.isComposing || event.keyCode === 229) return null;
  if (event.ctrlKey || event.altKey) {
    const writes = event.getModifierState?.("AltGraph") || (apple && !event.ctrlKey);
    return writes && [...key].length === 1 ? { key, code, shift } : null;
  }
  return [...key].length === 1 || COMMANDS.has(key) || MOVES.has(key) || key === "Escape" ? { key, code, shift } : null;
}

export function pastedIn(event: PageEvent): Stroke | null {
  const text = event.clipboardData?.getData("text/plain");
  return text ? { key: text, code: "", shift: false, pasted: true } : null;
}

export function focusOf({ document }: { document: { readonly activeElement: PageElement | null } }): PageElement | null {
  let at = document.activeElement;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at;
}

export const takesText = (element: PageElement | null): element is PageElement =>
  element !== null && (isField(element) || element.matches("input, textarea, select"));

export function isInDialog(element: PageElement): boolean {
  for (let at: PageElement | undefined = element; at; at = at.getRootNode().host) if (at.closest("[role=dialog], [role=alertdialog]")) return true;
  return false;
}

export function strike(page: PageWindow, field: PageElement, { key, code, shift, pasted }: Stroke): void {
  const document = field.ownerDocument;
  if (pasted) {
    document.execCommand("insertText", false, key);
    return;
  }
  const taken = !field.dispatchEvent(new page.KeyboardEvent("keydown", { key, code, shiftKey: shift, bubbles: true, composed: true, cancelable: true }));
  if (taken || focusOf({ document }) !== field) return;
  const move = MOVES.get(key);
  if (move) {
    // SAFETY: every browser's Selection has `modify`; the page's type names only what else is used.
    (page.getSelection() as (Caret & object) | null)?.modify(shift ? "extend" : "move", ...move);
    return;
  }
  const command = COMMANDS.get(key);
  if (command) {
    if (key !== "Enter" || !field.matches("input")) document.execCommand(command, false);
  } else if ([...key].length === 1) document.execCommand("insertText", false, key);
}
