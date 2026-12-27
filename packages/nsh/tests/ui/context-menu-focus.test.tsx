import { expect, open, test } from "nsh/test";

test("a press outside an open context menu leaves the focus on its row, and the next one takes it", async () => {
  const app = await open("./context-menu-focus-app.tsx", { platform: "macos", width: 400, height: 500 });
  await app.press("id:row");
  await app.rightClick("id:row");
  await app.waitFor("id:item");
  await app.press("id:empty");
  await app.waitFor("id:item", { state: "gone" });
  await app.hover("id:read");
  await app.waitUntil(() => app.texts().includes("noted row"));
  await app.hover("id:empty");
  await app.press("id:empty");
  await app.hover("id:read");
  await app.waitUntil(() => app.texts().includes("noted nothing"));
  expect(app.shows("id:item")).toBe(false);
});
