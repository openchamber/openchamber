import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { gitignoredToggleButtonStates } from "../../src/ui/gitignored-toggle-button.states";
import interactions from "../../units/gitignored-toggle-button/interactions.json";
import reactDark from "../../units/gitignored-toggle-button/react.dark.layout.json";
import reactLight from "../../units/gitignored-toggle-button/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "gitignored-toggle-button";
const states = gitignoredToggleButtonStates;
const base = states[0].id;
const english = "Show gitignored files";
const arabic = "إظهار الملفات المتجاهلة في gitignore";
const labelFor = (id: string) => states.find((state) => state.id === id)?.locale === "ar" ? arabic : english;

describe("GitignoredToggleButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the default button and its states keep React's height and off fill, ${scheme}`, async () => {
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === base);
      if (!expected) throw new Error(`Missing ${base} in the ${scheme} reference`);
      for (const { id, props } of states) {
        if (props.className) continue;
        const app = await openUnit(unit, { colorScheme: scheme }, { state: id });
        const button = `id:${id}`;
        await app.waitFor(button);
        expectReactBox({ id, height: app.layout(button)?.height }, { id, height: expected.bounds.height });
        const fill = app.viewStyle(button)?.backgroundColor ?? null;
        if (props.showGitignored) {
          expect(fill).not.toBe(expected.background);
        } else {
          expectReactBox({ id, fill }, { id, fill: expected.background });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  for (const { id, props } of states) {
    test(`${id} is a named toggle button with the initial preference`, async () => {
      const app = await openUnit(unit, {}, { state: id });
      await app.waitFor(`id:${id}`);
      expect(app.accessibility(`id:${id}`)).toMatchObject({
        role: "button",
        label: labelFor(id),
        disabled: false,
        pressed: String(props.showGitignored),
      });
    });
  }

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit(unit, { clock: {} }, { state: interaction.from });
      const button = `id:${interaction.from}`;
      const tooltip = `text:${labelFor(interaction.from)}`;
      await app.waitFor(button);
      const before = app.accessibility(button)?.pressed;
      expect(app.shows(tooltip)).toBe(false);

      let openedTooltip = false;
      for (const step of interaction.steps) {
        if ("press" in step) await app.press(`id:${step.press}`);
        if ("key" in step) await app.keyboard.press(step.key.toLowerCase());
        if ("hover" in step) {
          openedTooltip = true;
          await app.hover(`id:${step.hover}`);
          await app.waitFor(tooltip);
        }
      }

      expect(app.accessibility(button)?.pressed).toBe(openedTooltip ? before : String(before === "false"));
      expect(probeCount(app, `${interaction.from}:change`)).toBe(openedTooltip ? 0 : 1);
      if (openedTooltip) {
        await app.hover(`id:${interaction.from}-frame`);
        await app.waitUntil(() => !app.shows(tooltip));
      }
    });
  }

  test("defaults to hiding ignored files and toggles locally when the host does not supply a preference", async () => {
    const app = await openUnit(unit, {}, { uncontrolled: "true" });
    const button = `id:${base}`;
    expect(app.accessibility(button)?.pressed).toBe("false");
    await app.press(button);
    expect(app.accessibility(button)?.pressed).toBe("true");
    await app.press(button);
    expect(app.accessibility(button)?.pressed).toBe("false");
    expect(probeCount(app, `${base}:change`)).toBe(2);
  });

  test("cannot change the preference from a disabled toolbar", async () => {
    const app = await openUnit(unit, {}, { disabled: "true" });
    const button = `id:${base}`;
    await expect(app.press(button)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(app.accessibility(button)?.pressed).toBe("false");
    expect(probeCount(app, `${base}:change`)).toBe(0);
  });
});
