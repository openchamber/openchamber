import { expect, open, test } from "nsh/test";

import { verticalWheelDelta } from "../../src/ui/sortable-tabs-strip";
import { openUnit, probeCount } from "../helpers/open-unit";

test("tab selection and close are separate actions with accessible names", async () => {
  const app = await openUnit("sortable-tabs-strip");
  expect(app.accessibility("id:default-list")?.role).toBe("tablist");
  expect(app.accessibility("id:default-third")?.name).toBe("app/Settings");
  await app.press("id:default-second");
  expect(probeCount(app, "select:default:second")).toBe(1);
  await app.press("id:default-second-close");
  expect(probeCount(app, "close:default:second")).toBe(1);
  expect(probeCount(app, "select:default:second")).toBe(1);
});

test("arrows, Home and End leave the focused tab and the selection alone", async () => {
  const app = await openUnit("sortable-tabs-strip");
  await app.press("id:default-second");
  for (const key of ["arrowright", "arrowleft", "home", "end"]) await app.keyboard.press(key);
  expect(probeCount(app, "select:default:first")).toBe(0);
  expect(probeCount(app, "select:default:third")).toBe(0);
  await app.keyboard.press("enter");
  expect(probeCount(app, "select:default:second")).toBe(2);
});

test("Tab goes to the next tab, and Enter selects it", async () => {
  const app = await openUnit("sortable-tabs-strip");
  await app.keyboard.press("tab");
  await app.keyboard.press("tab");
  expect(probeCount(app, "select:default:second")).toBe(0);
  await app.keyboard.press("enter");
  expect(probeCount(app, "select:default:second")).toBe(1);
});

test("dragging reorders once without selecting in LTR and RTL", async () => {
  const app = await openUnit("sortable-tabs-strip");
  for (const [strip, sign] of [["pill", 1], ["animated", -1]] as const) {
    const first = app.layout(`id:${strip}-first`);
    const second = app.layout(`id:${strip}-second`);
    expect(first).not.toBe(null);
    expect(second).not.toBe(null);
    if (!first || !second) continue;
    expect(Math.sign(second.x - first.x)).toBe(sign);
    await app.drag(`id:${strip}-first`, { x: (second.x + second.width / 2) - (first.x + first.width / 2) });
    expect(probeCount(app, `reorder:${strip}:first:second`)).toBe(1);
    expect(probeCount(app, `select:${strip}:first`)).toBe(0);
  }
});

test("the tab context menu reports its target without selecting it", async () => {
  const app = await openUnit("sortable-tabs-strip");
  await app.rightClick("id:default-second");
  expect(probeCount(app, "menu:default:second")).toBe(1);
  expect(probeCount(app, "select:default:second")).toBe(0);
});

test("dropping from a fitted strip finishes its drag-out handoff before reordering", async () => {
  const app = await open("../../harness/Harness.tsx", {
    platform: "macos", width: 800, height: 600,
    host: { params: { unit: "sortable-tabs-strip", dragOut: true } },
  });
  await app.drag("id:pill-first", { x: 140 });
  expect(probeCount(app, "drag-outside:pill:first")).toBe(1);
  expect(probeCount(app, "drag-finish:pill:first")).toBe(1);
  expect(probeCount(app, "reorder:pill:first:second")).toBe(0);
});

test("wheel maps only dominant unmodified vertical movement and scales line notches", () => {
  const modifiers = { shift: false, control: false, platform: false, alt: false, altGraph: false };
  const wheel = { delta: { x: 1, y: 3 }, deltaMode: "lines" as const, modifiers };
  expect(verticalWheelDelta(wheel)).toBe(48);
  expect(verticalWheelDelta({ ...wheel, deltaMode: "points", delta: { x: 1, y: -3 } })).toBe(-3);
  expect(verticalWheelDelta({ ...wheel, delta: { x: 5, y: 3 } })).toBe(0);
  for (const modifier of ["shift", "control", "platform"]) {
    expect(verticalWheelDelta({ ...wheel, modifiers: { ...modifiers, [modifier]: true } })).toBe(0);
  }
});

test("the strip builds its tabs once, and again only when the list changes", async () => {
  const app = await open("./tabs-strip-reads-app.tsx", { platform: "macos", width: 400, height: 200 });
  await app.press("id:count");
  expect(app.texts()).toContain("reads 1");
  await app.press("id:strip-files");
  expect(app.accessibility("id:strip-files")?.selected).toBe(true);
  await app.press("id:count");
  expect(app.texts()).toContain("reads 1");
  await app.press("id:add");
  expect(app.count("id:strip-pages")).toBe(1);
  await app.press("id:count");
  expect(app.texts()).toContain("reads 2");
});
