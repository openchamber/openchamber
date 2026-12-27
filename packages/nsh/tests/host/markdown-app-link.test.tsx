import { expect, open, test } from "nsh/test";

test("a Markdown text with no link handler opens a page once and asks before another app", async () => {
  const app = await open("./markdown-app-link-app.tsx");
  await app.waitFor("text:Editor");
  await app.press("text:Site");
  await app.waitUntil(() => app.openedUrls().length > 0);
  for (const refused of ["Shell", "Share", "Office", "Windows share"]) {
    await app.press(`text:${refused}`);
    expect(app.count("id:app-link-confirm-open")).toBe(0);
  }
  await app.press("text:Editor");
  await app.waitFor("id:app-link-confirm-open");
  expect(app.openedUrls()).toEqual(["https://example.test/a"]);
  await app.press("id:app-link-confirm-open");
  await app.waitUntil(() => app.openedUrls().length > 1);
  expect(app.openedUrls()).toEqual(["https://example.test/a", "zed://file/a.rs"]);
});
