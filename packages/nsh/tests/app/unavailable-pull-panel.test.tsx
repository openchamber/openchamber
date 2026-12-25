import { expect, open, test } from "nsh/test";

const start = () => open("./unavailable-pull-panel-app.tsx", { platform: "web", width: 500, height: 300 });

test("the panel closes with its last linked item when no account is connected", async () => {
  const app = await start();
  await app.press("id:checked");
  await app.press("id:item");
  expect(app.texts()).toContain("panel open");
  await app.press("id:close");
  expect(app.texts()).toContain("panel closed");
});

test("the panel stays open until the account has been checked", async () => {
  const app = await start();
  await app.press("id:item");
  await app.press("id:close");
  expect(app.texts()).toContain("panel open");
  await app.press("id:checked");
  expect(app.texts()).toContain("panel closed");
});
