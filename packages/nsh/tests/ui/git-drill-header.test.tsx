import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { gitDrillHeaderStates } from "../../src/ui/git-drill-header.states";
import interactions from "../../units/git-drill-header/interactions.json";
import reactDark from "../../units/git-drill-header/react.dark.layout.json";
import reactLight from "../../units/git-drill-header/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const focused = "git-drill-header-focus";
const base = "git-drill-header-base";
const enabledAction = "git-drill-header-action";
const disabledAction = "git-drill-header-disabled-action";

describe("GitDrillHeader", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("git-drill-header", { colorScheme: scheme });
      await app.waitFor(`id:${base}`);
      for (const { id } of gitDrillHeaderStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("git-drill-header");
    await app.waitFor(`id:${focused}-back-tooltip`);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the back buttons and slotted actions have accessible names and roles", async () => {
    const app = await openUnit("git-drill-header");
    await app.waitFor(`id:${base}`);
    for (const { id, action } of gitDrillHeaderStates) {
      expect(app.accessibility(`id:${id}-back`)).toMatchObject({
        role: "button", name: "Retour aux commits", disabled: false,
      });
      if (action) {
        expect(app.accessibility(`id:${id}-action`)).toMatchObject({
          role: "button", name: "Rafraîchir", disabled: action === "disabled",
        });
      }
    }
    expect(app.count("id:git-drill-header-empty-title")).toBe(0);
    expect(app.count(`id:${base}-action`)).toBe(0);
  });

  test("the caller's disabled action does not run", async () => {
    const app = await openUnit("git-drill-header");
    await app.waitFor(`id:${base}`);
    await expect(app.press(`id:${disabledAction}-action`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${disabledAction}:refresh`)).toBe(0);
  });

  test("a touch hold shows the back label without going back", async () => {
    const app = await openUnit("git-drill-header", { platform: "ios", clock: {} });
    const tooltip = `id:${base}-back-tooltip`;
    await app.waitFor(`id:${base}-back`);
    await app.longPress(`id:${base}-back`);
    await app.waitFor(tooltip);
    expect(probeCount(app, `${base}:onBack`)).toBe(0);
    await app.waitUntil(() => !app.shows(tooltip));
    await app.press(`id:${base}-back`);
    expect(probeCount(app, `${base}:onBack`)).toBe(1);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit("git-drill-header");
      await app.waitFor(`id:${focused}-back-tooltip`);
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }

      expect(probeCount(app, `${focused}:onFocused`)).toBe(1);
      expect(probeCount(app, `${focused}:onBack`)).toBe(interaction.id === "git-drill-header-back-enter" ? 1 : 0);
      const wentBack = interaction.id === "git-drill-header-back-pressed" || interaction.id === "git-drill-header-back-space";
      expect(probeCount(app, `${base}:onBack`)).toBe(wentBack ? 1 : 0);
      const refreshed = interaction.id === "git-drill-header-action-pressed";
      expect(probeCount(app, `${enabledAction}:refresh`)).toBe(refreshed ? 1 : 0);
      expect(app.enabled(`id:${enabledAction}-action`)).toBe(!refreshed);

      const tooltip = `id:${base}-back-tooltip`;
      if (interaction.id === "git-drill-header-hovered" || interaction.id === "git-drill-header-tabbed") {
        expect(app.shows(tooltip)).toBe(true);
        const back = app.layout(`id:${base}-back`);
        expect(app.layout(tooltip)?.y).toBe((back?.y ?? 0) + (back?.height ?? 0) + 6);
      } else {
        await app.waitUntil(() => !app.shows(tooltip));
      }
    });
  }
});
