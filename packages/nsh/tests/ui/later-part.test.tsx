import { expect, open, test } from "nsh/test";

const ALL = ["top", "middle", "end"];
const start = async () => {
  const app = await open("./later-part-app.tsx", { height: 4000 });
  const parts = () => ALL.filter((name) => app.count(`id:part-${name}`) > 0);
  const height = () => app.layout("id:page")?.height;
  expect(parts()).toEqual(ALL);
  expect(height()).toBe(3200);
  await app.wait(50);
  return { app, parts, height };
};

test("a later opening builds the parts below the edge after the page shows, at the same height", async () => {
  const { app, parts, height } = await start();
  await app.press("id:reopen");
  expect(app.texts()).toContain("at once: top");
  await app.waitUntil(() => parts().length === ALL.length);
  expect(height()).toBe(3200);
});

test("a part that has nothing to show yet is built with the page, so its read starts in time", async () => {
  const { app } = await start();
  await app.press("id:needed");
  expect(app.texts()).toContain("at once: top needed");
});

test("a scroll or a jump builds the rest at once", async () => {
  const { app } = await start();
  await app.press("id:hurried");
  expect(app.texts()).toContain("at once: top middle needed end");
});

test("a change inside the parts builds no part again", async () => {
  const { app } = await start();
  await app.press("id:tick");
  expect(app.texts()).toContain("top tick 1");
  expect(app.texts()).toContain("built again: ");
});

test("the first opening after a reload already knows the heights", async () => {
  const { app, height } = await start();
  expect(app.texts()).toContain("first opening: top middle needed end");
  const next = await open("./later-part-app.tsx", { height: 4000, storage: app.storage() });
  expect(next.texts()).toContain("first opening: top");
  await next.waitUntil(() => next.count("id:part-end") > 0);
  expect(next.layout("id:page")?.height).toBe(height());
});

test("places saved for another look or in another form are left out", async () => {
  const { app } = await start();
  const saved = app.storage();
  const key = Object.keys(saved).find((name) => name.includes("settings-places")) ?? "";
  for (const value of [saved[key].replace('"look":"', '"look":"other'), "{", '{"look":1}']) {
    const next = await open("./later-part-app.tsx", { height: 4000, storage: { ...saved, [key]: value } });
    expect(next.texts()).toContain("first opening: top middle needed end");
  }
});
