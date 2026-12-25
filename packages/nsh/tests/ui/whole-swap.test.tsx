import { expect, open, test } from "nsh/test";

const openApp = () => open("./whole-swap-app.tsx", {});
const built = "text:built first second";

test("a likely page is built once, stays hidden and shows when it is asked for", async () => {
  const app = await openApp();
  await app.waitFor("text:built first");
  await app.press("id:point");
  await app.waitFor(built);
  await app.press("id:answer");
  await app.wait(100);
  expect(app.count("id:layer")).toBe(2);
  await app.press("id:open");
  await app.wait(200);
  expect(app.count("id:layer")).toBe(1);
  expect(app.texts()).toContain("page second");
  expect(app.texts()).toContain("built first second");
});

test("a likely page goes when the pointer leaves, and the shown one stays", async () => {
  const app = await openApp();
  await app.press("id:point");
  await app.waitFor(built);
  await app.press("id:leave");
  await app.wait(50);
  expect(app.count("id:layer")).toBe(1);
  expect(app.texts()).toContain("page first");
  expect(app.texts()).not.toContain("page second");
});

test("a likely page asked for before its answer still waits for it", async () => {
  const app = await openApp();
  await app.press("id:point");
  await app.waitFor(built);
  await app.press("id:open");
  await app.press("id:leave");
  await app.wait(80);
  expect(app.count("id:layer")).toBe(2);
  await app.press("id:answer");
  await app.wait(200);
  expect(app.count("id:layer")).toBe(1);
  expect(app.texts()).toContain("built first second");
});

test("a press is painted before the page it asks for is built", async () => {
  const app = await openApp();
  await app.waitFor("text:built first");
  await app.press("id:painted");
  await app.waitFor("text:built first frame second");
});

test("a second press before the build leaves the first page unbuilt", async () => {
  const app = await openApp();
  await app.waitFor("text:built first");
  await app.press("id:hurry");
  await app.waitFor("text:built first third");
});

test("a likely page is kept when the press that asks for it also ends the pointing", async () => {
  const app = await openApp();
  await app.press("id:point");
  await app.waitFor(built);
  await app.press("id:openHovered");
  await app.press("id:answer");
  await app.wait(200);
  expect(app.count("id:layer")).toBe(1);
  expect(app.texts()).toContain("page second");
  expect(app.texts()).toContain("built first second");
});

test("a page left before it was whole does not show", async () => {
  const app = await openApp();
  await app.press("id:open");
  await app.waitFor(built);
  await app.press("id:back");
  await app.press("id:answer");
  await app.wait(200);
  expect(app.count("id:layer")).toBe(1);
  expect(app.texts()).toContain("page first");
  expect(app.texts()).toContain("built first second");
});

test("a page that came with its answers shows at once the next time, and waits again for another server", async () => {
  const app = await openApp();
  await app.press("id:remember");
  await app.press("id:open");
  await app.waitFor(built);
  await app.press("id:answer");
  await app.wait(150);
  await app.press("id:back");
  await app.wait(150);
  await app.press("id:open");
  await app.wait(100);
  expect(app.count("id:layer")).toBe(1);
  expect(app.texts()).toContain("page second");
  await app.press("id:back");
  await app.wait(150);
  await app.press("id:otherServer");
  await app.press("id:open");
  await app.wait(100);
  expect(app.count("id:layer")).toBe(2);
});
