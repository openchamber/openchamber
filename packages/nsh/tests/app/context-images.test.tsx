import { expect, open, test } from "nsh/test";

import { pictureGrid } from "../../src/ui/work-status-images";

const image = (index: number) => `id:context-image-${index}`;
const openWithImages = async () => {
  const app = await open("./context-images-app.tsx");
  await app.press("id:add");
  await app.waitFor("text:Images · 3");
  return app;
};
const names = (app: Awaited<ReturnType<typeof openWithImages>>) => [0, 1, 2, 3].map((index) => app.accessibility(image(index))?.label).filter(Boolean);

test("a chat without images shows no Context sources, and its first image brings the section with a folded row", async () => {
  const app = await open("./context-images-app.tsx");
  expect(app.count("id:context")).toBe(0);
  await app.press("id:add");
  await app.waitFor("text:Images · 3");
  expect(app.count(image(0))).toBe(0);
  expect(app.count("text:reads:")).toBe(1);
  await app.press("id:clear");
  await app.waitUntil(() => app.count("id:context") === 0);
});

test("the row unfolds the chat's images newest first, each once", async () => {
  const app = await openWithImages();
  await app.press("id:context-images");
  await app.waitFor(image(2));
  expect(names(app)).toEqual(["newest.png", "middle.png", "oldest.png"]);
  await app.waitFor("text:reads:middle.png|newest.png|oldest.png");
  await app.press("id:context-images");
  await app.waitUntil(() => app.count(image(0)) === 0);
});

test("pressing an image opens the viewer on that image, and Next goes to the one after it", async () => {
  const app = await openWithImages();
  await app.press("id:context-images");
  await app.waitFor(image(1));
  await app.press(image(1));
  await app.waitFor("id:context-image-viewer-title");
  expect(app.texts()).toContain("middle.png");
  await app.press("id:context-image-viewer-next");
  expect(app.texts()).toContain("oldest.png");
  expect(app.texts()).not.toContain("middle.png");
  await app.press("id:context-image-viewer-close");
  await app.waitUntil(() => app.count("id:context-image-viewer-title") === 0);
  expect(names(app).length).toBe(3);
});

test("an image that arrives while the viewer is open leaves the viewer on its picture", async () => {
  const app = await openWithImages();
  await app.press("id:context-images");
  await app.waitFor(image(1));
  await app.waitFor("text:reads:middle.png|newest.png|oldest.png");
  await app.press("id:arrive");
  expect(app.count("text:Images · 3")).toBe(1);
  await app.press(image(1));
  await app.waitFor("text:Images · 4");
  await app.waitFor("id:context-image-viewer-title");
  expect(app.texts()).toContain("middle.png");
  await app.press("id:context-image-viewer-close");
  await app.waitUntil(() => app.count("id:context-image-viewer-title") === 0);
  expect(names(app)).toEqual(["late.png", "newest.png", "middle.png", "oldest.png"]);
});

test("a failed read of the unfolded images offers Retry", async () => {
  const app = await openWithImages();
  await app.press("id:context-images");
  await app.waitFor(image(0));
  await app.press("id:refuse");
  await app.waitFor("id:context-images-retry");
  await app.press("id:allow");
  await app.press("id:context-images-retry");
  await app.waitUntil(() => app.count("id:context-images-retry") === 0);
  expect(names(app).length).toBe(3);
});

test("the grid has four columns from 272 px and three below, and loads only the rows in view", () => {
  const wide = pictureGrid(280, 40, { wide: 272, gap: 4 });
  expect({ side: wide.side, height: wide.height }).toEqual({ side: 67, height: 209 });
  expect([0, 11, 12, 16].map((index) => wide.shows(index, 0))).toEqual([true, true, false, false]);
  expect([0, 12].map((index) => wide.shows(index, 71))).toEqual([false, true]);
  const narrow = pictureGrid(260, 2, { wide: 272, gap: 4 });
  expect({ side: narrow.side, height: narrow.height }).toEqual({ side: 84, height: 84 });
});
