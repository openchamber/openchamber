import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { PREVIEW_REFRESH_DURATION, previewRefreshButtonStates } from "../../src/ui/preview-refresh-button.states";
import interactions from "../../units/preview-refresh-button/interactions.json";
import reactDark from "../../units/preview-refresh-button/react.dark.layout.json";
import reactLight from "../../units/preview-refresh-button/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "preview-refresh-button";
const BASE = `${UNIT}-base`;
const NARROW = `${UNIT}-narrow`;
const LABEL = "Aktualisieren";
const KEYS = { Tab: "tab", Enter: "return" };

async function openFixture(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit(UNIT, { colorScheme, clock: {} });
  await app.waitFor(`id:${BASE}`);
  return app;
}

describe("PreviewRefreshButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openFixture(scheme);
      for (const { id: buttonID } of previewRefreshButtonStates) {
        for (const id of [buttonID, `${buttonID}-trigger`, `${buttonID}-frame`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
          expect(expected).toBeDefined();
          expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
            id, height: expected?.bounds.height, fill: expected?.background,
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openFixture();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("names each icon-only control in the current language", async () => {
    const app = await openFixture();
    for (const { id } of previewRefreshButtonStates) {
      expect(app.accessibility(`id:${id}`)).toMatchObject({ role: "button", name: LABEL });
      expect(app.enabled(`id:${id}`)).toBe(true);
    }
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openFixture();
      const selector = `id:${interaction.from}`;
      const restFill = app.viewStyle(selector)?.backgroundColor;
      for (const step of interaction.steps) {
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        else if ("press" in step) await app.press(`id:${step.press}`);
        else if ("key" in step && (step.key === "Tab" || step.key === "Enter")) await app.keyboard.press(KEYS[step.key]);
      }

      const count = () => probeCount(app, `${interaction.from}:onRefresh`);
      if (interaction.id === `${UNIT}-hover`) {
        const tooltip = `id:${NARROW}-tooltip`;
        expect(app.texts()).toContain(LABEL);
        expect(app.layout(tooltip)?.y).toBe((app.layout(selector)?.y ?? 0) + 30);
        expect(count()).toBe(0);
        await app.hover(`id:${NARROW}-frame`);
        await app.waitFor(tooltip, { state: "gone" });
      } else if (interaction.id === `${UNIT}-focused`) {
        expect(app.viewStyle(selector)?.backgroundColor).not.toBe(restFill);
        expect(count()).toBe(0);
        await app.keyboard.press("escape");
        await app.waitFor(`id:${BASE}-tooltip`, { state: "gone" });
      } else {
        expect(count()).toBe(1);
        expect(app.accessibility(selector)?.disabled).toBe(true);
        await expect(app.press(selector)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
        expect(count()).toBe(1);
        await app.clock?.runFor(PREVIEW_REFRESH_DURATION);
        expect(app.enabled(selector)).toBe(true);
        await app.press(selector);
        expect(count()).toBe(2);
      }
    });
  }

  test("Space refreshes once and a failed request restores the button", async () => {
    const app = await openFixture();
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(probeCount(app, `${BASE}:onRefresh`)).toBe(0);
    expect(probeCount(app, `${NARROW}:onRefresh`)).toBe(1);
    expect(app.enabled(`id:${NARROW}`)).toBe(false);
    await app.clock?.runFor(PREVIEW_REFRESH_DURATION);
    expect(app.enabled(`id:${NARROW}`)).toBe(true);
  });
});
