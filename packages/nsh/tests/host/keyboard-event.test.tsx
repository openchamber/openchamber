import "../../src/host/install";

import { expect, test } from "nsh/test";

test("a KeyboardEvent built without an init has a browser's defaults", () => {
  const event = new KeyboardEvent("keydown");
  expect(event instanceof Event).toBe(true);
  expect(event instanceof KeyboardEvent).toBe(true);
  expect(event.type).toBe("keydown");
  expect([event.key, event.code, event.location, event.keyCode]).toEqual(["", "", 0, 0]);
  expect([event.ctrlKey, event.shiftKey, event.altKey, event.metaKey, event.repeat, event.isComposing]).toEqual([false, false, false, false, false, false]);
  expect(event.getModifierState("Control")).toBe(false);
});

test("a KeyboardEvent keeps its init and answers getModifierState from its flags", () => {
  const event = new KeyboardEvent("keydown", { key: "k", code: "KeyK", metaKey: true, shiftKey: true, keyCode: 75, cancelable: true });
  expect([event.key, event.code, event.keyCode]).toEqual(["k", "KeyK", 75]);
  expect(event.getModifierState("Meta")).toBe(true);
  expect(event.getModifierState("Shift")).toBe(true);
  expect(event.getModifierState("Control")).toBe(false);
  expect(event.getModifierState("CapsLock")).toBe(false);
  event.preventDefault();
  expect(event.defaultPrevented).toBe(true);
});

test("a dispatched KeyboardEvent reaches its listeners with its fields", () => {
  const target = new EventTarget();
  const heard: string[] = [];
  target.addEventListener("keydown", (event) => {
    if (event instanceof KeyboardEvent) heard.push(event.key);
  });
  target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  expect(heard).toEqual(["Escape"]);
});
