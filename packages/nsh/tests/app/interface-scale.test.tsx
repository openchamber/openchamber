import { expect, open, test } from "nsh/test";

import manifest from "../../nsh.json";
import { interfaceTheme } from "../../src/app/interface-scale";

type App = Awaited<ReturnType<typeof open>>;
const size = (app: App, id: string) => {
  const box = app.layout(`id:${id}`);
  return box && [box.width, box.height];
};
const font = (app: App, text: string) => {
  const { fontSize, fontWeight } = app.spanStyle(`text:${text}`);
  return [fontSize, fontWeight];
};

test("the default size and weight leave the app's own theme alone", () => {
  expect(interfaceTheme(100, "regular")).toBe(null);
});

test("the radii that grow are the app's own", () => {
  expect(interfaceTheme(100, "strong")?.radius).toEqual(manifest.tailwind.radius);
  expect(interfaceTheme(200, "regular")).toEqual({ rem: 32, pxText: 2, pxLeading: { 17: 35, 18: 36, 20: 39, 23: 46, 26: 52 }, radius: { sm: 8, md: 14, lg: 18, xl: 24, "2xl": 32 }, fontWeight: { normal: 400 } });
});

test("the interface size scales what is given in rem while the app runs, up to React's limit", async () => {
  const app = await open("./interface-scale-app.tsx");
  expect([size(app, "box"), size(app, "fixed"), font(app, "text")]).toEqual([[32, 32], [10, 10], [14, 400]]);
  await app.press("id:size-200");
  await app.waitUntil(() => size(app, "box")?.[0] === 64);
  expect([size(app, "box"), size(app, "fixed"), font(app, "text")]).toEqual([[64, 64], [10, 10], [28, 400]]);
  expect(font(app, "plain")).toEqual([28, 400]);
  await app.press("id:size-100");
  await app.waitUntil(() => size(app, "box")?.[0] === 32);
  expect(font(app, "text")).toEqual([14, 400]);
  await app.press("id:size-900");
  await app.waitUntil(() => size(app, "box")?.[0] === 64);
});

test("text sizes and lines copied from React in pixels grow too, lines to whole pixels as React rounds them", async () => {
  const app = await open("./interface-scale-app.tsx");
  const text = (id: string) => { const { fontSize, lineHeight } = app.spanStyle(`text:${id}`); return [Number(fontSize?.toFixed(2)), lineHeight]; };
  expect([text("label"), text("small")]).toEqual([[13.5, 20], [12.5, 18]]);
  await app.press("id:size-130");
  await app.waitUntil(() => text("small")[0] === 16.25);
  expect([text("label"), text("small")]).toEqual([[17.55, 25], [16.25, 24]]);
});

test("the chat size scales the chat's text on top of the interface size, not its menus or the rest of the app", async () => {
  const app = await open("./interface-scale-app.tsx", { platform: "macos" });
  const text = (id: string) => { const { fontSize, lineHeight } = app.spanStyle(`text:${id}`); return [Number(fontSize?.toFixed(2)), lineHeight]; };
  await app.press("id:chat-130");
  await app.waitUntil(() => text("chat words")[0] === 17.55);
  expect([text("chat words"), text("chat prose")]).toEqual([[17.55, 25], [18.2, 30]]);
  expect([text("chat fixed")[0], text("label")]).toEqual([14, [13.5, 20]]);
  await app.press("id:size-200");
  await app.waitUntil(() => text("chat words")[0] === 35.1);
  expect([text("chat prose"), text("chat fixed")[0], text("label")]).toEqual([[36.4, 59], 28, [27, 39]]);
  await app.press("id:size-100");
  await app.press("id:chat-100");
  await app.waitUntil(() => text("chat words")[0] === 13.5);
  expect([text("chat words"), text("chat prose")]).toEqual([[13.5, 20], [14, 23]]);
});

test("Markdown in a chat grows with the chat size, its list indents too, and its tables and small headings do not", async () => {
  const app = await open("./interface-scale-app.tsx", { platform: "macos", width: 900, height: 1400, host: { params: { case: "markdown" } } });
  const x = (text: string) => { const box = app.layout(`text:${text}`); if (!box) throw new Error(`Missing ${text}`); return box.x; };
  const read = (name: string) => ({
    text: app.spanStyle(`text:${name}ten`).fontSize,
    line: Math.round(app.spanStyle(`text:${name}ten`).lineHeight ?? 0),
    indents: ["ten", "dot"].map((item) => Math.round(x(name + item) - x(`${name}base`))),
    fixed: ["head", "cell"].map((part) => app.spanStyle(`text:${name}${part}`).fontSize),
  });
  expect(["reply", "tool", "file"].map(read)).toEqual([
    { text: 14, line: 23, indents: [28, 20], fixed: [14, 14] },
    { text: 12.5, line: 20, indents: [25, 20], fixed: [14, 14] },
    { text: 12.5, line: 20, indents: [25, 20], fixed: [14, 14] },
  ]);
  await app.press("id:chat-200");
  await app.waitUntil(() => app.spanStyle("text:toolten").fontSize === 25);
  expect(["reply", "tool", "file"].map(read)).toEqual([
    { text: 28, line: 46, indents: [56, 20], fixed: [14, 14] },
    { text: 25, line: 41, indents: [50, 20], fixed: [14, 14] },
    { text: 12.5, line: 20, indents: [25, 20], fixed: [14, 14] },
  ]);
});

test("a menu opened from a chat keeps the interface's text size", async () => {
  const app = await open("./interface-scale-app.tsx", { platform: "macos" });
  await app.press("id:chat-130");
  await app.waitUntil(() => app.spanStyle("text:chat words").lineHeight === 25);
  await app.press("id:open-chat-menu");
  await app.waitUntil(() => app.count("id:chat-menu-item") === 1);
  const { fontSize, lineHeight } = app.spanStyle("text:item words");
  expect([fontSize, lineHeight]).toEqual([13.5, 20]);
});

test("a phone keeps its own chat text size", async () => {
  const app = await open("./interface-scale-app.tsx", { platform: "ios" });
  await app.press("id:chat-130");
  await app.press("id:size-200");
  await app.waitUntil(() => size(app, "box")?.[0] === 64);
  expect(font(app, "chat words")[0]).toBe(27);
});

test("regular text follows the interface weight, medium keeps its own, in an overlay too", async () => {
  const app = await open("./interface-scale-app.tsx");
  await app.press("id:open");
  await app.waitUntil(() => app.count("id:overlay-text") === 1);
  await app.press("id:strong");
  await app.waitUntil(() => font(app, "plain")[1] === 500);
  expect([font(app, "text")[1], font(app, "medium")[1], font(app, "inside")[1]]).toEqual([500, 500, 500]);
});

test("a width threshold given in rem grows with the size, in classes and in code", async () => {
  const app = await open("./interface-scale-app.tsx");
  await app.waitUntil(() => size(app, "inside-wide")?.[0] === 720);
  expect(app.count("text:wide")).toBe(1);
  await app.press("id:size-200");
  await app.waitUntil(() => size(app, "inside-wide")?.[0] === 780);
  expect(app.count("text:narrow")).toBe(1);
});

test("a field keeps its focus and what is typed when the size changes", async () => {
  const app = await open("./interface-scale-app.tsx");
  await app.type("id:field", "ab");
  await app.waitUntil(() => size(app, "box")?.[0] === 64);
  await app.keyboard.press("c");
  expect(app.value("id:field")).toBe("abc");
});
