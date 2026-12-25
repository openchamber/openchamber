import { expect, open, test } from "nsh/test";

test("once a space's project is known, even before the first chat is on screen, the open space session makes it active and its models are read again", async () => {
  const app = await open("./boot-spaces-app.tsx");
  await app.press("id:open");
  expect(app.count("text:active:none")).toBe(1);
  await app.press("id:name-project");
  await app.waitFor("text:active:app");
  await app.waitFor("text:catalogs:1");
});
