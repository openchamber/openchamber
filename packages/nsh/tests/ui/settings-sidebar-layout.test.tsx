import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { settingsSidebarLayoutStates } from "../../src/ui/settings-sidebar-layout.states";
import reactDark from "../../units/settings-sidebar-layout/react.dark.layout.json";
import reactLight from "../../units/settings-sidebar-layout/react.light.layout.json";
import interactions from "../../units/settings-sidebar-layout/interactions.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "settings-sidebar-layout";
const scroll = `${unit}-scroll-top`;

describe("SettingsSidebarLayout", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of settingsSidebarLayoutStates) {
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
    const app = await openUnit(unit);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("only the body scrolls, and the fades follow the available content", async () => {
    const app = await openUnit(unit);
    const header = app.layout(`id:${scroll}-next`);
    const footer = app.layout(`id:${scroll}-end`);
    const fades = (id: string) => ({
      top: app.count(`id:${id}-top-shadow`),
      bottom: app.count(`id:${id}-bottom-shadow`),
    });

    expect(fades(`${unit}-base`)).toEqual({ top: 0, bottom: 0 });
    expect(fades(`${unit}-empty`)).toEqual({ top: 0, bottom: 0 });
    expect(fades(scroll)).toEqual({ top: 0, bottom: 1 });
    expect(app.layout(`id:${scroll}-bottom-shadow`)?.height).toBe(24);
    await app.scroll(`id:${scroll}-scroll`, 56);
    await app.waitUntil(() => fades(scroll).top === 1);
    expect(fades(scroll)).toEqual({ top: 1, bottom: 1 });
    expect(app.layout(`id:${scroll}-top-shadow`)?.height).toBe(16);

    await app.scroll(`id:${scroll}-scroll`, 400);
    await app.waitUntil(() => fades(scroll).bottom === 0);
    expect(fades(scroll)).toEqual({ top: 1, bottom: 0 });
    expect(app.layout(`id:${scroll}-next`)).toEqual(header);
    expect(app.layout(`id:${scroll}-end`)).toEqual(footer);

    await app.scroll(`id:${scroll}-scroll`, -400);
    await app.waitUntil(() => fades(scroll).top === 0);
    expect(fades(scroll)).toEqual({ top: 0, bottom: 1 });
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit(unit);
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if (step.waitFor) await app.waitUntil(() => app.count(`id:${step.waitFor}`) === 1);
      }
      const end = interaction.id.endsWith("-end-press");
      expect(probeCount(app, `${interaction.from}-next`)).toBe(end ? 0 : 1);
      expect(probeCount(app, `${interaction.from}-end`)).toBe(end ? 1 : 0);
      await app.waitUntil(() => app.count(`id:${interaction.from}-bottom-shadow`) === (end ? 0 : 1));
    });
  }

  test("slot controls keep their role, label and disabled state", async () => {
    const app = await openUnit(unit);
    for (const { id, slots } of settingsSidebarLayoutStates) {
      if (!slots) continue;
      const end = app.accessibility(`id:${id}-end`);
      expect(end?.role).toBe("button");
      expect(end?.name).toBe("Scroll to bottom");
      expect(end?.disabled ?? false).toBe(slots === "disabled");
      if (slots === "controls") {
        const next = app.accessibility(`id:${id}-next`);
        expect(next?.role).toBe("button");
        expect(next?.name).toBe("Next");
      }
    }
    await expect(app.press(`id:${unit}-empty-end`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${unit}-empty-end`)).toBe(0);
  });
});
