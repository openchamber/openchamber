import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { settingsStackedPanelsStates } from "../../src/ui/settings-stacked-panels.states";
import interactions from "../../units/settings-stacked-panels/interactions.json";
import reactDark from "../../units/settings-stacked-panels/react.dark.layout.json";
import reactLight from "../../units/settings-stacked-panels/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "settings-stacked-panels";
const focus = `${unit}-focus`;
const selector = (part: string) => `id:${focus}-${part}`;

async function play(app: App, id: string) {
  const scenario = interactions.find((item) => item.id === `${unit}-${id}`);
  if (!scenario) throw new Error(`Missing interaction: ${id}`);
  for (const step of scenario.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("type" in step && step.type) await app.type(`id:${step.type}`, step.text);
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    else if ("key" in step) await app.keyboard.press(step.key.toLowerCase());
  }
}

describe("SettingsStackedPanels", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of settingsStackedPanelsStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React layout: ${id}`);
        // A React box without area paints nothing, and the test engine keeps no layout for one.
        if (expected.bounds.width === 0 || expected.bounds.height === 0) {
          expect({ id, drawn: app.layout(`id:${id}`) }).toEqual({ id, drawn: null });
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

  test("only the selected panel can be used or read; a missing key leaves the space reserved", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility(selector("show-pairing"))).toMatchObject({ role: "button", name: "Pairing link" });
    expect(app.accessibility(selector("show-password"))).toMatchObject({ role: "button", name: "Address" });
    expect(app.accessibility(selector("pairing-field"))).toMatchObject({ role: "textbox", name: "Pairing link", disabled: false });
    expect(app.accessibility(selector("pairing-add"))).toMatchObject({ role: "button", name: "Add", disabled: false });
    expect(app.accessibility(`id:${focus} >> label:UI password, if it has one`)).toBeNull();
    expect(app.shows(`id:${unit}-missing >> label:Pairing link`)).toBe(false);
    expect(app.shows(`id:${unit}-missing >> label:UI password, if it has one`)).toBe(false);
    expect(app.layout(`id:${unit}-missing`)?.height).toBe(app.layout(`id:${unit}-base`)?.height);
    expect(app.layout(`id:${unit}-empty`)?.height ?? 0).toBe(0);
    expect(probeCount(app, `${unit}-base-pairing-focus`)).toBe(0);

    const height = app.layout(`id:${focus}`)?.height;
    await play(app, "shows-password");
    expect(app.layout(`id:${focus}`)?.height).toBe(height);
    expect(app.accessibility(`id:${focus} >> label:Pairing link`)).toBeNull();
    expect(app.accessibility(selector("address-field"))).toMatchObject({ role: "textbox", name: "Address", disabled: true });
    expect(app.accessibility(selector("password-field"))).toMatchObject({ role: "textbox", name: "UI password, if it has one", disabled: false });
    expect(app.accessibility(selector("password-add"))).toMatchObject({ role: "button", name: "Add", disabled: true });
    await expect(app.press(selector("password-add"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${focus}-password-add`)).toBe(0);
    expect(probeCount(app, `${focus}-pairing-add`)).toBe(0);
    expect(probeCount(app, `${focus}-show-password`)).toBe(1);
    expect(probeCount(app, `${focus}-password-focus`)).toBe(1);
  });

  test("returning to a panel keeps its draft and focuses its field again", async () => {
    const app = await openUnit(unit);
    expect(probeCount(app, `${focus}-pairing-focus`)).toBe(1);
    await play(app, "restored-pairing");
    expect(app.value(selector("pairing-field"))).toBe("workshop-link");
    expect(probeCount(app, `${focus}-show-pairing`)).toBe(1);
    expect(probeCount(app, `${focus}-show-password`)).toBe(1);
    expect(probeCount(app, `${focus}-pairing-focus`)).toBe(2);
  });

  test("Tab from the focused field reaches the active panel's action; Enter presses it once", async () => {
    const app = await openUnit(unit);
    await play(app, "keyboard-add");
    expect(probeCount(app, `${focus}-pairing-add`)).toBe(1);
    expect(probeCount(app, `${focus}-password-add`)).toBe(0);
  });
});
