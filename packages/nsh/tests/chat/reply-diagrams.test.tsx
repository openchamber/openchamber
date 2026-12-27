import { expect, open, test } from "nsh/test";

const openDiagrams = async () => {
  const app = await open("./reply-diagrams-app.tsx", { platform: "macos", width: 900, height: 1400 });
  await app.waitUntil(() => app.count("role:image") === 2);
  return app;
};

test("a text draws its diagrams and keeps the source of one that cannot be drawn", async () => {
  const app = await openDiagrams();
  const texts = app.texts().join("\n");
  expect(texts).toContain("this is not a diagram");
  expect(texts).not.toContain("flowchart LR");
  expect(app.count("label:Zoom in")).toBe(2);
  expect(app.count("label:Download SVG")).toBe(2);
});

test("a press opens a diagram large under its number, with only the controls of the view", async () => {
  const app = await openDiagrams();
  await app.press("role:image >> nth=1");
  await app.waitFor("label:Diagram 3");
  expect(app.count("label:Zoom in")).toBe(3);
  expect(app.count("label:Download SVG")).toBe(2);
});
