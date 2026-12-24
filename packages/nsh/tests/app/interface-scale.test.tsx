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
