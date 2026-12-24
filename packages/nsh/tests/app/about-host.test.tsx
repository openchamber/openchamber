import { expect, open, test } from "nsh/test";

test("a check in the background neither closes an open update dialog nor reopens a closed one", async () => {
  const app = await open("./about-host-app.tsx");
  const check = async (count: number) => {
    await app.keyboard.press("f9");
    await app.waitFor(`text:checks:${count}`);
  };
  await app.waitFor("id:update-dialog");
  await check(1);
  expect(app.count("id:update-dialog")).toBe(1);
  await app.keyboard.press("escape");
  await app.waitUntil(() => app.count("id:update-dialog") === 0);
  await check(2);
  expect(app.count("id:update-dialog")).toBe(0);
});
