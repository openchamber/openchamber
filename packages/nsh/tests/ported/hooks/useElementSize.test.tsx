import { expect, open, test } from "nsh/test";

test("measures initially, follows layout changes and keeps the last size while detached", async () => {
  const app = await open("./useElementSize-app.tsx");
  await app.waitFor("text:120 × 48");
  await app.press("id:grow");
  await app.waitFor("text:200 × 48");
  await app.press("id:toggle");
  await app.press("id:reset");
  expect(app.texts()).toContain("200 × 48");
  await app.press("id:toggle");
  await app.waitFor("text:120 × 48");
});
