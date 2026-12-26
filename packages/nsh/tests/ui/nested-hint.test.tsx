import { expect, open, test } from "nsh/test";

const start = () => open("./nested-hint-app.tsx", { platform: "web", width: 700, height: 700, clock: {} });

test("a title inside a hover card names itself in a hint of its own", async () => {
  const app = await start();
  await app.hover("id:owner");
  await app.clock?.runFor(500);
  const titles = () => app.texts().filter((text) => text === "A long title").length;
  expect(titles()).toBe(1);
  await app.hover("id:panel-title");
  await app.clock?.runFor(1500);
  expect(titles()).toBe(2);
});

test("a hint without words opens no empty bubble", async () => {
  const app = await start();
  const before = app.texts();
  await app.hover("id:empty");
  await app.clock?.runFor(1500);
  expect(app.texts()).toEqual(before);
});

test("the smallest button in Settings on a phone takes the next size", async () => {
  const app = await start();
  const width = (id: string) => app.layout(`id:${id}`)?.width;
  expect(width("grown")).toBe(width("small"));
  expect(width("smallest")).toBeLessThan(width("small") ?? 0);
});
