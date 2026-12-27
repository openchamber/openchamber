import { expect, open, test } from "nsh/test";

test("a toolbar drops its parts one by one while the row does not fit, and takes them back with more room", async () => {
  const app = await open("./toolbar-fit-app.tsx", { platform: "macos", width: 600, height: 200 });
  await app.waitFor("text:first");
  expect(app.shows("text:second")).toBe(true);
  await app.press("id:narrow");
  await app.waitUntil(() => !app.shows("text:first"));
  expect(app.shows("text:second")).toBe(true);
  await app.press("id:narrowest");
  await app.waitUntil(() => !app.shows("text:second"));
  expect(app.shows("text:kept")).toBe(true);
  await app.press("id:wide");
  await app.waitFor("text:first");
  await app.waitFor("text:second");
});

test("a toolbar whose row is replaced while it is measured still drops what does not fit", async () => {
  const app = await open("./toolbar-fit-app.tsx", { platform: "macos", width: 600, height: 200 });
  await app.waitFor("text:row 1");
  await app.press("id:replace");
  await app.waitFor("text:row 4");
  await app.waitFor("text:folded");
  expect(app.shows("text:extra")).toBe(false);
});
