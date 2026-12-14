import { expect, open, test } from "nsh/test";

test("keeps the first still visible entry at its prior offset as content grows", async () => {
  const app = await open("./use-reading-anchor-app.tsx");
  await app.press("id:read-second");
  await app.press("id:grow");
  expect(app.texts()).toContain("Offset: 240");
  await app.press("id:grow");
  expect(app.texts()).toContain("Offset: 320");
  await app.press("id:top");
  await app.press("id:grow");
  expect(app.texts()).toContain("Offset: 0");
});

test("an entry ending exactly at the viewport start is already above it", async () => {
  const app = await open("./use-reading-anchor-app.tsx");
  await app.press("id:boundary");
  await app.press("id:grow");
  expect(app.texts()).toContain("Offset: 200");
});

test("a user offset change wins and a removed entry is not followed", async () => {
  const app = await open("./use-reading-anchor-app.tsx");
  await app.press("id:read-second");
  await app.press("id:race");
  expect(app.texts()).toContain("Offset: 190");
  await app.press("id:remove-second");
  expect(app.texts()).toContain("Offset: 190");
});

test("a detached scroller releases its layout and scroll subscriptions", async () => {
  const app = await open("./use-reading-anchor-app.tsx");
  await app.press("id:read-second");
  await app.press("id:disable");
  await app.press("id:grow");
  expect(app.texts()).toContain("Offset: 160");
});
