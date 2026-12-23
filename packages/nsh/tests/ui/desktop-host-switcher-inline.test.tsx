import { describe, expect, test } from "nsh/test";

import {
  desktopHostSwitcherInlineBase as base,
  desktopHostSwitcherInlineDialog as dialog,
  desktopHostSwitcherInlineOpenState as openState,
  desktopHostSwitcherInlineStates as states,
} from "../../src/ui/desktop-host-switcher-inline.states";
import interactions from "../../units/desktop-host-switcher-inline/interactions.json";
import reactDark from "../../units/desktop-host-switcher-inline/react.dark.layout.json";
import reactLight from "../../units/desktop-host-switcher-inline/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";

const UNIT = "desktop-host-switcher-inline";
const LABEL = "Перемкнути машину";

async function openFixture(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit(UNIT, { colorScheme });
  await app.waitFor(`id:${base}`);
  return app;
}

describe("DesktopHostSwitcherInline", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's layout, fill and text in each static state (${scheme})`, async () => {
      const app = await openFixture(scheme);
      for (const { id, props } of states) {
        const frame = `${id}-frame`;
        expect(reference.nodes.some((node: { testID: string }) => node.testID === frame)).toBe(true);
        const expected = reference.nodes.find((node: { testID: string }) => node.testID === id);
        if (!props.isDesktopShell) {
          expect(expected).toBeUndefined();
          expect(app.count(`id:${id}`)).toBe(0);
        } else {
          expect(expected?.text).toBe(LABEL);
          expect(app.count(`id:${id}`)).toBe(1);
          expect(app.accessibility(`id:${id}`)).toMatchObject({ role: "button", name: expected?.text, disabled: false });
        }
        expectHeightsAndFills(app, reference, [frame, id]);
      }
      expect(app.texts().filter((text) => text === LABEL)).toHaveLength(3);
    });

    for (const interaction of interactions) {
      test(`${interaction.id} (${scheme})`, async () => {
        const app = await openFixture(scheme);
        const trigger = `id:${interaction.from}`;
        const popup = `id:${dialog}`;
        const fillsAtRest = app.viewStyle(trigger)?.backgroundColor ?? null;
        expect(app.count(popup)).toBe(0);
        let opens = 0;
        let closes = 0;

        for (const step of interaction.steps) {
          if ("hover" in step) {
            await app.hover(`id:${step.hover}`);
          } else if ("press" in step && step.press !== undefined) {
            await app.press(`id:${step.press}`);
            opens += 1;
          } else if ("key" in step && step.key !== undefined) {
            await app.keyboard.press(step.key === " " ? "space" : step.key.toLowerCase());
            if (step.key === "Enter" || step.key === " ") opens += 1;
            if (step.key === "Escape") {
              await app.waitFor(popup, { state: "gone" });
              closes += 1;
            }
          } else if ("waitFor" in step && step.waitFor !== undefined) {
            await app.waitFor(`id:${step.waitFor}`);
            expect(app.accessibility("role:dialog[Машина]")?.name).toBe("Машина");
          }
        }

        if (opens === 0) {
          const expected = reference.nodes.find((node: { testID: string }) => node.testID === interaction.from);
          const fill = expected?.states?.hover?.background;
          expect(fill).toBeTruthy();
          expect(fill).not.toBe(fillsAtRest);
          expectReactBox({ id: trigger, hover: app.viewStyle(trigger)?.backgroundColor ?? null }, { id: trigger, hover: fill });
          expect(app.count(popup)).toBe(0);
        }
        expect(probeCount(app, `${interaction.from}:true`)).toBe(opens);
        expect(probeCount(app, `${interaction.from}:false`)).toBe(closes);
        expect(app.count(popup)).toBe(opens > closes ? 1 : 0);
      });
    }
  }

  test("the browser recovery frame offers no desktop action", async () => {
    const app = await openFixture();
    const id = `${UNIT}-browser`;
    expect(app.accessibility(`id:${id}`)).toBeNull();
    await expect(app.press(`id:${id}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
    expect(probeCount(app, `${id}:true`)).toBe(0);
    expect(app.count(`id:${dialog}`)).toBe(0);
  });

  test("a controlled open state starts in the dialog and can close", async () => {
    const app = await openUnit(UNIT, {}, { state: openState.id });
    await app.waitFor(`id:${dialog}`);
    expect(probeCount(app, `${base}:true`)).toBe(0);
    await app.keyboard.press("escape");
    await app.waitFor(`id:${dialog}`, { state: "gone" });
    expect(probeCount(app, `${base}:false`)).toBe(1);
  });
});
