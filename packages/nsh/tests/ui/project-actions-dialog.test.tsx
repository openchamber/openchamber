import { expectReactBox, matchesReactColor } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import {
  PROJECT_ACTIONS_DIALOG_ID,
  PROJECT_ACTIONS_DIALOG_NO_PROJECT_ID,
  projectActionsDialogItemIds,
} from "../../src/ui/project-actions-dialog.states";
import reactDark from "../../units/project-actions-dialog/react.dark.layout.json";
import reactLight from "../../units/project-actions-dialog/react.light.layout.json";
import { openUnit, pressDisabled, probeCount } from "../helpers/open-unit";

const ID = PROJECT_ACTIONS_DIALOG_ID;
const row = (value: string) => `id:${ID}-command-${value}`;

describe("ProjectActionsDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the dialog and its rows are drawn with React's heights, ${scheme}`, async () => {
      const app = await openUnit("project-actions-dialog", { colorScheme: scheme });
      await app.waitFor(row("lint"));
      let compared = 0;
      for (const id of [ID, ...projectActionsDialogItemIds, `${ID}-footer`, PROJECT_ACTIONS_DIALOG_NO_PROJECT_ID, `${PROJECT_ACTIONS_DIALOG_NO_PROJECT_ID}-footer`]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        compared += 1;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height }, { id, height: expected.bounds.height });
      }
      expect(compared).toBeGreaterThan(0);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("project-actions-dialog");
    await app.waitFor(row("lint"));
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("it observes runs while open and lists the actions with run or stop names", async () => {
    const app = await openUnit("project-actions-dialog");
    await app.waitFor(row("lint"));
    expect(probeCount(app, "observe")).toBe(1);
    // The list gives each row's name to its option, around the row's own content.
    for (const name of ["Stop Dev server", "Run Lint every package in the monorepo before pushing"]) {
      expect(app.accessibility(`label:${name}`)).toMatchObject({ role: "option", name });
    }
    expect(app.texts()).toContain("repo");
    expect(app.texts()).toContain("Configure actions");
  });

  test("opens on the shown action, and the arrow keys wrap around the list", async () => {
    const app = await openUnit("project-actions-dialog");
    await app.waitFor(row("lint"));
    const selected = reactLight.nodes.find((node: { testID: string | null }) => node.testID === `${ID}-command-lint`)?.background;
    expect(selected).toBeTruthy();
    expectReactBox({ id: "lint", fill: app.viewStyle(row("lint"))?.backgroundColor ?? null }, { id: "lint", fill: selected });
    expect(matchesReactColor(app.viewStyle(row("dev"))?.backgroundColor, selected)).toBe(false);
    await app.keyboard.press("down");
    await app.keyboard.press("down");
    expectReactBox({ id: "__configure_project_actions__", fill: app.viewStyle(row("__configure_project_actions__"))?.backgroundColor ?? null }, { id: "__configure_project_actions__", fill: selected });
    await app.keyboard.press("down");
    expectReactBox({ id: "dev", fill: app.viewStyle(row("dev"))?.backgroundColor ?? null }, { id: "dev", fill: selected });
    await app.keyboard.press("up");
    expectReactBox({ id: "__configure_project_actions__", fill: app.viewStyle(row("__configure_project_actions__"))?.backgroundColor ?? null }, { id: "__configure_project_actions__", fill: selected });
  });

  test("without a project it says what to do and lists nothing", async () => {
    const app = await openUnit("project-actions-dialog");
    await app.waitFor(`id:${PROJECT_ACTIONS_DIALOG_NO_PROJECT_ID}`);
    expect(app.texts()).toContain(t("projectActions.dialog.noProject"));
    expect(app.count(`id:${PROJECT_ACTIONS_DIALOG_NO_PROJECT_ID}-command-__configure_project_actions__`)).toBe(0);
    expect(probeCount(app, "observe")).toBe(1);
  });

  test("an action already stopping cannot be chosen", async () => {
    const app = await openUnit("project-actions-dialog");
    await app.waitFor(row("build"));
    expect(app.enabled(row("build"))).toBe(false);
    await pressDisabled(app, row("build"));
    expect(probeCount(app, "toggle:build")).toBe(0);
  });

  test("choosing an action picks it, toggles it and closes", async () => {
    const app = await openUnit("project-actions-dialog");
    await app.waitFor(row("dev"));
    await app.press(row("dev"));
    expect([probeCount(app, "select:dev"), probeCount(app, "toggle:dev")]).toEqual([1, 1]);
    await app.waitFor(row("dev"), { state: "gone" });
    expect(probeCount(app, "unobserve")).toBe(1);
  });

  test("configure opens the settings and closes", async () => {
    const app = await openUnit("project-actions-dialog");
    await app.waitFor(row("__configure_project_actions__"));
    await app.press(row("__configure_project_actions__"));
    expect(probeCount(app, "settings")).toBe(1);
    await app.waitFor(row("dev"), { state: "gone" });
  });

  test("Escape closes the dialog", async () => {
    const app = await openUnit("project-actions-dialog");
    await app.waitFor(row("dev"));
    await app.keyboard.press("Escape");
    await app.waitFor(row("dev"), { state: "gone" });
  });
});
