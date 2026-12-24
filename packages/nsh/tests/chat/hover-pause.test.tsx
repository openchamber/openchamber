import { expect, open, test } from "nsh/test";

const openApp = () => open("./hover-pause-app.tsx", { platform: "macos", width: 600, height: 700 });

test("a wheel that scrolls the chat keeps the pointer off its rows until the scroll rests", async () => {
  const app = await openApp();
  await app.press("id:diff");
  expect(app.texts()).toContain("reached diff");
  await app.press("id:wheel");
  expect(app.texts()).toContain("content none");
  await app.press("id:diff");
  expect(app.texts()).toContain("reached chat");
  await app.waitFor("text:content auto");
  await app.press("id:diff");
  expect(app.texts()).toContain("reached diff");
});

test("a sideways wheel, a scroll the app makes and a wheel with the button held leave the rows alone", async () => {
  const app = await openApp();
  for (const id of ["own-scroll", "sideways", "held-wheel"]) {
    await app.press(`id:${id}`);
    expect(app.texts()).toContain("content auto");
  }
  expect(app.texts()).toContain("moves heard");
  await app.press("id:move");
  expect(app.texts()).toContain("moves ignored");
  await app.press("id:wheel");
  expect(app.texts()).toContain("content none");
});

test("moving the mouse gives the rows back at once, an event without movement does not", async () => {
  const app = await openApp();
  await app.press("id:wheel");
  await app.press("id:still");
  expect(app.texts()).toContain("content none");
  await app.press("id:move");
  expect(app.texts()).toContain("content auto");
});
