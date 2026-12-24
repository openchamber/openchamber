import { expect, open, test } from "nsh/test";

const openApp = () => open("./open-reads-app.tsx", {});

test("a page waits for its answers and for the read an answer starts", async () => {
  const app = await openApp();
  await app.press("id:chained");
  await app.waitFor("text:waiting");
  await app.press("id:first");
  expect(app.texts()).toContain("waiting");
  await app.press("id:second");
  await app.waitFor("text:whole chained");
});

test("a page does not wait for earlier reads or for the internet, nor past its limit", async () => {
  const app = await openApp();
  await app.press("id:internet");
  await app.waitFor("text:whole internet");
  await app.press("id:limit");
  await app.waitFor("text:whole limit");
});

test("a wait that was dropped never ends", async () => {
  const app = await openApp();
  await app.press("id:dropped");
  await app.waitFor("text:waiting again");
  await app.wait(200);
  expect(app.texts()).toContain("waiting again");
});
