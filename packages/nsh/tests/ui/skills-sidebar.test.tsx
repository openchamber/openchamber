import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactTexts, inCapitals } from "../helpers/react-text";

import { skillsSidebarStates } from "../../src/ui/skills-sidebar.states";
import reactDark from "../../units/skills-sidebar/react.dark.layout.json";
import reactLight from "../../units/skills-sidebar/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...skillsSidebarStates];
const id = (frame: string) => `skills-sidebar-${frame}`;
const target = (frame: string, part: string) => `id:${id(frame)}-${part}`;

describe("SkillsSidebar", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("skills-sidebar", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React layout for ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("skills-sidebar");
    const nodes: { testID: string | null; text?: string | null }[] = reactLight.nodes;
    const isName = ({ testID }: { testID: string | null }) => testID?.endsWith("-select") === true;
    const headings = inCapitals(nodes.filter((node) => !isName(node)), ["Project skills", "Publishing", "User skills", "Alpha", "repo"]);
    expectReactTexts(app, [...headings, ...nodes.filter(isName)]);
  });

  test("offers skills from MCP servers only while OpenCode has that switch", async () => {
    const app = await openUnit("skills-sidebar");
    expect(app.count(target("default", "mcp"))).toBe(0);
    const supported = await openUnit("skills-sidebar", {}, { mcpSkills: "true" });
    expect(supported.accessibility(target("default", "mcp"))).toMatchObject({ role: "button", disabled: false });
    await supported.press(target("default", "mcp"));
    expect(probeCount(supported, `${id("default")}:mcp-skills:true`)).toBe(1);
  });

  test("keeps empty, disabled, blocked, and unmatched skills distinct", async () => {
    const app = await openUnit("skills-sidebar");
    expect(app.count(target("empty", "empty"))).toBe(1);
    expect(app.count(target("empty", "search"))).toBe(0);
    expect(app.count(`${target("default", "skill-blocked-select")} >> text:Blocked`)).toBe(1);
    expect(app.count(`${target("default", "skill-switched-off-select")} >> text:Off`)).toBe(1);
    expect(app.accessibility(target("default", "skill-new-skill-select"))).toMatchObject({ name: "new-skill", selected: true });
    const search = target("default", "search");
    await app.type(search, "public API");
    expect(app.count(target("default", "skill-docs-select"))).toBe(1);
    expect(app.count(target("default", "skill-release-notes-select"))).toBe(0);
    await app.clear(search);
    await app.type(search, "no-matching-skills");
    expect(app.count(target("default", "no-matches"))).toBe(1);
    await app.keyboard.press("escape");
    expect(app.value(search)).toBe("");
    expect(app.count(target("default", "skill-release-notes-select"))).toBe(1);
  });

  test("creates the next unused draft name and selects it exactly once", async () => {
    const app = await openUnit("skills-sidebar");
    const create = target("default", "create");
    expect(app.accessibility(create)).toMatchObject({ role: "button", name: "Create skill", disabled: false });
    await app.press(create);
    const expected = `${id("default")}:draft:{"name":"new-skill-2","scope":"user","source":"opencode","description":""}`;
    await app.waitUntil(() => probeCount(app, expected) === 1);
    expect(probeCount(app, `${id("default")}:select:new-skill-2`)).toBe(1);
    expect(probeCount(app, `${id("default")}:item-select`)).toBe(1);
  });

  test("duplicate keeps the source scope, skips occupied names, and does not select the source row", async () => {
    const app = await openUnit("skills-sidebar");
    await app.rightClick(target("default", "skill-docs-context"));
    const duplicate = target("default", "skill-docs-duplicate");
    expect(app.accessibility(duplicate)?.name).toBe("Duplicate");
    await app.press(duplicate);
    const expected = `${id("default")}:draft:{"name":"docs-copy-3","scope":"project","source":"opencode","description":"","instructions":""}`;
    await app.waitUntil(() => probeCount(app, expected) === 1);
    expect(probeCount(app, `${id("default")}:detail:docs:/skills-fixture/default`)).toBe(1);
    expect(probeCount(app, `${id("default")}:select:docs-copy-3`)).toBe(1);
    expect(probeCount(app, `${id("default")}:item-select`)).toBe(0);
  });

  test("rename seeds the old name and submits a normalized new name on Enter", async () => {
    const app = await openUnit("skills-sidebar");
    await app.rightClick(target("default", "skill-docs-context"));
    await app.press(target("default", "skill-docs-rename"));
    const input = target("default", "rename-input");
    expect(app.value(input)).toBe("docs");
    await app.clear(input);
    await app.type(input, "  Docs Guide  ");
    await app.keyboard.press("enter");
    const call = `${id("default")}:rename:docs:docs-guide:/skills-fixture/default`;
    await app.waitUntil(() => probeCount(app, call) === 1);
    expect(app.count(target("default", "rename-dialog"))).toBe(0);
    expect(app.accessibility(target("default", "skill-docs-guide-select"))?.selected).toBe(true);
  });

  test("never offers edits for built-ins and omits Rename on a non-renamable skill", async () => {
    const app = await openUnit("skills-sidebar");
    expect(app.count(target("default", "skill-builtin-search-context"))).toBe(0);
    expect(app.count(target("touch", "skill-builtin-search-menu"))).toBe(0);
    await app.rightClick(target("default", "skill-readonly-context"));
    expect(app.count(target("default", "skill-readonly-rename"))).toBe(0);
    expect(app.count(target("default", "skill-readonly-delete"))).toBe(1);
  });

  test("delete keeps the confirmation while pending and blocks a second write", async () => {
    const app = await openUnit("skills-sidebar");
    const state = "delete-pending";
    await app.rightClick(target(state, "skill-docs-context"));
    await app.press(target(state, "skill-docs-delete"));
    const confirm = target(state, "delete-confirm");
    expect(app.accessibility(confirm)).toMatchObject({ role: "button", name: "Delete", disabled: false });
    await app.press(confirm);
    const call = `${id(state)}:delete:docs:/skills-fixture/${state}`;
    await app.waitUntil(() => probeCount(app, call) === 1);
    expect(app.accessibility(confirm)?.disabled).toBe(true);
    expect(app.accessibility(target(state, "delete-cancel"))?.disabled).toBe(true);
    await app.keyboard.press("escape");
    expect(app.count(target(state, "delete-dialog"))).toBe(1);
    await expect(app.press(confirm)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, call)).toBe(1);
  });
});
