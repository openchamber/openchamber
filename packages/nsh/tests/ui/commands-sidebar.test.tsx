import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { COMMANDS_UNIT, commandsState, CUSTOM, PROJECT } from "../../src/ui/commands-sidebar.states";
import reactDark from "../../units/commands-sidebar/react.dark.layout.json";
import reactLight from "../../units/commands-sidebar/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (part: string) => `id:${COMMANDS_UNIT}-${part}`;
const open = (state?: string) => {
  const unit = state ? `${COMMANDS_UNIT}-${state}` : COMMANDS_UNIT;
  return openUnit(unit, commandsState(unit).mobile ? { platform: "ios" } : {});
};
const renameField = "label:New command name...";
const search = id("search");

describe("CommandsSidebar", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the sidebar and representative rows match React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(COMMANDS_UNIT, { colorScheme: scheme });
      for (const suffix of ["release", "init", "create"]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === `${COMMANDS_UNIT}-${suffix}`);
        expect(expected).toBeDefined();
        expectReactBox({ id: expected?.testID, height: app.layout(id(suffix))?.height, fill: app.viewStyle(id(suffix))?.backgroundColor ?? null }, { id: expected?.testID, height: expected?.bounds.height, fill: expected?.background });
      }
      const texts = react.nodes.filter((node: { text: string | null }) => node.text);
      expect(texts.length).toBeGreaterThan(0);
      for (const node of texts) expect(app.texts()).toContain(node.text);
    });
  }

  test("loads both catalogs for the selected checkout and hides commands duplicated by skills", async () => {
    const app = await open();
    expect(probeCount(app, `load:commands:${PROJECT.path}`)).toBe(1);
    expect(probeCount(app, `load:skills:${PROJECT.path}`)).toBe(1);
    expect(app.texts()).toContain("Total 6");
    expect(app.count(id("also-a-skill"))).toBe(0);
    const onlySkills = await open("only-skills");
    expect(probeCount(onlySkills, "selected:null")).toBe(1);
    expect(onlySkills.texts()).toContain("No commands configured");
    expect(onlySkills.count(search)).toBe(0);
  });

  test("search matches descriptions and Escape clears it", async () => {
    const app = await open();
    await app.type(search, "current edits");
    expect(app.count(id("review-select"))).toBe(1);
    expect(app.count(id("release-select"))).toBe(0);
    await app.keyboard.press("escape");
    expect(app.count(id("release-select"))).toBe(1);
    await app.type(search, "does not exist");
    expect(app.count(id("release-select"))).toBe(0);
    expect(app.texts().some((text) => text.includes("does not exist"))).toBe(true);
  });

  test("selecting a row exposes its selection and informs the owner once", async () => {
    const app = await open();
    expect(app.accessibility(id("release-select"))).toMatchObject({ role: "button", label: "/release", selected: true });
    await app.press(id("z-check-select"));
    expect(probeCount(app, "selected:z-check")).toBe(1);
    expect(probeCount(app, "onItemSelect")).toBe(1);
    expect(app.accessibility(id("z-check-select"))?.selected).toBe(true);
  });

  test("Create picks a free name, creates only a draft and selects it", async () => {
    const app = await open();
    expect(app.accessibility(id("create"))).toMatchObject({ role: "button", label: "New command" });
    await app.press(id("create"));
    expect(probeCount(app, `draft:${JSON.stringify({ name: "new-command-1", scope: "user" })}`)).toBe(1);
    expect(probeCount(app, "selected:new-command-1")).toBe(1);
    expect(probeCount(app, "onItemSelect")).toBe(1);
  });

  test("Duplicate preserves the config and chooses a free name without deleting the original", async () => {
    const app = await open("mobile");
    await app.press(id("release-more"));
    expect(app.accessibility(id("release-menu-duplicate"))).toMatchObject({ role: "menuitem", label: "Duplicate" });
    await app.press(id("release-menu-duplicate"));
    const expected = { name: "release-copy-2", scope: CUSTOM.scope, description: CUSTOM.description, template: CUSTOM.template, agent: CUSTOM.agent, model: CUSTOM.model, subagent: CUSTOM.subagent };
    expect(probeCount(app, `draft:${JSON.stringify(expected)}`)).toBe(1);
    expect(probeCount(app, "selected:release-copy-2")).toBe(1);
    expect(app.count(id("release-select"))).toBe(1);
  });

  test("right click offers Reset for a built-in command and excludes rename and delete", async () => {
    const app = await open();
    await app.rightClick(id("review-context"));
    expect(app.accessibility(id("review-menu-reset"))).toMatchObject({ role: "menuitem", label: "Reset" });
    expect(app.count(id("review-menu-delete"))).toBe(0);
    expect(app.count(id("review-menu-rename"))).toBe(0);
    await app.press(id("review-menu-reset"));
    expect(app.texts()).toContain("Reset command");
    await app.press(id("confirm-action"));
    await app.waitUntil(() => app.count(id("confirm")) === 0);
    expect(probeCount(app, `delete:${PROJECT.path}:review`)).toBe(1);
    expect(app.count(id("review-select"))).toBe(1);
  });

  test("a pending deletion takes one request and disables confirming or canceling", async () => {
    const app = await open("pending");
    await app.press(id("release-more"));
    await app.press(id("release-menu-delete"));
    expect(app.texts()).toContain("Delete command");
    await app.press(id("confirm-action"));
    expect(app.accessibility(id("confirm-action"))?.disabled).toBe(true);
    expect(app.accessibility(id("confirm-cancel"))?.disabled).toBe(true);
    expect(probeCount(app, `delete:${PROJECT.path}:release`)).toBe(1);
  });

  test("canceling a deletion leaves the command and a failed deletion keeps confirmation open", async () => {
    const app = await open("delete-failed");
    const deletion = `delete:${PROJECT.path}:release`;
    await app.press(id("release-more"));
    await app.press(id("release-menu-delete"));
    await app.press(id("confirm-cancel"));
    expect(probeCount(app, deletion)).toBe(0);
    await app.press(id("release-more"));
    await app.press(id("release-menu-delete"));
    await app.press(id("confirm-action"));
    await app.waitUntil(() => app.texts().includes("Failed to delete command"));
    expect(probeCount(app, deletion)).toBe(1);
    expect(app.count(id("confirm"))).toBe(1);
  });

  test("Rename validates the name and Enter writes the renamed command before removing the original", async () => {
    const app = await open("mobile");
    await app.press(id("release-more"));
    await app.press(id("release-menu-rename"));
    await app.clear(renameField);
    await app.type(renameField, "   ");
    await app.keyboard.press("enter");
    expect(app.texts()).toContain("Command name is required");
    await app.clear(renameField);
    await app.type(renameField, "z-check");
    await app.keyboard.press("enter");
    expect(app.texts()).toContain("A command with this name already exists");
    await app.clear(renameField);
    await app.type(renameField, "  deploy staging  ");
    await app.keyboard.press("enter");
    await app.waitUntil(() => app.count(id("deploy-staging-select")) === 1 && app.count(id("release-select")) === 0);
    const config = { name: "deploy-staging", description: CUSTOM.description, template: CUSTOM.template, agent: CUSTOM.agent, model: CUSTOM.model, subagent: CUSTOM.subagent, scope: CUSTOM.scope };
    expect(probeCount(app, `create:${PROJECT.path}:${JSON.stringify(config)}`)).toBe(1);
    expect(probeCount(app, `delete:${PROJECT.path}:release`)).toBe(1);
    expect(probeCount(app, "selected:deploy-staging")).toBe(1);
  });

  test("a failed rename never removes the original", async () => {
    const app = await open("create-failed");
    await app.press(id("release-more"));
    await app.press(id("release-menu-rename"));
    await app.type(renameField, "new-release");
    await app.press(id("rename-action"));
    await app.waitUntil(() => app.texts().includes("Failed to rename command"));
    expect(probeCount(app, `delete:${PROJECT.path}:release`)).toBe(0);
    expect(app.count(id("release-select"))).toBe(1);
  });
});
