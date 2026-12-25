import { expect, open, test } from "nsh/test";

const start = (width: number, coarse: boolean) =>
  open("./work-status-press-area-app.tsx", { platform: "macos", width, height: 800, host: { params: coarse ? { coarse: true } : {} } });

test("a finger just under a status heading on a tablet still folds its section", async () => {
  const app = await start(1024, true);
  await app.waitFor("id:section-press-area");
  const heading = app.layout("id:section-heading");
  const area = app.layout("id:section-press-area");
  expect(area?.y).toBe((heading?.y ?? 0) + (heading?.height ?? 0));
  expect((area?.height ?? 0) > 8).toBe(true);
  await app.press("id:section-press-area");
  expect(app.count("id:first")).toBe(0);
});

for (const [name, width, coarse] of [["a mouse", 1024, false], ["a wider touch screen", 1025, true]] as const) {
  test(`${name} gets no press area past the status heading`, async () => {
    const app = await start(width, coarse);
    expect(app.count("id:first")).toBe(1);
    expect(app.count("id:section-press-area")).toBe(0);
    expect(app.layout("id:last")?.height).toBe(26);
  });
}
