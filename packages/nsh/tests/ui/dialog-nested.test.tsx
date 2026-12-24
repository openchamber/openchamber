import { expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";

const shade = (app: Awaited<ReturnType<typeof openUnit>>) => app.viewStyle("id:parent-shade")?.opacity;

for (const unit of ["dialog-nested", "dialog-nested-settings"] as const) {
  test(`${unit}: a confirmation darkens its parent and closes alone on Escape`, async () => {
    const app = await openUnit(unit);
    expect(shade(app)).toBe(0);
    await app.press("id:ask");
    expect(app.shows("id:confirm-popup")).toBe(true);
    expect(shade(app)).toBe(1);
    await app.keyboard.press("escape");
    expect(probeCount(app, "answer:false")).toBe(1);
    expect(app.shows("id:confirm-popup")).toBe(false);
    expect(app.shows("id:parent")).toBe(true);
    expect(shade(app)).toBe(0);
    await app.keyboard.press("escape");
    expect(app.shows("id:parent")).toBe(false);
  });

  test(`${unit}: a confirmation adds no dim, and a press outside closes neither dialog`, async () => {
    const app = await openUnit(unit);
    await app.press("id:ask");
    expect(app.viewStyle("id:confirm-backdrop")?.backgroundColor).toBe(undefined);
    await app.press("id:confirm-backdrop", { position: { x: 3, y: 3 } });
    expect(probeCount(app, "answer:false")).toBe(0);
    expect(app.shows("id:confirm-popup")).toBe(true);
    expect(app.shows("id:parent")).toBe(true);
    expect(shade(app)).toBe(1);
  });
}

test("a dialog beside another one keeps its own dim and leaves the other as it was", async () => {
  const app = await openUnit("dialog-sibling");
  expect(typeof app.viewStyle("id:sibling-backdrop")?.backgroundColor).toBe("string");
  expect(shade(app)).toBe(0);
});
