import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { guestRowMarksStates, linkMark, panelMark, staticMark } from "../../src/ui/guest-row-marks.states";
import theme from "../../theme/themes/openchamber.theme.json";
import interactions from "../../units/guest-row-marks/interactions.json";
import reactDark from "../../units/guest-row-marks/react.dark.layout.json";
import reactLight from "../../units/guest-row-marks/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectReferenceBoxes } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

const unit = "guest-row-marks";
const actions = `${unit}-actions`;
const passive = `${unit}-static`;
const panel = `${actions}-ci`;
const link = `${actions}-deploy`;
const decorative = `${passive}-review`;
const id = (testID: string) => `id:${testID}`;
const label = (mark: typeof panelMark | typeof linkMark | typeof staticMark) => `${mark.guestName} : ${mark.text}`;
const countOpens = (app: App, mark: typeof panelMark | typeof linkMark | typeof staticMark) =>
  probeCount(app, `open:${JSON.stringify(mark)}`);

type MarkReference = Omit<ReferenceDump, "nodes"> & {
  nodes: Array<ReferenceDump["nodes"][number] & { text?: string | null }>;
};

async function play(app: App, name: string) {
  const interaction = interactions.find(({ id }) => id === name);
  if (!interaction) throw new Error(`Missing guest mark interaction: ${name}`);
  await app.waitFor(id(interaction.from));
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(id(step.press));
    else if ("hover" in step && step.hover) await app.hover(id(step.hover));
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    else if ("waitFor" in step && step.waitFor) await app.waitFor(id(step.waitFor));
  }
}

describe("Guest row marks", () => {
  const references: ReadonlyArray<readonly ["light" | "dark", MarkReference]> = [["light", reactLight], ["dark", reactDark]];
  for (const [scheme, reference] of references) {
    test(`matches React's state heights, fills and line labels in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme, platform: "linux" });
      await app.waitFor(id(actions));
      for (const state of guestRowMarksStates) {
        expect(reference.nodes.some((node) => node.testID === state.id)).toBe(true);
        if (state.kind === "lines") {
          for (const mark of state.marks) {
            const row = `${state.id}-${mark.guestId}`;
            const node = reference.nodes.find((node) => node.testID === row);
            expect(node?.text).toBeTruthy();
            expect(app.texts()).toContain(node?.text);
          }
        } else if (state.kind === "icon") {
          expect(reference.nodes.some((node) => node.testID === `${state.id}-icon`)).toBe(true);
        } else {
          for (const mark of state.marks.slice(0, 2)) {
            expect(reference.nodes.some((node) => node.testID === `${state.id}-${mark.guestId}`)).toBe(true);
          }
        }
      }
      expectReferenceBoxes(app, reference);
    });
  }

  test("keeps compact marks in caller order, includes every detail line, and names only the actionable marks as buttons", async () => {
    const app = await openUnit(unit, { platform: "linux" });
    await app.waitFor(id(actions));
    expect(app.accessibility(id(panel))).toMatchObject({ role: "button", name: label(panelMark) });
    expect(app.accessibility(id(link))).toMatchObject({ role: "button", name: label(linkMark) });
    expect(app.accessibility(id(decorative))).toMatchObject({ role: "image", name: label(staticMark) });
    expect(app.layout(id(panel))!.x).toBeLessThan(app.layout(id(link))!.x);
    expect(app.count(id(`${actions}-review`))).toBe(0);
    expect(app.texts().filter((text) => text.includes("+1"))).toEqual([]);
    expect([panelMark, linkMark, staticMark].map(label).every((text) => app.texts().includes(text))).toBe(true);
    expect(app.texts().slice(0, 3)).toEqual([panelMark, linkMark, staticMark].map(label));

    await play(app, "press-static");
    expect(countOpens(app, staticMark)).toBe(0);
    expect(app.count(id(`${passive}-opened-review`))).toBe(0);
  });

  for (const [scenario, mark, other] of [
    ["press-panel", panelMark, linkMark],
    ["press-link", linkMark, panelMark],
    ["keyboard-panel", panelMark, linkMark],
    ["keyboard-link", linkMark, panelMark],
  ] as const) {
    test(`${scenario} opens exactly the supplied mark once, without activating the parent row`, async () => {
      const app = await openUnit(unit, { platform: "linux", clock: {} });
      await play(app, scenario);
      expect(countOpens(app, mark)).toBe(1);
      expect(countOpens(app, other)).toBe(0);
      expect(probeCount(app, `${actions}-parent`)).toBe(0);
    });
  }

  for (const [scenario, trigger, mark] of [
    ["hover-action", panel, panelMark],
    ["hover-static", decorative, staticMark],
    ["keyboard-focus", panel, panelMark],
  ] as const) {
    test(`${scenario} shows the named mark's tooltip 6 points above the trigger`, async () => {
      const app = await openUnit(unit, { platform: "linux", clock: {} });
      await app.waitFor(id(actions));
      const popup = id(`${trigger}-tooltip`);
      const resting = reactLight.nodes.find((node: { testID: string | null }) => node.testID === trigger);
      if (!resting) throw new Error(`Missing React layout for ${trigger}`);
      expect(app.count(popup)).toBe(0);
      await play(app, scenario);
      expect(app.texts()).toContain(label(mark));
      const tip = app.layout(popup)!;
      expect(app.layout(id(trigger))!.y - tip.y - tip.height).toBe(6);
      if (scenario === "keyboard-focus") {
        // React gives a button with keyboard focus the hover fill (:focus-visible in design-system.css).
        expectReactBox({ id: trigger, fill: app.viewStyle(id(trigger))?.backgroundColor ?? null }, {
          id: trigger, fill: theme.cssVars.light["interactive-hover"],
        });
        await app.keyboard.press("tab");
        await app.waitFor(id(`${link}-tooltip`));
      } else {
        expectReactBox({ id: trigger, hover: app.viewStyle(id(trigger))?.backgroundColor ?? null }, {
          id: trigger, hover: resting.states.hover.background,
        });
        await app.hover(id(`${unit}-all-lines`));
      }
      await app.waitUntil(() => !app.shows(popup));
      expectReactBox({ id: trigger, fill: app.viewStyle(id(trigger))?.backgroundColor ?? null }, { id: trigger, fill: resting.background });
      expect(countOpens(app, mark)).toBe(0);
    });
  }

  test("a phone's long press shows the mark label without opening its panel", async () => {
    const app = await openUnit(unit, { platform: "ios", width: 390, clock: {} });
    await app.waitFor(id(actions));
    await app.longPress(id(panel));
    const popup = id(`${panel}-tooltip`);
    await app.waitFor(popup);
    expect(app.texts()).toContain(label(panelMark));
    expect(countOpens(app, panelMark)).toBe(0);
    await app.waitUntil(() => !app.shows(popup));
    await app.press(id(panel));
    expect(countOpens(app, panelMark)).toBe(1);
  });
});
