import { expect, open, test } from "nsh/test";

const start = async () => {
  const app = await open("./sidebar-pinned-ids-app.tsx", { platform: "macos", width: 600, height: 400 });
  expect(app.texts()).toContain("pinned listed native-only");
  await app.press("id:unpin");
  await app.waitUntil(() => app.texts().includes("pinned native-only"));
  return app;
};

test("a pending unpin wins over the session's old native metadata, and stays once saved", async () => {
  const app = await start();
  await app.press("id:saved");
  await app.wait(50);
  expect(app.texts()).toContain("pinned native-only");
});

test("a failed unpin brings the pin back", async () => {
  const app = await start();
  await app.press("id:fail");
  await app.waitUntil(() => app.texts().includes("pinned listed native-only"));
});
