import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { PANEL, project, projectSettingsPanelStates } from "../../src/ui/project-settings-panel.states";
import reactDark from "../../units/project-settings-panel/react.dark.layout.json";
import reactLight from "../../units/project-settings-panel/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const tabId = (tab: string) => `id:${PANEL}-tabs-${tab}`;

describe("ProjectSettingsPanel", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the page and its tabs match React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(PANEL, { colorScheme: scheme });
      for (const id of [PANEL, `${PANEL}-tabs-list`, `${PANEL}-close`]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(expected).toBeDefined();
        expectReactBox({ id: expected?.testID, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id: expected?.testID, height: expected?.bounds.height, fill: expected?.background });
      }
      const texts = react.nodes.filter((node: { text: string | null }) => node.text);
      expect(texts.length).toBeGreaterThan(0);
      for (const node of texts) expect(app.texts()).toContain(node.text);
    });
  }

  for (const state of projectSettingsPanelStates) {
    test(`${state.id} renders the requested tab and only the available controls`, async () => {
      const app = await openUnit(state.id);
      await app.waitUntil(() => app.count(`id:${PANEL}`) === 1);
      const selectedTab = state.vscode && state.tab === "environment" ? "general" : state.tab;
      expect(app.accessibility(tabId(selectedTab))).toMatchObject({ role: "tab", selected: true });
      expect(app.count(tabId("environment"))).toBe(state.vscode ? 0 : 1);
      expect(app.count(`id:${PANEL}-close`)).toBe(state.frame === "page" && state.close ? 1 : 0);
      expect(app.value(`id:${PANEL}-header-name`)).toBe(project.label);
    });
  }

  test("selecting a tab passes the tab ID and changes the selected tab", async () => {
    const app = await openUnit(PANEL);
    await app.press(tabId("actions"));
    expect(app.accessibility(tabId("actions"))).toMatchObject({ role: "tab", label: "Actions", selected: true });
    expect(app.accessibility(tabId("general"))?.selected).toBe(false);
    expect(probeCount(app, "tab:actions")).toBe(1);
  });

  test("Close project invokes the owner once and the dialog frame has no close action", async () => {
    const app = await openUnit(PANEL);
    const close = `id:${PANEL}-close`;
    expect(app.accessibility(close)).toMatchObject({ role: "button", label: "Close project" });
    await app.press(close);
    expect(probeCount(app, "close")).toBe(1);
    const dialog = await openUnit(`${PANEL}-dialog`);
    expect(dialog.count(close)).toBe(0);
  });

  test("editing the project name passes the new label to the owner", async () => {
    const app = await openUnit(PANEL);
    const name = `id:${PANEL}-header-name`;
    expect(app.accessibility(name)?.label).toBe("Project name");
    await app.type(name, "Revised name");
    expect(app.value(name)).toBe("Revised name");
    expect(probeCount(app, "save:Revised name")).toBe(1);
  });
});
