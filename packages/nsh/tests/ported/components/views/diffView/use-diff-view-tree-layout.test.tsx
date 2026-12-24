import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const stateOf = (app: App) => app.accessibility("id:state")?.name;
const start = (params: Record<string, string> = {}) => open("./use-diff-view-tree-layout-app.tsx", { platform: "macos", width: 1280, height: 800, host: { params } });

describe("useDiffViewTreeLayout", () => {
  test("a stored width below the minimum shows the minimum", async () => {
    const app = await start({ stored: "100" });
    await app.waitUntil(() => stateOf(app) === "160|idle");
  });

  test("dragging the grip resizes the tree and stops at half the layout", async () => {
    const app = await start();
    await app.waitUntil(() => stateOf(app) === "240|idle");
    await app.drag("id:grip", { x: 60 });
    await app.waitUntil(() => stateOf(app) === "300|idle");
    await app.drag("id:grip", { x: 500 });
    await app.waitUntil(() => stateOf(app) === "400|idle");
    await app.drag("id:grip", { x: -500 });
    await app.waitUntil(() => stateOf(app) === "160|idle");
  });

  test("a held drag reports dragging until the release", async () => {
    const app = await start();
    await app.dragAndHold("id:grip", { x: 20 });
    await app.waitUntil(() => stateOf(app) === "260|dragging");
    await app.drop();
    await app.waitUntil(() => stateOf(app) === "260|idle");
  });

  test("in RTL a drag toward the start widens the tree", async () => {
    const app = await start({ direction: "rtl" });
    await app.drag("id:grip", { x: -40 });
    await app.waitUntil(() => stateOf(app) === "280|idle");
  });
});
