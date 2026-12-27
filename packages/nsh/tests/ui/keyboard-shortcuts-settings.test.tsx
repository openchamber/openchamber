import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { keyboardShortcutsSettingsStates } from "../../src/ui/keyboard-shortcuts-settings.states";
import reactDark from "../../units/keyboard-shortcuts-settings/react.dark.layout.json";
import reactLight from "../../units/keyboard-shortcuts-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const states = [...keyboardShortcutsSettingsStates];
const ID = "keyboard-shortcuts-settings";
const SEARCH = `id:${ID}-search >> label:Search`;

/** The test host gives a view its key presses only as Linux. */
const openRecorder = () => openUnit("keyboard-shortcuts-settings", { platform: "linux" });

const bindingText = (app: Awaited<ReturnType<typeof openUnit>>, action: string) => app.accessibility(`id:${ID}-binding-${action}`)?.name ?? "";

describe("KeyboardShortcutsSettings", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("keyboard-shortcuts-settings", { colorScheme: scheme });
      for (const { id } of states) {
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
    const app = await openUnit("keyboard-shortcuts-settings");
    expectReactTexts(app, reactLight.nodes);
  });

  test("lists the five categories with each action's binding, overrides first-class", async () => {
    const app = await openUnit("keyboard-shortcuts-settings");
    for (const category of ["session", "models", "panels", "navigation", "application"]) {
      expect(app.shows(`id:${ID}-category-${category}`)).toBe(true);
    }
    expect(app.texts()).toContain("Ctrl + Shift + K");
    expect(app.texts()).toContain("Ctrl + K, T");
    expect(app.shows(`id:${ID}-row-open_overview`)).toBe(false);
    expect(app.shows(`id:${ID}-row-new_window`)).toBe(false);
    expect(app.shows(`id:${ID}-reset-new_chat`)).toBe(true);
    expect(app.shows(`id:${ID}-clear-new_chat`)).toBe(false);
    expect(app.shows(`id:${ID}-reset-toggle_terminal`)).toBe(true);
  });

  test("a prefix-style action shows its suffix", async () => {
    const app = await openUnit("keyboard-shortcuts-settings");
    expect(bindingText(app, "switch_session_tab")).toMatch(/^Ctrl.+/);
    expect(bindingText(app, "switch_session_tab")).not.toBe("Ctrl");
  });

  test("text search matches labels and bindings, never the unassigned marker", async () => {
    const app = await openUnit("keyboard-shortcuts-settings");
    await app.type(SEARCH, "terminal");
    await app.waitFor(`id:${ID}-clear-search`);
    expect(app.shows(`id:${ID}-row-toggle_terminal`)).toBe(true);
    expect(app.shows(`id:${ID}-row-new_chat`)).toBe(false);
    await app.press(`id:${ID}-clear-search`);
    await app.type(SEARCH, "unassigned");
    await app.waitFor(`id:${ID}-no-matches`);
    expect(app.texts()).toContain("Nothing matches “unassigned”.");
  });

  test("clearing an assigned action saves it unassigned, and Reset brings its default back", async () => {
    const app = await openUnit("keyboard-shortcuts-settings");
    expect(app.enabled(`id:${ID}-clear-focus_input`)).toBe(true);
    await app.press(`id:${ID}-clear-focus_input`);
    await app.waitFor(`id:${ID}-reset-focus_input`);
    expect(bindingText(app, "focus_input")).toBe("Unassigned");
    expect(probeCount(app, "persist:new_chat=mod+shift+k,toggle_terminal=__unassigned__,focus_input=__unassigned__")).toBe(1);
    await app.press(`id:${ID}-reset-focus_input`);
    await app.waitFor(`id:${ID}-clear-focus_input`);
    expect(bindingText(app, "focus_input")).toBe("Ctrl + I");
  });

  test("an unassigned action without an override has nothing to clear", async () => {
    const app = await openUnit("keyboard-shortcuts-settings");
    expect(app.enabled(`id:${ID}-clear-reload_ui`)).toBe(false);
    await expect(app.press(`id:${ID}-clear-reload_ui`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  });

  test("Find by key records into the filter and suspends shortcuts while it records", async () => {
    const app = await openUnit("keyboard-shortcuts-settings");
    expect(app.accessibility(`id:${ID}-find-by-key`)).toMatchObject({ role: "button", name: "Find by key", pressed: "false" });
    await app.press(`id:${ID}-find-by-key`);
    await app.waitFor(`id:${ID}-recording`);
    expect(app.accessibility(`id:${ID}-find-by-key`)?.pressed).toBe("true");
    await app.waitUntil(() => probeCount(app, "suspend") === 1);
    await app.press(`id:${ID}-find-by-key`);
    expect(app.shows(`id:${ID}-recording`)).toBe(false);
    await app.waitUntil(() => probeCount(app, "resume") === 1);
  });

  test("Reset all asks first and removes every override once confirmed", async () => {
    const app = await openUnit("keyboard-shortcuts-settings");
    await app.press(`id:${ID}-reset-all`);
    await app.waitFor(`id:${ID}-reset-all-confirm-popup`);
    await app.press(`id:${ID}-reset-all-confirm-action`);
    await app.waitFor(`id:${ID}-reset-all`, { state: "gone" });
    expect(probeCount(app, "persist:")).toBe(1);
    expect(app.texts()).toContain("Ctrl + N");
  });
  test("a recorded key filters the list to the actions bound to it, and Clear empties the filter", async () => {
    const app = await openRecorder();
    await app.press(`id:${ID}-find-by-key`);
    await app.waitFor(`id:${ID}-recording`);
    await app.keyboard.press("ctrl+shift+k");
    await app.waitFor(`id:${ID}-key-filter`);
    expect(app.texts().filter((text) => text === "Ctrl + Shift + K").length).toBe(2);
    expect(app.shows(`id:${ID}-row-new_chat`)).toBe(true);
    expect(app.shows(`id:${ID}-row-focus_input`)).toBe(false);
    await app.press(`id:${ID}-clear-search`);
    await app.waitFor(`id:${ID}-key-filter`, { state: "gone" });
    expect(app.shows(`id:${ID}-row-focus_input`)).toBe(true);
  });

  test("Escape while recording empties the recorded filter and keeps recording", async () => {
    const app = await openRecorder();
    await app.press(`id:${ID}-find-by-key`);
    await app.keyboard.press("ctrl+shift+k");
    await app.waitFor(`id:${ID}-key-filter`);
    await app.keyboard.press("escape");
    await app.waitFor(`id:${ID}-key-filter`, { state: "gone" });
    expect(app.shows(`id:${ID}-recording`)).toBe(true);
  });

  test("the search field takes the keys again once recording stops, and after Clear", async () => {
    const app = await openRecorder();
    await app.press(`id:${ID}-find-by-key`);
    await app.keyboard.press("ctrl+shift+k");
    await app.waitFor(`id:${ID}-key-filter`);
    await app.press(`id:${ID}-find-by-key`);
    await app.waitFor(`id:${ID}-recording`, { state: "gone" });
    expect(app.shows(`id:${ID}-key-filter`)).toBe(false);
    for (let round = 0; round < 2; round += 1) {
      await app.keyboard.press("z");
      await app.waitFor(`id:${ID}-clear-search`);
      expect(app.shows(`id:${ID}-row-new_chat`)).toBe(false);
      await app.press(`id:${ID}-clear-search`);
      await app.waitFor(`id:${ID}-row-new_chat`);
    }
  });

  test("Escape in the search field clears a typed query", async () => {
    const app = await openUnit("keyboard-shortcuts-settings");
    await app.type(SEARCH, "terminal");
    await app.waitFor(`id:${ID}-clear-search`);
    await app.keyboard.press("escape");
    await app.waitFor(`id:${ID}-clear-search`, { state: "gone" });
    expect(app.shows(`id:${ID}-row-new_chat`)).toBe(true);
  });

  test("Edit opens the recorder for that action", async () => {
    const app = await openUnit("keyboard-shortcuts-settings");
    expect(app.accessibility(`id:${ID}-edit-new_chat`)?.role).toBe("button");
    await app.press(`id:${ID}-edit-new_chat`);
    await app.waitUntil(() => app.count("role:dialog") > 0);
    expect(app.accessibility("role:dialog")?.name).toBe(
      `Edit ${t("settings.openchamber.keyboardShortcuts.action.new_chat.label")}`,
    );
  });
});
