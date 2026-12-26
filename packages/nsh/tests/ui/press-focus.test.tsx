import { expect, open, test } from "nsh/test";

test("a pressed row that is drawn anew is no longer the focused button", async () => {
  const app = await open("./press-focus-app.tsx", { platform: "macos", width: 400, height: 300 });
  await app.press("id:row");
  await app.hover("id:read");
  expect(app.texts()).toContain("noted drawing 1");
  await app.hover("id:redraw");
  await app.waitUntil(() => app.texts().includes("row 2"));
  await app.hover("id:read");
  await app.waitUntil(() => app.texts().includes("noted nothing"));
});
