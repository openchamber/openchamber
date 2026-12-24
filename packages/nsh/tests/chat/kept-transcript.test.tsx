import { expect, open, test } from "nsh/test";

const openApp = () => open("./kept-transcript-app.tsx", {
  platform: "macos", width: 800, height: 600, host: { params: { fixtures: "tests/fixtures/transcript-small" } },
});

test("a kept chat stands still while others are open and comes back with the same rows", async () => {
  const app = await openApp();
  await app.press("id:go-b");
  await app.waitFor("text:open b: same true, shown false");
  expect(app.texts()).toContain("kept a 0");
  await app.press("id:go-a");
  await app.waitFor("text:open a: same true, shown true");
});

test("a kept chat comes back with the prompt that arrived while it was hidden", async () => {
  const app = await openApp();
  await app.press("id:go-b");
  await app.press("id:grow");
  expect(app.texts()).toContain("kept a 0");
  await app.press("id:go-a");
  await app.waitUntil(() => app.texts().some((text) => /^kept a [1-9]/.test(text)));
});

test("a fold is remembered for the last four chats and forgotten after that", async () => {
  const app = await openApp();
  const fold = () => app.texts().find((text) => text.startsWith("fold "));
  const start = fold();
  expect(start).not.toBe("fold undefined");
  await app.press("id:fold");
  await app.waitUntil(() => fold() !== start);
  const changed = fold();
  for (const id of ["b", "c", "d", "a"]) await app.press(`id:go-${id}`);
  await app.waitFor("text:open a: same false, shown true");
  expect(fold()).toBe(changed);
  for (const id of ["b", "c", "d", "e", "a"]) await app.press(`id:go-${id}`);
  await app.waitUntil(() => fold() === start);
});
