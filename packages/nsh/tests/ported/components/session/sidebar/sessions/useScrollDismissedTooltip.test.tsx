import { expect, open, test } from "nsh/test";

const fixture = () => open("./scroll-dismissed-tooltip-app.tsx", { platform: "macos", clock: {} });

test("scrolling the list closes its open row tooltip", async () => {
  const app = await fixture();
  await app.hover("id:first");
  await app.waitFor("id:first-details");
  await app.scroll("id:list", 12);
  await app.waitFor("id:first-details", { state: "gone" });
});

test("a row hovered during scrolling stays closed until the scroll settles", async () => {
  const app = await fixture();
  const initialY = app.layout("id:second")?.y;
  expect(initialY).toBeDefined();
  await app.scroll("id:list", 12);
  expect(app.layout("id:second")?.y).not.toBe(initialY);
  await app.hover("id:second");
  await app.clock?.runFor(50);
  expect(app.count("id:second-details")).toBe(0);
  await app.clock?.runFor(150);
  await app.hover("id:first");
  await app.waitFor("id:first-details");
});

test("scrolling outside the list leaves its row tooltip open", async () => {
  const app = await fixture();
  await app.hover("id:first");
  await app.waitFor("id:first-details");
  await app.scroll("id:elsewhere", 12);
  expect(app.shows("id:first-details")).toBe(true);
});
