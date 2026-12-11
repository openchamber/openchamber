import { expect, open, test } from "nsh/test";

// list-scroll-anchor-app.tsx: 300 rows of 40 points estimated at 96, a viewport of about 560 points. "Up" puts the viewport's
// start GAP = 432 points above `first`, the first row laid out so far, which starts at first x 96. The viewport
// then holds rows first-5 (cut: 480 to 384 above), first-4 .. first-1 (whole, 384 to 0 above), never laid out,
// and below them `first` at 432 and first+1 at 472, both placed before. The revealed rows are measured in the
// next layout at 40 each. Unpatched, the cut one is kept above the viewport (-56 by scrolling) and the four whole
// ones are not: `first` ends 4 x 56 = 224 points higher, at 208. Patched, all five count as above the rows
// shown and `first` stays at 432.
const GAP = 432;
const ROW = 40;

test("rows revealed whole in view above rows on screen keep those rows where the scroll put them", async () => {
  const app = await open("./list-scroll-anchor-app.tsx", { platform: "macos", width: 800, height: 600 });
  await app.waitFor("id:row-299");
  // At rest: the engine lays out the overscan it binds while idle.
  await app.wait(500);
  const list = app.layout("id:list")!;
  // `first` and the row after it stay inside the viewport after the jump.
  expect(list.height).toBeGreaterThanOrEqual(GAP + 2 * ROW);
  const label = app.texts().find((text) => text.startsWith("first "));
  const first = Number(label?.slice("first ".length));
  expect(first).toBeGreaterThan(10);
  expect(first).toBeLessThan(299);

  await app.press("id:up");
  await app.wait(300);
  const shown = app.layout(`id:row-${first}`);
  const next = app.layout(`id:row-${first + 1}`);
  const revealed = [1, 2, 3, 4].map((above) => app.layout(`id:row-${first - above}`));
  console.log("list-scroll-anchor", JSON.stringify({ first, list, shown, next, revealed }));
  // The revealed rows really laid out off their estimate, above `first`.
  for (const box of revealed) expect(box?.height).toBe(ROW);
  expect(Math.abs((revealed[0]?.y ?? 0) + ROW - (shown?.y ?? 0))).toBeLessThanOrEqual(1);
  // The rows shown before the jump are where the jump put them.
  expect(Math.abs((shown?.y ?? 0) - (list.y + GAP))).toBeLessThanOrEqual(1);
  expect(Math.abs((next?.y ?? 0) - (list.y + GAP + ROW))).toBeLessThanOrEqual(1);
});
