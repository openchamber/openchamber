import { expect, open, test } from "nsh/test";

test("only a present nearest header slot claims its descendant toolbar", async () => {
  const app = await open("./context-panel-header-slot-context-app.tsx");
  expect(app.texts()).toContain("Outside: false");
  expect(app.texts()).toContain("Header: true");
  expect(app.texts()).toContain("Inline: false");
  expect(app.texts()).toContain("Header sibling: true");
  await app.press("id:toggle");
  expect(app.texts()).toContain("Header: false");
  expect(app.texts()).toContain("Header sibling: false");
  await app.press("id:toggle");
  expect(app.texts()).toContain("Header: true");
  expect(app.texts()).toContain("Inline: false");
});
