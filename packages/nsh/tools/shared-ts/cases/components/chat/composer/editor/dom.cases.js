import { expect, test } from "bun:test";
import { focusChatInput, setComposerFocusForwarder } from "@/components/chat/composer/editor/dom";

test("focus stays on the main composer or forwards to its owner", () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  const calls = [];
  const pinned = { closest: () => true, focus: () => calls.push("pinned") };
  const main = { closest: () => null, focus: () => calls.push("main") };
  let editors = [pinned, main];
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { querySelectorAll: () => editors },
  });
  try {
    setComposerFocusForwarder(() => calls.push("owner"));
    focusChatInput();
    editors = [pinned];
    focusChatInput();
    expect(calls).toEqual(["main", "owner"]);
  } finally {
    setComposerFocusForwarder(null);
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else Reflect.deleteProperty(globalThis, "document");
  }
});
