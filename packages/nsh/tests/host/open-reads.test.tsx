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

test("a refresh of what the page already shows starts after the page is on screen", async () => {
  const app = await openApp();
  await app.press("id:behind");
  await app.wait(100);
  expect(app.texts()).toContain("not refreshed");
  await app.press("id:second");
  await app.waitFor("text:refreshed when whole behind");
});

test("a page that reads nothing shows at once, and its refresh waits for the frame that draws it", async () => {
  const app = await openApp();
  await app.press("id:held");
  await app.waitFor("text:whole held");
  await app.waitFor("text:refreshed when whole held after 1 frame");
});

test("a refresh starts at once when no page is waiting, and never when its view is gone", async () => {
  const app = await openApp();
  await app.press("id:gone");
  await app.wait(50);
  expect(app.texts()).toContain("not refreshed");
  await app.press("id:alone");
  await app.waitFor("text:refreshed alone");
});

test("a page waits until an answer is read to its end, also through a copy", async () => {
  const app = await openApp();
  await app.press("id:body");
  await app.wait(100);
  expect(app.texts()).toContain("waiting");
  await app.press("id:send");
  await app.wait(100);
  expect(app.texts()).toContain("waiting");
  await app.press("id:second");
  await app.waitFor("text:whole body");
});

test("a page waits for the plugins of a folder that OpenCode is still loading", async () => {
  const app = await openApp();
  await app.press("id:plugins");
  await app.waitFor("text:whole plugins");
  expect(app.texts()).toContain("asked again when waiting");
});
