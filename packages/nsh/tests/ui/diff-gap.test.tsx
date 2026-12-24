import { expect, open, test } from "nsh/test";

const DIFF_BACKGROUND = { light: "#faf9f7ff", dark: "#100e0dff" };

const start = async () => {
  const app = await open("./diff-gap-app.tsx", { platform: "macos", width: 700, height: 2000 });
  await app.waitFor("label:5 unmodified lines");
  return app;
};

test("pressing the unmodified lines row reads the whole file once and shows the lines", async () => {
  const app = await start();
  expect(app.shows("text:row1")).toBe(false);
  await app.press("label:5 unmodified lines");
  await app.waitFor("text:reads patch full");
  await app.host.send("status", null);
  await app.host.send("settle", null);
  await app.waitFor("text:row1");
  expect(app.shows("text:row5")).toBe(true);
  expect(app.shows("label:5 unmodified lines")).toBe(false);
  expect(app.shows("text:reads patch full")).toBe(true);
});

test("a gap larger than one step opens a step from each side, and a status read leaves it open", async () => {
  const app = await start();
  await app.press("label:44 unmodified lines");
  await app.waitFor("text:reads patch full");
  await app.host.send("settle", null);
  await app.waitFor("text:row32");
  expect(app.shows("text:row33")).toBe(false);
  expect(app.shows("text:row37")).toBe(true);
  await app.host.send("status", null);
  await app.waitFor("text:row32");
  await app.press("text:4 unmodified lines");
  await app.waitFor("text:row33");
  expect(app.shows("text:row32")).toBe(true);
  expect(app.shows("text:reads patch full")).toBe(true);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`the unmodified lines row keeps the diff's own background under the pointer, ${colorScheme}`, async () => {
    const app = await open("./diff-gap-app.tsx", { platform: "macos", width: 700, height: 2000, colorScheme });
    const bar = "label:5 unmodified lines";
    await app.waitFor(bar);
    const look = () => ({ fill: app.viewStyle(bar)?.backgroundColor, height: app.layout(bar)?.height });
    const expected = { fill: DIFF_BACKGROUND[colorScheme], height: 24 };
    expect(look()).toEqual(expected);
    await app.hover(bar);
    expect(look()).toEqual(expected);
  });
}
