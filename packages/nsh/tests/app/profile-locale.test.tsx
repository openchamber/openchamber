import { expect, open, test } from "nsh/test";

test("a language saved by another client changes the language on screen, after a choice made here too", async () => {
  const app = await open("./profile-locale-app.tsx");
  await app.waitFor("text:Save");
  await app.press("id:chosen");
  await app.waitFor("text:Speichern");
  await app.press("id:profile");
  await app.waitFor("text:Зберегти");
  expect(app.texts()).not.toContain("Speichern");
});

test("a newer saved language wins over one whose texts are still loading", async () => {
  const app = await open("./profile-locale-app.tsx");
  await app.waitFor("text:Save");
  await app.press("id:there-and-back");
  await app.waitFor("text:settled");
  expect(app.texts()).toContain("Save");
});
