import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { searchInMenuScopes, searchInMenuStates } from "../../src/ui/search-in-menu.states";
import interactions from "../../units/search-in-menu/interactions.json";
import reactDark from "../../units/search-in-menu/react.dark.layout.json";
import reactLight from "../../units/search-in-menu/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "search-in-menu";
const byID = (suffix: string) => `id:${unit}-${suffix}`;
const optionLabels = ["Titles and messages", "Titles only", "My messages", "Agent replies"];
const keys = new Map([["Tab", "tab"], ["ArrowDown", "down"], ["Enter", "enter"], ["Escape", "escape"]]);

function expanded(app: App, suffix: string) {
  return app.accessibility(byID(suffix))?.expanded === true;
}

async function assertInteraction(app: App, id: string) {
  switch (id) {
    case "open":
      expect(expanded(app, "base")).toBe(true);
      expect(app.accessibility(byID("base-group"))).toMatchObject({ role: "group", name: "Search in" });
      for (const [index, scope] of searchInMenuScopes.entries()) {
        expect(app.accessibility(byID(`base-${scope}`))).toMatchObject({
          role: "menuitemradio",
          name: optionLabels[index],
          checked: index === 0 ? "true" : "false",
        });
      }
      expect(app.texts().filter((text) => optionLabels.includes(text))).toEqual(optionLabels);
      expect(app.count(byID("base-reasoning"))).toBe(0);
      expect(app.count(byID("base-separator"))).toBe(0);
      break;
    case "select-user":
      expect(expanded(app, "titles")).toBe(false);
      expect(probeCount(app, `${unit}-titles:onChange`)).toBe(1);
      expect(probeCount(app, `${unit}-titles:scope:user`)).toBe(1);
      expect(app.accessibility(byID("titles"))?.name).toBe("Search in: My messages");
      await app.press(byID("titles"));
      expect(app.accessibility(byID("titles-user"))?.checked).toBe("true");
      await app.press(byID("titles-user"));
      expect(expanded(app, "titles")).toBe(false);
      expect(probeCount(app, `${unit}-titles:scope:user`)).toBe(2);
      break;
    case "scopes-and-actions":
      expect(app.shows(byID("titles-separator"))).toBe(true);
      expect(app.accessibility(byID("titles-titles"))?.checked).toBe("true");
      expect(app.accessibility(byID("titles-action"))).toMatchObject({ role: "menuitem", name: "Save as section" });
      await app.press(byID("titles-action"));
      expect(probeCount(app, `${unit}-titles:action`)).toBe(1);
      expect(probeCount(app, `${unit}-titles:onChange`)).toBe(0);
      expect(expanded(app, "titles")).toBe(false);
      break;
    case "hover-tooltip":
      expect(app.texts()).toContain("Search in: Titles and messages");
      await app.press(byID("base"));
      await app.waitUntil(() => !app.shows(byID("base-tooltip")));
      expect(expanded(app, "base")).toBe(true);
      break;
    case "keyboard-highlight":
      await app.keyboard.press("ctrl+n");
      await app.keyboard.press("enter");
      expect(probeCount(app, `${unit}-base:scope:user`)).toBe(1);
      break;
    case "keyboard-select":
      expect(probeCount(app, `${unit}-base:scope:titles`)).toBe(1);
      expect(expanded(app, "base")).toBe(false);
      break;
    case "escape":
      expect(expanded(app, "base")).toBe(false);
      expect(probeCount(app, `${unit}-base:onChange`)).toBe(0);
      await app.keyboard.press("enter");
      expect(expanded(app, "base")).toBe(true);
      break;
    case "mobile-open":
      expect(app.layout(byID("mobile"))?.height).toBe(36);
      expect(app.accessibility(byID("mobile-user"))?.checked).toBe("true");
      break;
    case "narrow-disabled-action":
      expect(app.accessibility(byID("narrow-action"))).toMatchObject({ role: "menuitem", name: "Search actions", disabled: true });
      await expect(app.press(byID("narrow-action"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `${unit}-narrow:action`)).toBe(0);
      expect(expanded(app, "narrow")).toBe(true);
      break;
    case "fallback-open":
      expect(app.accessibility(byID("fallback"))?.name).toBe("Search in: Titles and messages");
      expect(app.accessibility(byID("fallback-everything"))?.checked).toBe("true");
      expect(app.count(byID("fallback-reasoning"))).toBe(0);
      break;
    case "actions-only":
      expect(app.accessibility(byID("titles"))?.name).toBe("Search actions");
      expect(app.count(byID("titles-group"))).toBe(0);
      expect(app.count(byID("titles-separator"))).toBe(0);
      await app.press(byID("titles-action"));
      expect(probeCount(app, `${unit}-titles:action`)).toBe(1);
      expect(probeCount(app, `${unit}-titles:onChange`)).toBe(0);
      expect(expanded(app, "titles")).toBe(false);
      break;
    case "no-actions-or-scopes":
      expect(app.count(byID("base"))).toBe(0);
      expect(app.count(byID("fallback"))).toBe(0);
      expect(app.accessibility(byID("titles"))?.name).toBe("Search actions");
      break;
    case "restore-scopes":
      expect(app.accessibility(byID("titles"))?.name).toBe("Search in: My messages");
      expect(app.accessibility(byID("titles-user"))?.checked).toBe("true");
      expect(probeCount(app, `${unit}-titles:scope:user`)).toBe(1);
      expect(probeCount(app, `${unit}-titles:onChange`)).toBe(1);
      break;
    case "rtl-translated-open":
      expect(app.accessibility(byID("rtl-everything"))).toMatchObject({ name: "العناوين والرسائل", checked: "true" });
      break;
    case "rtl-translated-tooltip":
      expect(app.texts().some((text) => text.includes("العناوين والرسائل"))).toBe(true);
      break;
    default:
      throw new Error(`No assertions for ${id}`);
  }
}

describe("SearchInMenu", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("search-in-menu", { colorScheme: scheme });
      for (const { id } of searchInMenuStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(expected).toBeDefined();
        const layout = app.layout(`id:${id}`);
        expect(layout).not.toBeNull();
        expectReactBox({ id, height: layout?.height, width: layout?.width, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected?.bounds.height, width: expected?.bounds.width, fill: expected?.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("search-in-menu");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    for (const [index, suffix] of ["base", "titles", "mobile", "narrow", "fallback", "rtl"].entries()) {
      expect(app.accessibility(byID(suffix))).toMatchObject({
        role: "button",
        name: `Search in: ${optionLabels[index] ?? optionLabels[0]}`,
      });
    }
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit(unit);
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        else if ("key" in step && step.key) await app.keyboard.press(keys.get(step.key) ?? step.key);
        else if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      await assertInteraction(app, interaction.id.slice(unit.length + 1));
    });
  }

  test("a touch hold shows the hint briefly without opening the menu; a tap opens it", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} });
    await app.longPress(byID("mobile"));
    expect(app.shows(byID("mobile-tooltip"))).toBe(true);
    expect(expanded(app, "mobile")).toBe(false);
    await app.clock?.runFor(1750);
    expect(app.shows(byID("mobile-tooltip"))).toBe(false);
    await app.press(byID("mobile"));
    expect(expanded(app, "mobile")).toBe(true);
  });
});
