import { expect, open, test } from "nsh/test";

test("opening an edit of one file shows its lines and does not name the file again", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 1280, height: 1600, host: { params: { fixtures: "tests/fixtures/transcript-small" } } });
  await app.waitUntil(() => app.texts().includes("Edit File"), { timeout: 5000 });
  const named = () => app.texts().filter((text) => text.endsWith("retry.ts")).length;
  const lines = () => app.texts().filter((text) => /^\d+$/.test(text)).length;
  const [namedBefore, linesBefore] = [named(), lines()];
  await app.press("text:Edit File >> nth=0");
  await app.waitUntil(() => lines() > linesBefore + 5, { timeout: 3000 });
  expect(named()).toBe(namedBefore);
});
