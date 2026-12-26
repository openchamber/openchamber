import { expect, open, test } from "nsh/test";

const openApp = () => open("./lazy-dialogs-app.tsx", { platform: "macos", width: 1000, height: 800 });

test("text typed in Add project stays when a neighbour in the same layer changes", async () => {
  const app = await openApp();
  await app.keyboard.press("f7");
  await app.waitFor("id:add-project-place-clone");
  await app.press("id:add-project-place-clone");
  const field = "id:add-project-clone-url";
  await app.waitFor(field);
  await app.type(field, "https://example.com/pets.git");
  await app.keyboard.press("f6");
  await app.waitFor("text:neighbour 1");
  expect(app.count(field)).toBe(1);
  expect(app.value(field)).toBe("https://example.com/pets.git");
});

test("text typed in New worktree stays when a neighbour in the same layer changes", async () => {
  const app = await openApp();
  await app.keyboard.press("f8");
  const field = "label:feature/my-awesome-feature";
  await app.waitFor(field);
  await app.type(field, "typed-by-hand");
  const typed = app.value(field);
  expect(typed).toContain("typed-by-hand");
  await app.keyboard.press("f6");
  await app.waitFor("text:neighbour 1");
  expect(app.count(field)).toBe(1);
  expect(app.value(field)).toBe(typed);
});
