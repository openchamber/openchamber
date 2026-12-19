import { expect, open, test } from "nsh/test";

test("the providers and accounts are read when the app connects, and again after a lost connection", async () => {
  const app = await open("./integration-registries-app.tsx");
  await app.waitFor("text:reads 0");
  await app.press("id:connect");
  await app.waitFor("text:reads 1");
  await app.press("id:drop");
  expect(app.texts()).toContain("reads 1");
  await app.press("id:connect");
  await app.waitFor("text:reads 2");
});
