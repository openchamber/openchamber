import { expect, open, test } from "nsh/test";

test("an open dialog keeps its body when what its open state is read from changes", async () => {
  const app = await open("./dialog-keeps-body-app.tsx", { platform: "macos", width: 800, height: 600 });
  await app.press("id:open");
  await app.waitFor("id:build");
  await app.press("id:change");
  await app.waitUntil(() => app.texts().includes("changes 2"));
  expect(app.texts()).toContain("build 1");
});
