import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { settingsSidebarSearchStates } from "../../src/ui/settings-sidebar-search.states";
import interactions from "../../units/settings-sidebar-search/interactions.json";
import reactDark from "../../units/settings-sidebar-search/react.dark.layout.json";
import reactLight from "../../units/settings-sidebar-search/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "settings-sidebar-search";
const EMPTY = `${UNIT}-empty`;
const FILLED = `${UNIT}-no-matches`;
const LABEL = "Пошук";
const locator = (id: string) => `id:${id}`;
const field = (id: string) => `${locator(id)} >> label:${LABEL}`;

async function openSearch(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit(UNIT, { colorScheme });
  await app.waitUntil(() => app.shows(locator(EMPTY)));
  return app;
}

async function play(app: App, scenario: (typeof interactions)[number]) {
  expect(app.shows(locator(scenario.from))).toBe(true);
  for (const step of scenario.steps) {
    if ("type" in step && step.type !== undefined) await app.type(locator(step.type), step.text);
    else if ("hover" in step) await app.hover(locator(step.hover));
    else if ("key" in step && step.key !== undefined) await app.keyboard.press(step.key.toLowerCase());
    else if ("waitFor" in step && step.waitFor !== undefined) {
      const target = locator(step.waitFor);
      await app.waitUntil(() => app.shows(target));
    }
  }
}

describe("SettingsSidebarSearch", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openSearch(scheme);
      for (const expected of react.nodes) {
        const id = expected.testID;
        if (!id) continue;
        expectReactBox({ id, height: app.layout(locator(id))?.height, fill: app.viewStyle(locator(id))?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });

    for (const scenario of interactions) {
      test(`${scenario.id}, ${scheme}`, async () => {
        const app = await openSearch(scheme);
        await play(app, scenario);
        const value = (id: string) => app.value(field(id));
        const changes = (id: string) => probeCount(app, `${id}:onChange`);
        switch (scenario.id) {
          case `${UNIT}-hovered`: {
            const expected = react.nodes.find((node: { testID: string | null }) => node.testID === EMPTY);
            expectReactBox({ id: EMPTY, hover: app.viewStyle(locator(EMPTY))?.backgroundColor ?? null }, {
              id: EMPTY, hover: expected?.states.hover.background,
            });
            expect(changes(EMPTY)).toBe(0);
            break;
          }
          case `${UNIT}-focused`:
            expect(changes(EMPTY)).toBe(0);
            expect(value(EMPTY)).toBe("");
            break;
          case `${UNIT}-typed`:
            expect(value(EMPTY)).toBe("x");
            expect(changes(EMPTY)).toBe(1);
            expect(app.texts()).toContain("Нічого не знайдено за запитом «x».");
            break;
          case `${UNIT}-cleared`:
            expect(value(EMPTY)).toBe("");
            expect(changes(EMPTY)).toBe(2);
            expect(app.shows(locator(`${EMPTY}-message`))).toBe(false);
            expect(probeCount(app, "escape:parent")).toBe(0);
            await app.keyboard.press("escape");
            expect(changes(EMPTY)).toBe(2);
            expect(probeCount(app, "escape:parent")).toBe(1);
            break;
          case `${UNIT}-empty-escape`:
            expect(changes(EMPTY)).toBe(0);
            expect(probeCount(app, "escape:parent")).toBe(1);
            break;
          case `${UNIT}-tab-next`:
            expect(value(EMPTY)).toBe("");
            expect(changes(EMPTY)).toBe(0);
            expect(value(FILLED)).toBe("");
            expect(changes(FILLED)).toBe(1);
            expect(app.shows(locator(`${FILLED}-message`))).toBe(false);
            break;
        }
      });
    }
  }

  test("shows React's translated texts and trims the search only in the message", async () => {
    const app = await openSearch();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    expect(app.value(field(FILLED))).toBe("  terminal  ");
    expect(texts).toContain("Нічого не знайдено за запитом «terminal».");
  });

  test("every field is an editable textbox named by its translated placeholder", async () => {
    const app = await openSearch();
    for (const { id, value } of settingsSidebarSearchStates) {
      const control = app.accessibility(field(id));
      expect(control?.name).toBe(LABEL);
      if (!headless(app) || control?.role != null) expect(control?.role).toBe("textbox");
      expect(app.enabled(field(id))).toBe(true);
      expect(app.value(field(id))).toBe(value);
      expect(app.accessibility(locator(`${id}-icon`))?.role ?? null).toBeNull();
    }
  });
});
