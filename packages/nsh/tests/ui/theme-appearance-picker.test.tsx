import { expectReactBox } from "../helpers/react-box";
import { expectReactTexts } from "../helpers/react-text";
import { describe, expect, test } from "nsh/test";

import { themeAppearancePickerStates } from "../../src/ui/theme-appearance-picker.states";
import reactDark from "../../units/theme-appearance-picker/react.dark.layout.json";
import reactLight from "../../units/theme-appearance-picker/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "theme-appearance-picker";
const target = (state: string, part: string) => `id:${unit}-${state}-${part}`;
const imported = "fixture-import";

describe("ThemeAppearancePicker", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("theme-appearance-picker", { colorScheme: scheme });
      for (const { id } of themeAppearancePickerStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(expected).toBeDefined();
        if (!expected) throw new Error(`The React fixture did not render ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("theme-appearance-picker");
    expectReactTexts(app, reactLight.nodes);
  });

  test("mode radios display their names and activate once", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility(target("system", "modes"))?.role).toBe("radiogroup");
    for (const mode of ["System", "Light", "Dark"]) {
      const option = app.accessibility(target("system", `mode-${mode.toLowerCase()}`));
      expect({ role: option?.role, label: option?.label }).toEqual({ role: "radio", label: mode });
    }
    await app.press(target("system", "mode-dark"));
    expect(app.accessibility(target("system", "mode-dark"))?.checked).toBe("true");
    expect(probeCount(app, `${unit}-system:mode:dark`)).toBe(1);
    expect(app.accessibility(target("system", "list-listbox"))?.label).toBe("Dark theme");
  });

  test("ArrowDown moves to Light and Enter activates the focused radio", async () => {
    const app = await openUnit(unit, { platform: "linux" });
    await app.keyboard.press("tab");
    await app.keyboard.press("down");
    await app.waitUntil(() => probeCount(app, `${unit}-system:mode:light`) === 1);
    await app.keyboard.press("enter");
    expect(probeCount(app, `${unit}-system:mode:light`)).toBe(2);
  });

  test("the theme tab switches variants and an option sets only that variant's preference", async () => {
    const app = await openUnit(unit);
    await app.press(target("system", "tab-dark"));
    expect(app.accessibility(target("system", "list-listbox"))?.label).toBe("Dark theme");
    await app.press(target("system", "list-option-openchamber-dark"));
    expect(probeCount(app, `${unit}-system:dark:openchamber-dark`)).toBe(1);
    expect(probeCount(app, `${unit}-system:mode:dark`)).toBe(0);
  });

  test("search narrows the rows, announces a miss, and restores the list when cleared", async () => {
    const app = await openUnit(unit);
    const search = `${target("system", "search-input")} >> label:Search themes`;
    expect(app.accessibility(search)?.label).toBe("Search themes");
    await app.type(search, "Flex");
    expect(app.count(target("system", "list-option-openchamber-light"))).toBe(0);
    expect(app.accessibility(target("system", "list-option-flexoki-light"))?.role).toBe("option");
    await app.type(search, " nothing matches");
    await app.waitFor(target("system", "list-empty"));
    expect(app.texts().join("\n")).toContain("Flex nothing matches");
    await app.clear(search);
    expect(app.accessibility(target("system", "list-option-openchamber-light"))?.selected).toBe(true);
  });

  test("export and delete act on the imported theme without selecting it", async () => {
    const app = await openUnit(unit);
    const label = "An imported theme with a long name that truncates in the picker";
    const download = target("imported", `list-export-${imported}`);
    const remove = target("imported", `list-delete-${imported}`);
    expect(app.accessibility(download)?.label).toBe(`Save theme file for ${label}`);
    expect(app.accessibility(remove)?.label).toBe(`Delete imported theme ${label}`);
    await app.press(download);
    await app.press(remove);
    await app.waitUntil(() => app.count(target("imported", `list-option-${imported}`)) === 0);
    expect(probeCount(app, `${unit}-imported:export:${imported}`)).toBe(1);
    expect(probeCount(app, `${unit}-imported:delete:${imported}`)).toBe(1);
    expect(probeCount(app, `${unit}-imported:light:${imported}`)).toBe(0);
  });

  test("pending deletion disables the control until completion", async () => {
    const app = await openUnit(unit);
    const remove = target("deleting", `list-delete-${imported}`);
    await app.press(remove);
    await app.waitUntil(() => !app.enabled(remove));
    expect(app.accessibility(remove)?.disabled).toBe(true);
    expect(probeCount(app, `${unit}-deleting:delete:${imported}`)).toBe(1);
    expect(app.count(target("deleting", `list-option-${imported}`))).toBe(1);
  });

  test("a failed deletion leaves the row available to retry", async () => {
    const app = await openUnit(unit);
    const remove = target("delete-error", `list-delete-${imported}`);
    await app.press(remove);
    await app.waitUntil(() => app.enabled(remove));
    expect(probeCount(app, `${unit}-delete-error:delete:${imported}`)).toBe(1);
    expect(app.count(target("delete-error", `list-option-${imported}`))).toBe(1);
  });

  test("the import action is disabled while custom themes load", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility(target("import-loading", "import-button"))?.disabled).toBe(true);
  });
});
