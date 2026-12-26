import "../../src/host/install";

import { describe, expect, test } from "nsh/test";

import { createPlaces, saveInChat, textOf } from "../../src/app/composer/typed-ahead";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { strokeOf, type Stroke } from "../../src/web/page/start/strokes";

const key = (name: string): Stroke => ({ key: name, code: "", shift: false });
const keys = (text: string) => [...text].map(key);

const pressed = (name: string, held: Partial<Record<"ctrlKey" | "altKey" | "metaKey" | "isComposing", boolean>> & { getModifierState?: () => boolean } = {}, apple = false) =>
  // SAFETY: strokeOf reads the key and its modifiers only.
  strokeOf({ key: name, code: "", shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, isComposing: false, ...held } as Parameters<typeof strokeOf>[0], apple)?.key ?? null;

describe("text typed before its field", () => {
  test("Backspace takes back the last character, also of a pasted text, and never more than there is", () => {
    expect(textOf([key("Backspace"), ...keys("abc"), key("Backspace"), key("d")])).toBe("abd");
    expect(textOf([{ ...key("one 👍"), pasted: true }, key("Backspace"), key("!")])).toBe("one !");
  });

  test("keys that write nothing leave the text as it is", () => {
    expect(textOf([...keys("a b"), key("ArrowLeft"), key("Enter"), key("Escape")])).toBe("a b");
  });

  test("a shortcut, a composed character and a bare modifier are not kept", () => {
    expect([pressed("a"), pressed("é"), pressed("Enter"), pressed("Escape")]).toEqual(["a", "é", "Enter", "Escape"]);
    expect([pressed("a", { ctrlKey: true }), pressed("a", { metaKey: true }), pressed("a", { altKey: true }), pressed("a", { isComposing: true })]).toEqual([null, null, null, null]);
    expect([pressed("ą", { altKey: true }, true), pressed("@", { ctrlKey: true, altKey: true, getModifierState: () => true })]).toEqual(["ą", "@"]);
    expect([pressed("Shift"), pressed("Tab"), pressed("F5"), pressed("Dead")]).toEqual([null, null, null, null]);
  });
});

describe("where typed text belongs", () => {
  const store = () => useSessionUIStore.getState();

  test("an automatic draft stands in for the chat to come, a draft the reader opened is a place of its own", () => {
    const places = createPlaces();
    store().openNewSessionDraft({ automatic: true });
    const first = places.now();
    expect(first.kind).toBe("chat");
    expect(places.isGone(first)).toBe(false);

    store().openNewSessionDraft();
    const own = places.now();
    expect(own.kind).toBe("draft");
    expect([places.isGone(first), places.isGone(own)]).toEqual([true, false]);

    store().openNewSessionDraft();
    expect(places.isGone(own)).toBe(true);
    places.stop();
  });

  test("text for a chat without a known folder is not taken for saved", () => {
    expect(saveInChat("ses_unknown", "hello")).toBe(false);
  });
});
