import { expectReactBox } from "../helpers/react-box";
import { describe, expect, open, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { settingsCardsStates } from "../../src/ui/settings-cards.states";
import reactDark from "../../units/settings-cards/react.dark.layout.json";
import reactLight from "../../units/settings-cards/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ids = settingsCardsStates.flatMap((state) => {
  const own = [state.id, `${state.id}-frame`];
  if (state.kind === "card") {
    own.push(`${state.id}-card`, `${state.id}-icon`, `${state.id}-badges`, `${state.id}-footer`, `${state.id}-chip`, `${state.id}-control`);
    for (const [index] of (state.pills ?? []).entries()) own.push(`${state.id}-pill-${index}`);
  }
  if (state.kind === "search") own.push(`${state.id}-input`);
  if (state.kind === "toolbar") own.push(`${state.id}-search`, `${state.id}-search-input`, `${state.id}-action`);
  return own;
});

describe("SettingsCards", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("settings-cards", { colorScheme: scheme });
      for (const id of ids) {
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
    const app = await openUnit("settings-cards");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a card is at least 132 points tall", async () => {
    const app = await openUnit("settings-cards");
    for (const state of settingsCardsStates) {
      if (state.kind !== "card" && state.kind !== "add") continue;
      expect({ id: state.id, tall: (app.layout(`id:${state.id}`)?.height ?? 0) >= 132 }).toEqual({ id: state.id, tall: true });
    }
  });

  test("an openable card is a button named by its title, and a press opens it once", async () => {
    const app = await openUnit("settings-cards");
    const node = app.accessibility("id:card-open");
    expect({ role: node?.role, label: node?.label }).toEqual({ role: "button", label: "opencode-wakatime" });
    await app.press("id:card-open");
    expect(probeCount(app, "card-open-open")).toBe(1);
    expect(app.accessibility("id:card-plain")?.role ?? null).toBeNull();
  });

  test("a card with actions opens them on a right click, and an action runs once", async () => {
    const app = await openUnit("settings-cards");
    await app.rightClick("id:card-actions");
    await app.waitFor("id:card-actions-context-action-0");
    expect(app.accessibility("id:card-actions-context-action-0")?.role).toBe("menuitem");
    expect(app.accessibility("id:card-actions-context-action-0")?.name).toBe(t("settings.common.actions.delete"));
    await app.press("id:card-actions-context-action-0");
    expect(probeCount(app, "card-actions-settings.common.actions.delete")).toBe(1);
    await app.waitFor("id:card-actions-context-action-0", { state: "gone" });
  });

  test("Shift+F10 on a focused card opens its context menu, and Escape closes it without a selection", async () => {
    const app = await openUnit("settings-cards");
    for (let index = 0; index < 5; index += 1) await app.keyboard.press("tab");
    await app.keyboard.press("shift+f10");
    await app.waitFor("id:card-actions-context-action-0");
    expect(app.accessibility("id:card-actions-context-action-0")?.role).toBe("menuitem");
    await app.keyboard.press("escape");
    await app.waitFor("id:card-actions-context-action-0", { state: "gone" });
    expect(probeCount(app, "card-actions-settings.common.actions.delete")).toBe(0);
  });

  test("on a touch layout the actions button opens the card's menu and runs one action", async () => {
    const app = await open("../../harness/Harness.tsx", { platform: "ios", host: { params: { unit: "settings-cards" } } });
    const button = app.accessibility("id:card-actions-actions");
    expect({ role: button?.role, name: button?.name }).toEqual({
      role: "button",
      name: t("settings.plugins.grid.actionsAria", { name: "format.ts" }),
    });
    await app.press("id:card-actions-actions");
    await app.waitFor("id:card-actions-action-0");
    expect(app.accessibility("id:card-actions-action-0")?.role).toBe("menuitem");
    expect(app.accessibility("id:card-actions-action-0")?.name).toBe(t("settings.common.actions.delete"));
    await app.press("id:card-actions-action-0");
    expect(probeCount(app, "card-actions-settings.common.actions.delete")).toBe(1);
    await app.waitFor("id:card-actions-action-0", { state: "gone" });
  });

  test("an openable card takes Enter and Space, the add card and the back button take Enter", async () => {
    const enterCard = await openUnit("settings-cards");
    await enterCard.keyboard.press("tab");
    await enterCard.keyboard.press("enter");
    expect(probeCount(enterCard, "card-open-open")).toBe(1);

    const spaceCard = await openUnit("settings-cards");
    await spaceCard.keyboard.press("tab");
    await spaceCard.keyboard.press("space");
    expect(probeCount(spaceCard, "card-open-open")).toBe(1);

    const addCard = await openUnit("settings-cards");
    await addCard.keyboard.press("tab");
    await addCard.keyboard.press("tab");
    await addCard.keyboard.press("enter");
    expect(probeCount(addCard, "add-card-click")).toBe(1);

    const backButton = await openUnit("settings-cards");
    for (let index = 0; index < 3; index += 1) await backButton.keyboard.press("tab");
    await backButton.keyboard.press("enter");
    expect(probeCount(backButton, "back-click")).toBe(1);
  });

  test("a card with actions and no open action is a static tile whose actions open on a right click", async () => {
    const app = await openUnit("settings-cards");
    expect(app.accessibility("id:card-actions-no-open")?.role ?? null).toBeNull();
    await app.rightClick("id:card-actions-no-open");
    await app.waitFor("id:card-actions-no-open-context-action-0");
    await app.press("id:card-actions-no-open-context-action-0");
    expect(probeCount(app, "card-actions-no-open-settings.common.actions.delete")).toBe(1);
  });

  test("an open card with a control is a button", async () => {
    const app = await openUnit("settings-cards");
    expect(app.accessibility("id:card-open-control-card")?.role).toBe("button");
    await app.press("id:card-open-control-card");
    expect(probeCount(app, "card-open-control-open")).toBe(1);
  });

  test("a fine pointer shows no actions button; the card's menu is its context menu", async () => {
    const app = await openUnit("settings-cards");
    expect(app.count("id:card-actions-actions")).toBe(0);
    expect(app.count("id:card-full-actions")).toBe(0);
  });

  test("a control sits in the card's bottom end corner", async () => {
    const app = await openUnit("settings-cards");
    const card = app.layout("id:card-control");
    const control = app.layout("id:card-control-control");
    expect(card).not.toBeNull();
    expect(control).not.toBeNull();
    if (!card || !control) return;
    expect(card.x + card.width - (control.x + control.width)).toBe(12);
    expect(card.y + card.height - (control.y + control.height)).toBe(12);
  });

  test("a muted card dims its icon and texts, not its tile", async () => {
    const app = await openUnit("settings-cards");
    expect(app.viewStyle("id:card-muted-icon")?.opacity).toBe(Math.fround(0.6));
    expect(app.viewStyle("id:card-muted-card")?.opacity ?? 1).toBe(1);
  });

  test("the add card is a button with its label, and a press runs it once", async () => {
    const app = await openUnit("settings-cards");
    const node = app.accessibility("id:add-card");
    expect({ role: node?.role, label: node?.label }).toEqual({ role: "button", label: t("settings.plugins.sidebar.actions.addTitle") });
    await app.press("id:add-card");
    expect(probeCount(app, "add-card-click")).toBe(1);
    expect(app.texts()).toContain(t("settings.plugins.grid.addHint"));
  });

  test("the search field is labelled by its placeholder and takes typing", async () => {
    const app = await openUnit("settings-cards");
    expect(app.count(`label:${t("settings.plugins.grid.searchPlaceholder")}`)).toBeGreaterThan(0);
    await app.type("id:search-empty-input", "notify");
    expect(app.value("id:search-empty-input")).toBe("notify");
    expect(app.layout("id:search-compact-rtl-input")?.height).toBe(28);
    expect(app.layout("id:search-empty-input")?.height).toBe(32);
  });

  test("the back button is named by its label and runs once", async () => {
    const app = await openUnit("settings-cards");
    const node = app.accessibility("id:back");
    expect({ role: node?.role, label: node?.label }).toEqual({ role: "button", label: t("settings.plugins.page.back") });
    await app.press("id:back");
    expect(probeCount(app, "back-click")).toBe(1);
  });
});
