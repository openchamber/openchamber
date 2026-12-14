import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { rowMarkTooltipState } from "../../src/ui/row-mark-tooltip.states";
import type { RowMarkTooltipState } from "../../src/ui/row-mark-tooltip.states";
import interactions from "../../units/row-mark-tooltip/interactions.json";
import reactDark from "../../units/row-mark-tooltip/react.dark.layout.json";
import reactLight from "../../units/row-mark-tooltip/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const unit = "row-mark-tooltip";
const base = "row-mark-tooltip-base";

const labels = {
  "row-mark-tooltip-base": "Permission required",
  "row-mark-tooltip-question": "Pending question",
  "row-mark-tooltip-long": "Permission required. Opens the session that asks",
  "row-mark-tooltip-narrow": "Permission required. Opens the session that asks",
  "row-mark-tooltip-translated": "Berechtigung erforderlich. Öffnet die Sitzung, die fragt",
  "row-mark-tooltip-rtl": "مطلوب إذن",
} as const satisfies Record<RowMarkTooltipState["id"], string>;

function openState(id: string, options: Parameters<typeof openUnit>[1] = {}) {
  return openUnit(unit, { platform: "linux", clock: {}, ...options }, { state: id });
}

function expectAbove(app: App, id: string) {
  const anchor = app.layout(`id:${id}`);
  const tip = app.layout(`id:${id}-popup`);
  expect(anchor).not.toBeNull();
  expect(tip).not.toBeNull();
  expect(anchor!.y - (tip!.y + tip!.height)).toBe(6);
}

describe("RowMarkTooltip", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws the child mark with the tooltip closed (${scheme})`, async () => {
      const app = await openState(base, { colorScheme: scheme });
      await app.waitFor(`id:${base}`);
      expect(app.shows(`id:${base}-popup`)).toBe(false);
      expect(app.shows(`id:${base}-icon`)).toBe(true);
      expect(app.accessibility(`id:${base}-mark`)?.role).toBe("image");
      expect(app.accessibility(`id:${base}-mark`)?.name).toBe(labels[base]);
      expectReferenceBoxes(app, react);
    });
  }

  test("hover opens the label above the mark after the tooltip delay and leaving closes it", async () => {
    const app = await openState(base);
    await app.waitFor(`id:${base}`);
    await app.hover(`id:${base}`);
    await app.clock?.runFor(299);
    expect(app.shows(`id:${base}-popup`)).toBe(false);
    await app.clock?.runFor(301);
    expect(app.count(`id:${base}-popup`)).toBe(1);
    expect(app.texts()).toContain(labels[base]);
    expectAbove(app, base);

    await app.hover(`id:${base}-frame`);
    await app.clock?.runFor(300);
    expect(app.shows(`id:${base}-popup`)).toBe(false);
  });

  for (const interaction of interactions) {
    test(`plays ${interaction.id}`, async () => {
      const app = await openState(interaction.from);
      for (const step of interaction.steps) {
        if ("waitFor" in step && step.waitFor) {
          await app.clock?.runFor(300);
          await app.waitFor(`id:${step.waitFor}`);
        }
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
      }
      await app.clock?.runFor(300);
      const { id } = rowMarkTooltipState(interaction.from);
      const label = Object.entries(labels).find(([key]) => key === id)?.[1];
      expect(label).toBeDefined();
      if (interaction.id.endsWith("-hover-away")) {
        expect(app.shows(`id:${id}-popup`)).toBe(false);
      } else {
        expect(app.texts()).toContain(label);
        expect(app.texts().filter((text) => text === label).length).toBe(1);
      }
    });
  }

  test("Tab does not open the tooltip: the mark is not a focus stop", async () => {
    const app = await openState(base);
    await app.waitFor(`id:${base}`);
    await app.keyboard.press("tab");
    await app.clock?.runFor(600);
    expect(app.shows(`id:${base}-popup`)).toBe(false);
  });

  test("a long press on a phone opens the label and it closes by itself", async () => {
    const app = await openState(base, { platform: "ios" });
    await app.waitFor(`id:${base}`);
    await app.longPress(`id:${base}`);
    await app.clock?.runFor(50);
    expect(app.texts()).toContain(labels[base]);
    await app.clock?.runFor(1600);
    expect(app.shows(`id:${base}-popup`)).toBe(false);
  });

  test("the label follows the label prop in RTL", async () => {
    const app = await openState("row-mark-tooltip-rtl");
    await app.waitFor("id:row-mark-tooltip-rtl");
    await app.hover("id:row-mark-tooltip-rtl");
    await app.clock?.runFor(600);
    expect(app.texts()).toContain(labels["row-mark-tooltip-rtl"]);
    expectAbove(app, "row-mark-tooltip-rtl");
  });
});
