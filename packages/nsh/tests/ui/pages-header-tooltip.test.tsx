import { describe, expect, test } from "nsh/test";

import { HEADER_UNIT } from "../../src/ui/session-sidebar-header-presentation.states";
import { openUnit } from "../helpers/open-unit";

const id = (name: string) => `id:${HEADER_UNIT}-${name}`;

describe("Pages header tooltip", () => {
  test("a press closes the hover tooltip and it stays closed while the pointer rests", async () => {
    const app = await openUnit(HEADER_UNIT, { clock: {} }, { state: "pages-collapsed" });
    const toggle = id("pages-collapsed-toggle");
    const tooltip = id("pages-collapsed-tooltip");
    await app.hover(toggle);
    await app.waitFor(tooltip);
    await app.press(toggle);
    await app.wait(400);
    expect(app.shows(tooltip)).toBe(false);
    expect(app.accessibility(toggle)?.expanded).toBe(true);
  });

  test("a press without a hover shows no tooltip", async () => {
    const app = await openUnit(HEADER_UNIT, { clock: {} }, { state: "pages-expanded" });
    const toggle = id("pages-expanded-toggle");
    const tooltip = id("pages-expanded-tooltip");
    await app.press(toggle);
    await app.wait(400);
    expect(app.shows(tooltip)).toBe(false);
    expect(app.accessibility(toggle)?.expanded).toBe(false);
  });

  test("hovering again after the pointer left opens the tooltip", async () => {
    const app = await openUnit(HEADER_UNIT, { clock: {} }, { state: "pages-collapsed" });
    const toggle = id("pages-collapsed-toggle");
    const frame = id("pages-collapsed-frame");
    const tooltip = id("pages-collapsed-tooltip");
    await app.hover(toggle);
    await app.waitFor(tooltip);
    await app.press(toggle);
    await app.wait(400);
    expect(app.shows(tooltip)).toBe(false);
    await app.hover(frame);
    await app.hover(toggle);
    await app.waitFor(tooltip);
    expect(app.shows(tooltip)).toBe(true);
  });
});
