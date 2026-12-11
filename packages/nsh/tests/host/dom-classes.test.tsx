import "../../src/host/install";

import { expect, test } from "nsh/test";

import { clearFocusedIfHeldBy, setFocused, type FocusedField } from "../../src/host/focus";

const field: FocusedField = { kind: "textarea", blur: () => clearFocusedIfHeldBy(field) };

const noNode = (): Node | null => null;

test("Node, Element and HTMLElement recognize the seam's nodes and nothing else", () => {
  expect(document instanceof Node).toBe(true);
  expect(document instanceof Element).toBe(false);
  expect(document.body instanceof HTMLElement).toBe(true);
  expect(document.createTextNode("x") instanceof Node).toBe(true);
  expect(document.createTextNode("x") instanceof Element).toBe(false);
  expect({ nodeType: 1, tagName: "DIV" } instanceof Element).toBe(false);
  expect(noNode() instanceof Node).toBe(false);
  expect(() => new Element()).toThrow("Illegal constructor");
});

test("the focused field is an HTMLElement, so packages/ui reads its tag", () => {
  expect(document.activeElement).toBe(null);
  setFocused(field);
  const active = document.activeElement;
  expect(active instanceof HTMLElement).toBe(true);
  expect(active?.tagName).toBe("TEXTAREA");
  expect(active?.closest("[data-context-zone]")).toBe(null);
  field.blur();
  expect(document.activeElement).toBe(null);
});

test("the focused field is a node of its own: no parent, and it contains only itself", () => {
  setFocused(field);
  const owner = document.activeElement;
  if (!owner) throw new Error("the field did not take the focus");
  expect(owner instanceof Element).toBe(true);
  expect(owner.parentElement).toBe(null);
  expect(owner.contains(owner)).toBe(true);
  expect(owner.contains(document.body)).toBe(false);
  field.blur();
});

test("HTMLMetaElement exists and recognizes no node, since the seam makes no meta element", () => {
  expect(document.querySelector('meta[name="viewport"]') instanceof HTMLMetaElement).toBe(false);
  expect(document.head instanceof HTMLMetaElement).toBe(false);
  expect(document.head instanceof HTMLElement).toBe(true);
  expect(() => new HTMLMetaElement()).toThrow("Illegal constructor");
});

test("an element's focus and blur are callable, and blur on the focused field gives its focus up", () => {
  expect(() => document.body.focus()).not.toThrow();
  setFocused(field);
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) throw new Error("the field did not take the focus");
  active.blur();
  expect(document.activeElement).toBe(null);
});

test("querySelector and querySelectorAll take an element type and find nothing in the seam's document", () => {
  const found: HTMLElement | null = document.querySelector<HTMLElement>("[data-chat-input] .cm-content");
  const all: HTMLElement[] = document.querySelectorAll<HTMLElement>("[data-chat-input] .cm-content");
  expect(found).toBe(null);
  expect(all).toEqual([]);
  expect(document.body.querySelectorAll<HTMLElement>("p")).toEqual([]);
});
