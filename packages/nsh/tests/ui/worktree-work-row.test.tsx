import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { deployUrl, machineBranch, machineTitle, markedGroup, worktreeWorkRowStates } from "../../src/ui/worktree-work-row.states";
import reactDark from "../../units/worktree-work-row/react.dark.layout.json";
import reactLight from "../../units/worktree-work-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "worktree-work-row";
const TREE = "worktree-work-row-tree";
const EXPANDABLE = "worktree-work-row-tree-expandable";

describe("WorktreeWorkRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every row is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      for (const id of worktreeWorkRowStates.flatMap((state) => [state.id, `${state.id}-box`, `${state.id}-open`])) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`React did not render ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the row shows the branch and opens the work once", async () => {
    const app = await openUnit(UNIT);
    expect(app.texts()).toContain("feature/work-row");
    const open = app.accessibility(`id:${TREE}-open`);
    expect(open).toMatchObject({ role: "button", name: "Open feature/work-row" });
    await app.press(`id:${TREE}-open`);
    expect(probeCount(app, `${TREE}:open`)).toBe(1);
  });

  test("Tab stops once on the row's name, and Escape in its keyboard menu gives the focus back to it", async () => {
    const app = await openUnit(UNIT);
    await app.keyboard.press("tab");
    await app.keyboard.press("shift+f10");
    await app.waitFor(`id:${TREE}-context-rename`);
    await app.keyboard.press("escape");
    await app.waitFor(`id:${TREE}-context-rename`, { state: "gone" });
    expect(probeCount(app, `${TREE}:open`)).toBe(0);
    await app.keyboard.press("enter");
    expect(probeCount(app, `${TREE}:open`)).toBe(1);
  });

  test("an expandable row toggles its group once and says whether it is open", async () => {
    const app = await openUnit(UNIT);
    const toggle = app.accessibility(`id:${EXPANDABLE}-toggle`);
    expect(toggle?.expanded).toBe(true);
    await app.press(`id:${EXPANDABLE}-toggle`);
    expect(probeCount(app, `${EXPANDABLE}:onToggle:wt:/workspace/openchamber-worktrees/feature-expandable`)).toBe(1);
    expect(app.accessibility(`id:${EXPANDABLE}-toggle`)?.expanded).toBe(false);
  });

  test("an empty row has no toggle", async () => {
    const app = await openUnit(UNIT);
    expect(app.count(`id:${TREE}-toggle`)).toBe(0);
  });

  test("Rename in the menu edits the title in place; Return saves the new title once", async () => {
    const app = await openUnit(UNIT);
    const id = "worktree-work-row-mobile";
    await app.press(`id:${id}-menu-trigger`);
    await app.press(`id:${id}-menu-rename`);
    expect(app.count(`id:${id}-rename`)).toBe(1);
    expect(app.accessibility(`id:${id}-rename-input`)?.name).toBe("Rename the task");
    await app.type(`id:${id}-rename-input`, "Better title");
    await app.keyboard.press("enter");
    expect(probeCount(app, `${id}:saveTitle:Better title`)).toBe(1);
  });

  test("the new-chat action starts a chat in the work once", async () => {
    const app = await openUnit(UNIT);
    await app.press(`id:${TREE}-new-chat`);
    expect(probeCount(app, `${TREE}:newChat`)).toBe(1);
  });

  test("with actions always shown the menu offers rename, archive and delete", async () => {
    const app = await openUnit(UNIT);
    const id = "worktree-work-row-mobile";
    await app.press(`id:${id}-menu-trigger`);
    expect(app.count(`id:${id}-menu-rename`)).toBe(1);
    await app.press(`id:${id}-menu-delete`);
    expect(probeCount(app, `${id}:requestDelete:feature/mobile:false`)).toBe(1);
  });

  test("Escape cancels renaming without changing the title", async () => {
    const app = await openUnit(UNIT);
    const id = `${UNIT}-mobile`;
    await app.press(`id:${id}-menu-trigger`);
    await app.press(`id:${id}-menu-rename`);
    await app.type(`id:${id}-rename-input`, "Discard this");
    await app.keyboard.press("escape");
    expect(app.count(`id:${id}-rename-input`)).toBe(0);
    expect(app.accessibility(`id:${id}-open`)?.name).toBe("Open feature/mobile");
    expect(probeCount(app, `${id}:saveTitle:Discard this`)).toBe(0);
  });

  for (const variant of ["marks", "marks-detailed"]) {
    test(`only the matching branch and worktree marks are drawn in ${variant}`, async () => {
      const alias = `${UNIT}-${variant}`;
      const app = await openUnit(alias);
      await app.waitFor(`id:${alias}-open`);
      expect(app.accessibility("label:CI Watch: 2 checks failed")).toMatchObject({ role: "button" });
      expect(app.accessibility("label:Deploy Log: Preview is up")).toMatchObject({ role: "button" });
      expect(app.count("label:Deploy Log: On another branch")).toBe(0);
      expect(app.count("label:CI Watch: On a session")).toBe(0);
    });
  }

  test("a link mark opens only the link, and a panel mark opens the work and its panel", async () => {
    const alias = `${UNIT}-marks-detailed`;
    const app = await openUnit(alias);
    await app.waitFor("label:Deploy Log: Preview is up");
    await app.press("label:Deploy Log: Preview is up");
    expect(probeCount(app, `${alias}:url:${deployUrl}`)).toBe(1);
    expect(probeCount(app, `${alias}:open`)).toBe(0);
    expect(probeCount(app, `${alias}:panel:plugin:ci:${markedGroup.directory}:true`)).toBe(0);
    await app.press("label:CI Watch: 2 checks failed");
    expect(probeCount(app, `${alias}:open`)).toBe(1);
    expect(probeCount(app, `${alias}:panel:plugin:ci:${markedGroup.directory}:true`)).toBe(1);
  });

  test("a folder-limited mark disappears when its project goes out of scope", async () => {
    const alias = `${UNIT}-marks-scoped`;
    const app = await openUnit(alias);
    await app.waitFor("label:Deploy Log: Preview is up");
    await app.press(`id:${alias}-change-scope`);
    expect(app.count("label:Deploy Log: Preview is up")).toBe(0);
  });

  for (const [suffix, label, secondary] of [["machine", machineTitle, machineBranch], ["machine-branch", machineBranch, machineTitle]] as const) {
    test(`a machine worktree uses its ${suffix === "machine" ? "session title" : "branch"} as its name`, async () => {
      const alias = `${UNIT}-${suffix}`;
      const app = await openUnit(alias);
      await app.waitFor(`id:${alias}-open`);
      expect(app.accessibility(`id:${alias}-open`)?.name).toBe(`Open ${label}`);
      expect(app.accessibility(`id:${alias}-track`)).toMatchObject({ role: "button", name: "Track as in work" });
      expect(app.accessibility("label:Machine: island")).toMatchObject({ role: "image" });
      expect(app.accessibility("label:Worktree")).toMatchObject({ role: "image" });
      expect(app.texts()).not.toContain("app-fix");
      expect(app.texts()).not.toContain("island");
      const detailed = await openUnit(`${alias}-detailed`);
      await detailed.waitFor(`text:${secondary}`);
      expect(detailed.texts()).not.toContain("island");
      expect(detailed.accessibility("label:Machine: island")).toMatchObject({ role: "image" });
    });
  }

  test("an unreachable machine disables Track as in work and hides New chat", async () => {
    const alias = `${UNIT}-machine-disabled`;
    const app = await openUnit(alias);
    const track = `id:${alias}-track`;
    await app.waitFor(track);
    expect(app.accessibility(track)).toMatchObject({ role: "button", name: "Track as in work", disabled: true });
    await expect(app.press(track)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${alias}:toggleWork`)).toBe(0);
    expect(app.count(`id:${alias}-new-chat`)).toBe(0);
  });

  test("the hint keeps its linked issues reachable and closes 750 ms after the pointer leaves", async () => {
    const app = await openUnit(UNIT, { width: 900, clock: {} }, { refs: "true" });
    const issue = "text:Linked issue 118826";
    await app.hover(`id:${TREE}-open`);
    await app.clock?.runFor(400);
    expect(app.shows(issue)).toBe(true);
    await app.hover(`id:${TREE}-new-chat`);
    await app.clock?.runFor(100);
    await app.hover(issue);
    await app.clock?.runFor(1500);
    expect(app.shows(issue)).toBe(true);
    await app.hover(`id:${EXPANDABLE}-toggle`);
    await app.clock?.runFor(600);
    expect(app.shows(issue)).toBe(true);
    await app.clock?.runFor(400);
    expect(app.shows(issue)).toBe(false);
  });

  test("Escape in the row's menu brings the hint back until the pointer leaves", async () => {
    const app = await openUnit(UNIT, { width: 900, clock: {} }, { refs: "true" });
    const issue = "text:Linked issue 118826";
    await app.hover(`id:${TREE}-open`);
    await app.clock?.runFor(400);
    await app.rightClick(`id:${TREE}-open`);
    await app.clock?.runFor(400);
    expect(app.shows(issue)).toBe(false);
    await app.keyboard.press("escape");
    await app.clock?.runFor(400);
    expect(app.shows(issue)).toBe(true);
    await app.hover(`id:${EXPANDABLE}-toggle`);
    await app.clock?.runFor(1000);
    expect(app.shows(issue)).toBe(false);
  });

  test("pressing the row closes its hint", async () => {
    const app = await openUnit(UNIT, { width: 900, clock: {} }, { refs: "true" });
    const issue = "text:Linked issue 118826";
    await app.hover(`id:${TREE}-open`);
    await app.clock?.runFor(400);
    expect(app.shows(issue)).toBe(true);
    await app.press(`id:${TREE}-open`);
    await app.clock?.runFor(1500);
    expect(app.shows(issue)).toBe(false);
  });

  test("Escape closes the hint after the row was drawn again under it", async () => {
    const app = await openUnit(UNIT, { width: 900, clock: {} }, { refs: "true", redrawAfter: "2000" });
    const issue = "text:Linked issue 118826";
    await app.hover(`id:${TREE}-open`);
    await app.clock?.runFor(400);
    expect(app.shows(issue)).toBe(true);
    await app.clock?.runFor(3000);
    expect(app.shows(issue)).toBe(true);
    await app.keyboard.press("escape");
    await app.clock?.runFor(400);
    expect(app.shows(issue)).toBe(false);
  });
});
