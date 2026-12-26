import { beforeAll, expect, test } from "bun:test";

import { createAnimated } from "../../src/web/page/animated";
import type { EngineNode, PageElement, Value } from "../../src/web/page/dom";
import type { PageSeam } from "../../src/web/page/seam";
import { fontList, MONOSPACE } from "../../src/web/page/font";
import { cssOf, setStyle } from "../../src/web/page/style";

beforeAll(() => {
  const is: PageSeam["is"] = {
    callable: (value) => value instanceof Function,
    text: (value) => value?.constructor === String || value?.constructor === Number,
    number: (value) => value?.constructor === Number,
    record: (value) => value instanceof Object && !Array.isArray(value) && !(value instanceof Function),
    nothing: (value) => value === undefined || value === null || value === true || value === false,
  };
  Object.defineProperty(globalThis, "__nsh_page", { value: { is }, configurable: true });
});

function recorder() {
  const written: string[] = [];
  const style = new Proxy<Record<string, string>>({}, { set: (_, key, value) => written.push(`${String(key)}:${value}`) > 0 });
  const element = Object.assign(Object.create(null), { style, $page: { tag: "view", handlers: new Map(), heard: new Set() } });
  return { element, written };
}

function seamOf(calls: string[]): PageSeam {
  return Object.assign(Object.create(null), {
    follow: (_: EngineNode, element: PageElement | null) => calls.push(`follow ${element ? "element" : "null"}`),
    engine: { element: () => (calls.push("element"), {}), prop: () => {}, append: () => calls.push("append"), remove: () => calls.push("remove") },
    reactive: { runWithOwner: <T>(_: Value, run: () => T) => run(), cleanup: () => {} },
  });
}

test("numbers are pixels where CSS wants a length", () => {
  expect(cssOf({ width: 12, opacity: 0.5, zIndex: 3, flex: 1, gridColumn: 2, lineHeight: 20 })).toEqual({ width: "12px", opacity: "0.5", zIndex: "3", flex: "1", gridColumn: "2", lineHeight: "20px" });
});

test("logical sides and the narrower side win", () => {
  expect(cssOf({ paddingStart: 8, start: -4, borderBottomStartRadius: 3, borderStartWidth: 0 })).toEqual({ paddingInlineStart: "8px", insetInlineStart: "-4px", borderEndStartRadius: "3px", borderInlineStartWidth: "0px" });
  expect(cssOf({ paddingLeft: 2, paddingHorizontal: 6, padding: 1 })).toEqual({ paddingTop: "1px", paddingRight: "6px", paddingBottom: "1px", paddingLeft: "2px" });
});

test("direction follows the text or the layout", () => {
  expect(cssOf({ writingDirection: "auto" })).toEqual({ dir: "auto" });
  expect(cssOf({ writingDirection: "ltr", direction: "ltr" })).toEqual({ dir: "ltr" });
  expect(cssOf({ writingDirection: "auto", direction: "rtl" })).toEqual({ dir: "rtl", unicodeBidi: "plaintext" });
  expect(cssOf({ writingDirection: "ltr", direction: "rtl" })).toEqual({ dir: "rtl", unicodeBidi: "isolate", direction: "ltr" });
  expect(cssOf({ writingDirection: "auto", textOverflow: "ellipsis-start", textAlign: "left" })).toEqual({ direction: "rtl", unicodeBidi: "plaintext", textOverflow: "ellipsis", textAlign: "left" });
});

test("lines are clamped", () => {
  expect(cssOf({ numberOfLines: 1 })).toEqual({ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" });
  expect(cssOf({ numberOfLines: 2 })).toEqual({ overflow: "hidden", display: "-webkit-box", webkitBoxOrient: "vertical", webkitLineClamp: "2" });
  expect(cssOf({ numberOfLines: 0 })).toEqual({});
});

test("transforms, shadows and transitions are written as CSS", () => {
  expect(cssOf({ transform: [{ translateX: 4 }, { rotate: 90 }, { scale: 0.5 }] })).toEqual({ transform: "translateX(4px) rotate(90deg) scale(0.5)" });
  expect(cssOf({ boxShadow: [{ x: 0, y: 6, blur: 18, color: "#0000004d" }] })).toEqual({ boxShadow: "0px 6px 18px #0000004d" });
  expect(cssOf({ transitionProperty: "transform, backgroundColor", transitionDuration: 150, transitionDelay: "0.2s" })).toEqual({ transitionProperty: "transform,translate,scale,rotate,background-color", transitionDuration: "150ms", transitionDelay: "0.2s" });
  expect(cssOf({ transitionDuration: 1, transitionTimingFunction: "spring(400, 40)" }).transitionDuration).toBe("461.65ms");
});

test("a view that lets touches through keeps its children's", () => {
  expect(cssOf({ pointerEvents: "box-none" })).toEqual({ touch: "box-none" });
  expect(cssOf({ pointerEvents: "none" })).toEqual({ pointerEvents: "none" });
});

test("a wide key that changes leaves the narrower ones beside it", () => {
  const { element, written } = recorder();
  setStyle(element, { borderTopLeftRadius: 0, borderRadius: 8, width: 4 });
  expect(written.splice(0)).toEqual(["borderRadius:8px", "borderTopLeftRadius:0px", "width:4px"]);
  setStyle(element, { borderTopLeftRadius: 0, borderRadius: 6, width: 4 });
  expect(written.splice(0)).toEqual(["borderRadius:6px", "borderTopLeftRadius:0px"]);
  setStyle(element, { borderTopLeftRadius: 0, width: 4 });
  expect(written.splice(0)).toEqual(["borderRadius:", "borderTopLeftRadius:0px"]);
});

test("font names get the quotes that CSS needs", () => {
  expect(fontList("Source Sans 3, \"ACME, Inc\", system-ui").startsWith('"Source Sans 3","ACME, Inc",system-ui,-apple-system,')).toBe(true);
  expect(fontList(null).startsWith("-apple-system,")).toBe(true);
  expect(fontList("JetBrains Mono", MONOSPACE)).toMatch(/^"JetBrains Mono",ui-monospace,.*,monospace$/);
});

test("a narrower key that goes leaves the wide one whole", () => {
  const { element, written } = recorder();
  setStyle(element, { borderWidth: 1, borderTopWidth: 0 });
  written.splice(0);
  setStyle(element, { borderWidth: 1 });
  expect(written).toEqual(["borderTopWidth:", "borderWidth:1px"]);
});

test("an animated style that ends leaves nothing behind", () => {
  const { element, written } = recorder();
  const calls: string[] = [];
  createAnimated(seamOf(calls), () => Object.create(null));
  const moving = { __av: 1 };
  setStyle(element, { opacity: moving, transform: [{ translateX: moving }], width: 4 });
  expect(calls.splice(0)).toEqual(["element", "append", "follow element"]);
  written.splice(0);
  setStyle(element, { opacity: 0.5, transform: [{ translateX: moving }], width: 4 });
  expect(calls.splice(0)).toEqual(["follow null", "remove", "element", "append", "follow element"]);
  expect(written.splice(0)).toEqual(["opacity:", "opacity:0.5"]);
  setStyle(element, { width: 4 });
  expect(calls.splice(0)).toEqual(["follow null", "remove"]);
  expect(written.splice(0)).toEqual(["transform:", "opacity:"]);
});
