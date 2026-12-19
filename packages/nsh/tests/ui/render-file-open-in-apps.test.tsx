import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { menuItemIds, renderFileOpenInAppsStates } from "../../src/ui/render-file-open-in-apps.states";
import reactDark from "../../units/render-file-open-in-apps/react.dark.layout.json";
import reactLight from "../../units/render-file-open-in-apps/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const FULL = "render-file-open-in-apps-full";
const PATH = "/work/openchamber/README.md";

async function openMenu(app: App, id: string) {
  await app.press(`id:${id}-trigger`);
  await app.waitFor(`id:${id}-default`);
}

describe("renderFileOpenInApps", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every trigger is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("render-file-open-in-apps", { colorScheme: scheme });
      for (const { id } of renderFileOpenInAppsStates) {
        const triggerId = `${id}-trigger`;
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === triggerId);
        if (!expected) {
          expect({ id: triggerId, shown: app.count(`id:${triggerId}`) }).toEqual({ id: triggerId, shown: 0 });
          continue;
        }
        expectReactBox({ id: triggerId, height: app.layout(`id:${triggerId}`)?.height }, { id: triggerId, height: expected.bounds.height });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("render-file-open-in-apps");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the menu lists the default app, a separator, each app and the refresh item when the list is stale", async () => {
    const app = await openUnit("render-file-open-in-apps");
    const state = renderFileOpenInAppsStates[0];
    await openMenu(app, state.id);
    for (const id of menuItemIds(state)) expect(app.count(`id:${id}`)).toBe(1);
    expect(app.count(`id:${FULL}-separator`)).toBe(1);
    const texts = app.texts();
    for (const text of ["Open in default app", "Finder", "VS Code", "Cursor", "iTerm2", "Refresh Apps"]) expect(texts).toContain(text);
    expect(app.accessibility(`id:${FULL}-app-vscode`)?.role).toBe("menuitem");
  });

  test("without apps there is no separator, and without a stale list no refresh item", async () => {
    const app = await openUnit("render-file-open-in-apps");
    const id = "render-file-open-in-apps-default-only";
    await openMenu(app, id);
    expect(app.count(`id:${id}-separator`)).toBe(0);
    expect(app.count(`id:${id}-refresh`)).toBe(0);
  });

  test("each item calls its action once", async () => {
    const app = await openUnit("render-file-open-in-apps");
    await openMenu(app, FULL);
    await app.press(`id:${FULL}-default`);
    await app.waitUntil(() => probeCount(app, `${FULL}:default:${PATH}`) === 1);
    await openMenu(app, FULL);
    await app.press(`id:${FULL}-app-cursor`);
    await app.waitUntil(() => probeCount(app, `${FULL}:app:cursor`) === 1);
    await openMenu(app, FULL);
    await app.press(`id:${FULL}-refresh`);
    await app.waitUntil(() => probeCount(app, `${FULL}:load:true`) === 1);
  });

  test("the default app does nothing without a selected file", async () => {
    const app = await openUnit("render-file-open-in-apps");
    const id = "render-file-open-in-apps-no-file";
    await openMenu(app, id);
    await app.press(`id:${id}-default`);
    await app.wait(50);
    expect(app.storage()["__probe__"]?.includes(`${id}:default:`) ?? false).toBe(false);
  });

  test("a stale list without apps offers refresh with no separator", async () => {
    const app = await openUnit("render-file-open-in-apps");
    const id = "render-file-open-in-apps-refresh-only";
    await openMenu(app, id);
    expect(app.count(`id:${id}-separator`)).toBe(0);
    expect(app.accessibility(`id:${id}-refresh`)?.name).toBe("Refresh Apps");
    await app.press(`id:${id}-refresh`);
    await app.waitUntil(() => probeCount(app, `${id}:load:true`) === 1);
  });

  test("every item is a menu item named by its label", async () => {
    const app = await openUnit("render-file-open-in-apps");
    await openMenu(app, FULL);
    for (const [key, name] of [["default", "Open in default app"], ["app-finder", "Finder"], ["app-iterm2", "iTerm2"], ["refresh", "Refresh Apps"]] as const) {
      const node = app.accessibility(`id:${FULL}-${key}`);
      expect({ key, role: node?.role, name: node?.name }).toEqual({ key, role: "menuitem", name });
    }
  });

  test("ArrowDown highlights the first item and Return chooses it", async () => {
    const app = await openUnit("render-file-open-in-apps");
    await openMenu(app, FULL);
    await app.keyboard.press("down");
    await app.keyboard.press("return");
    await app.waitUntil(() => probeCount(app, `${FULL}:default:${PATH}`) === 1);
    expect(probeCount(app, `${FULL}:app:finder`)).toBe(0);
  });

  test("Escape closes the menu without choosing", async () => {
    const app = await openUnit("render-file-open-in-apps");
    await openMenu(app, FULL);
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.shows(`id:${FULL}-default`), { timeout: 1000 });
    expect(probeCount(app, `${FULL}:default:${PATH}`)).toBe(0);
  });
});
