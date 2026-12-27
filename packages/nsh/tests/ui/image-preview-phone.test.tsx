import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { probeCount } from "../helpers/open-unit";

const openAt = async (index: number | "huge", size = { width: 390, height: 844 }) => {
  const app = await open("./image-preview-phone-app.tsx", { platform: "web", clock: {}, ...size });
  await app.press(`id:open-${index}`);
  await app.waitUntil(() => app.shows("id:viewer-title"));
  return app;
};

const FRAME = "id:viewer-frame";
const swipe = (app: App, from: { x: number; y: number }, to: { x: number; y: number }) => app.touch([{ id: 1, actions: [
  { type: "down", target: FRAME, position: from },
  { type: "move", position: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 } },
  { type: "move", position: to },
  { type: "up" },
] }]);

describe("the phone picture viewer", () => {
  test("fills the window with close, the name and Download in the bar", async () => {
    const app = await openAt(0);
    expect(app.layout(FRAME)).toMatchObject({ width: 390, height: 844 });
    expect(app.layout("id:viewer-close")).toMatchObject({ x: 8, y: 8, width: 40, height: 40 });
    expect(app.layout("id:viewer-download")).toMatchObject({ x: 342, y: 8, width: 40, height: 40 });
    expect(app.texts()).toContain("first.png");
    await app.press("id:viewer-download");
    await app.waitUntil(() => probeCount(app, "download:first.png") === 1);
    await app.press("id:viewer-close");
    await app.waitUntil(() => app.count("id:viewer-title") === 0);
  });

  test("opens on the pressed picture, and swipes and thumbnails change it up to the last one", async () => {
    const app = await openAt(1);
    expect(app.texts()).toContain("second.png");
    await swipe(app, { x: 300, y: 400 }, { x: 80, y: 400 });
    await app.waitUntil(() => app.texts().includes("third.png"));
    await swipe(app, { x: 300, y: 400 }, { x: 80, y: 400 });
    await app.clock?.runFor(500);
    expect(app.texts()).toContain("third.png");
    await app.press("id:viewer-thumbnail-0");
    await app.waitUntil(() => app.texts().includes("first.png"));
  });

  test("a tap hides the bars, and the next one brings them back", async () => {
    const app = await openAt(0);
    const tap = () => app.touch([{ id: 1, actions: [{ type: "down", target: FRAME, position: { x: 195, y: 400 } }, { type: "up" }] }]);
    await tap();
    await app.waitUntil(() => app.viewStyle("id:viewer-header")?.opacity === 0);
    await tap();
    await app.waitUntil(() => app.viewStyle("id:viewer-header")?.opacity !== 0);
  });

  test("a thumbnail pressed while a swipe settles wins", async () => {
    const app = await openAt(0);
    await swipe(app, { x: 300, y: 400 }, { x: 80, y: 400 });
    await app.press("id:viewer-thumbnail-2");
    await app.clock?.runFor(500);
    expect(app.texts()).toContain("third.png");
  });

  test("closing right after a tap leaves the bars for the next opening", async () => {
    const app = await openAt(0);
    await app.touch([{ id: 1, actions: [{ type: "down", target: FRAME, position: { x: 195, y: 400 } }, { type: "up" }] }]);
    await app.press("id:viewer-close");
    await app.press("id:open-1");
    await app.clock?.runFor(600);
    expect(app.texts()).toContain("second.png");
    expect(app.viewStyle("id:viewer-header")?.opacity).not.toBe(0);
  });

  test("the chosen picture stays when the window grows to a tablet and back", async () => {
    const app = await openAt(0);
    await app.press("id:viewer-thumbnail-2");
    await app.waitUntil(() => app.texts().includes("third.png"));
    await app.setViewport(820, 1180);
    await app.waitUntil(() => app.shows("id:viewer-previous") && app.count("id:viewer-header") === 0);
    expect(app.texts()).toContain("third.png");
    await app.setViewport(390, 844);
    await app.waitUntil(() => app.shows("id:viewer-header"));
    expect(app.texts()).toContain("third.png");
  });

  test("a picture over the size limit says so", async () => {
    const app = await openAt("huge");
    expect(app.shows("id:viewer-problem")).toBe(true);
  });

  test("a pull down closes it, a short one does not, and Escape does", async () => {
    const app = await openAt(0);
    await app.touch([{ id: 1, actions: [
      { type: "down", target: FRAME, position: { x: 195, y: 300 } },
      { type: "move", position: { x: 195, y: 315 } },
      { type: "move", position: { x: 195, y: 320 } },
      { type: "pause", duration: 200 },
      { type: "up" },
    ] }]);
    await app.clock?.runFor(500);
    expect(app.shows("id:viewer-title")).toBe(true);
    await swipe(app, { x: 195, y: 300 }, { x: 195, y: 620 });
    await app.waitUntil(() => app.count("id:viewer-title") === 0);
    await app.press("id:open-2");
    await app.waitUntil(() => app.texts().includes("third.png"));
    await app.keyboard.press("escape");
    await app.waitUntil(() => app.count("id:viewer-title") === 0);
  });

  test("a picture that fails says so and offers Retry", async () => {
    const app = await open("./image-preview-phone-app.tsx", { platform: "web", width: 390, height: 844 });
    await app.failImages("https://pictures.test/*");
    await app.press("id:open-0");
    await app.waitUntil(() => app.texts().includes("Image couldn't load"));
    expect(app.shows("id:viewer-retry")).toBe(true);
  });

  test("a tablet keeps the card", async () => {
    const app = await openAt(0, { width: 820, height: 1180 });
    expect(app.count("id:viewer-header")).toBe(0);
    expect(app.shows("id:viewer-next")).toBe(true);
  });
});
