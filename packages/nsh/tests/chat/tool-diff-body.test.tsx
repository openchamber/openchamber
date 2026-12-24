import { expect, open, test } from "nsh/test";

import { toolDiffEntries } from "../../src/chat/tool-diff-rows";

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

test("a stored patch that is not one well-formed change is corrected, split by file or shown as text", () => {
  const entries = (loose: string, path = "") => toolDiffEntries([{ index: 0, path, line: 1, deleted: false, loose }])
    .map(({ title, path, line, text, patch }) => ({ title, path, line, text, header: patch?.match(/^@@.*@@/m)?.[0] }));
  const one = "--- a/src/one.ts\n+++ b/src/one.ts\n@@ -5,9 +5,9 @@\n same\n-old\n+new\n+more\n";
  const two = "--- a/src/two.ts\n+++ b/src/two.ts\n@@ -1 +1 @@\n-old\n+new\n";
  const first = { title: "src/one.ts", path: "src/one.ts", line: 6, text: false, header: "@@ -5,2 +5,3 @@" };
  expect(entries(one)).toEqual([first]);
  expect(entries(one + two, "src/one.ts")).toEqual([
    first,
    { title: "src/two.ts", path: "src/one.ts", line: 1, text: false, header: "@@ -1 +1 @@" },
  ]);
  expect(entries("Unexpected output")).toEqual([{ title: "File 1", path: "", line: 1, text: true, header: undefined }]);
});
