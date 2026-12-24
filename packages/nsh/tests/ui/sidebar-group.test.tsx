import { describe, expect, test } from "nsh/test";

import { sidebarGroupStates } from "../../src/ui/sidebar-group.states";
import interactions from "../../units/sidebar-group/interactions.json";
import reactDark from "../../units/sidebar-group/react.dark.layout.json";
import reactLight from "../../units/sidebar-group/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts, inCapitals } from "../helpers/react-text";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";

describe("SidebarGroup", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's height and fill (${scheme})`, async () => {
      const app = await openUnit("sidebar-group", { colorScheme: scheme });
      expectHeightsAndFills(app, react);
    });

    test(`the trigger takes React's hover fill (${scheme})`, async () => {
      const app = await openUnit("sidebar-group", { colorScheme: scheme });
      await expectHoverFill(app, react, "sidebar-group-closed-trigger");
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("sidebar-group");
    expectReactTexts(app, inCapitals(reactLight.nodes, sidebarGroupStates.filter(({ direction }) => direction === "ltr").map(({ label }) => label)));
  });

  test("disclosures expose their names, counts, and expanded states", async () => {
    const app = await openUnit("sidebar-group");
    for (const { id, label, defaultExpanded = true, rows } of sidebarGroupStates) {
      expect(app.accessibility(`id:${id}-trigger`)).toMatchObject({
        role: "button", name: `${label} ${rows.length}`, expanded: defaultExpanded,
      });
      for (const [index, row] of rows.entries()) {
        const selector = `id:${id}-row-${index}`;
        if (!defaultExpanded) {
          expect(app.shows(selector)).toBe(false);
          continue;
        }
        expect(app.accessibility(selector)).toMatchObject({ role: "button", name: row.label });
        expect(app.enabled(selector)).toBe(!row.disabled);
      }
    }
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit("sidebar-group");
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      const trigger = `id:${from}-trigger`;
      const expanded = id === "sidebar-group-pressed-open" || id === "sidebar-group-enter-open";
      expect(app.accessibility(trigger)?.expanded).toBe(expanded);
      expect(app.shows(`id:${from}-row-0`)).toBe(expanded);
      if (id === "sidebar-group-hovered" || id === "sidebar-group-keyboard-focused") {
        expect(app.viewStyle(trigger)?.backgroundColor).toBeTruthy();
      }
    });
  }

  test("a child press fires once, a disabled child does nothing, and collapsing preserves a child's state", async () => {
    const app = await openUnit("sidebar-group");
    const child = "sidebar-group-open-row-0";
    const disabled = "sidebar-group-open-row-1";
    const trigger = "id:sidebar-group-open-trigger";

    await expect(app.press(`id:${disabled}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, disabled)).toBe(0);
    await app.press(`id:${child}`);
    await app.waitUntil(() => probeCount(app, child) === 1);
    expect(app.accessibility(trigger)?.expanded).toBe(true);
    expect(app.accessibility(`id:${child}`)?.name).toBe("Files indexed");

    await app.press(trigger);
    expect(app.shows(`id:${child}`)).toBe(false);
    await app.press(trigger);
    expect(app.accessibility(`id:${child}`)?.name).toBe("Files indexed");
    expect(probeCount(app, child)).toBe(1);
  });

  test("stored expansion overrides the default and a toggle writes it back under the group key", async () => {
    const key = "opencode:sidebar-group:sidebar-group-closed:Review";
    const app = await openUnit("sidebar-group", { storage: { [key]: "true" } });
    expect(app.shows("id:sidebar-group-closed-row-0")).toBe(true);
    await app.press("id:sidebar-group-closed-trigger");
    expect(app.shows("id:sidebar-group-closed-row-0")).toBe(false);
    await app.waitUntil(() => app.storage()[key] === "false");
    expect(app.shows("id:sidebar-group-open-row-0")).toBe(true);
  });
});
