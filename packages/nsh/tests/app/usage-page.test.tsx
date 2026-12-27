import { expect, open, test } from "nsh/test";

const start = () => open("./usage-page-app.tsx", { platform: "linux", width: 1000, height: 900 });

test("a signed-out Claude on the Usage page offers the sign-in the server lists", async () => {
  const app = await start();
  await app.waitFor("text:Claude subscription");
  expect(app.texts()).toContain("Not signed in to Claude Code");
  expect(app.shows("role:button[Connect]")).toBe(true);
});

test("a usage token typed on the Usage page reaches the server", async () => {
  const app = await start();
  await app.press("id:choose-cursor");
  await app.waitFor("label:Access token");
  await app.type("label:Access token", "token-123");
  await app.press("role:button[Save and validate]");
  await app.waitFor("role:button[Replace]");
  expect(app.texts()).toContain('PUT /api/quota/credentials/cursor {"accessToken":"token-123"}');
});
