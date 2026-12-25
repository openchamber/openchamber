import { expect, open, test } from "nsh/test";

test("a chat in a nested checkout keeps its project while the connection is lost", async () => {
  const app = await open("./nested-owners-app.tsx");
  await app.waitFor("text:owners:nested");
  await app.press("id:toggle");
  await app.waitFor("text:connected:false");
  await app.press("id:toggle");
  await app.waitFor("text:connected:true");
  expect(app.texts()).toContain("owners:nested");
  expect(app.texts()).toContain("drops:0");
});
