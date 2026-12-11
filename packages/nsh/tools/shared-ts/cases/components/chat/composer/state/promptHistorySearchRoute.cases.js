import { describe, expect, test } from "bun:test";
import * as route from "@/components/chat/composer/state/promptHistorySearchRoute";

// The module walks target.parentElement from an Element. Neither Bun nor NSH has an
// Element global here, so each case puts a stand-in class there and removes it after;
// the route itself runs unchanged.
const withElement = (run) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "Element");
  class Element {
    constructor(name, parent = null) {
      this.name = name;
      this.parentElement = parent;
    }
  }
  Object.defineProperty(globalThis, "Element", { configurable: true, writable: true, value: Element });
  try {
    return run(Element);
  } finally {
    if (original) Object.defineProperty(globalThis, "Element", original);
    else delete globalThis.Element;
  }
};

describe("promptHistorySearchRoute", () => {
  test("exports", () => {
    expect(Object.keys(route).sort());
  });

  test("an event reaches the handler of the nearest registered ancestor", () => withElement((Element) => {
    const calls = [];
    const form = new Element("form");
    const first = new Element("first", form);
    const second = new Element("second", form);
    const removeForm = route.registerPromptHistorySearchRoute(form, (event) => { calls.push(["form", event.key]); return false; });
    const removeFirst = route.registerPromptHistorySearchRoute(first, (event) => { calls.push(["first", event.key]); return true; });
    expect(route.dispatchPromptHistorySearch({ target: first, key: "ArrowUp" }));
    expect(route.dispatchPromptHistorySearch({ target: second, key: "ArrowDown" }));
    removeFirst();
    expect(route.dispatchPromptHistorySearch({ target: first, key: "ArrowUp" }));
    removeForm();
    expect(route.dispatchPromptHistorySearch({ target: first, key: "ArrowUp" }));
    expect(calls);
  }));

  test("a target that is not an element is not routed", () => withElement((Element) => {
    const owner = new Element("owner");
    let called = 0;
    route.registerPromptHistorySearchRoute(owner, () => { called += 1; return true; });
    expect(route.dispatchPromptHistorySearch({ target: null, key: "ArrowUp" }));
    expect(route.dispatchPromptHistorySearch({ target: { parentElement: owner }, key: "ArrowUp" }));
    expect(called);
  }));
});
