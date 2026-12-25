import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { draftBranchPickerStates, longDraftBranchWorktrees } from "../../src/ui/draft-branch-picker.states";
import reactDark from "../../units/draft-branch-picker/react.dark.layout.json";
import reactLight from "../../units/draft-branch-picker/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const OPEN = "branch-picker-open";
const ids = [
  ...draftBranchPickerStates.flatMap((state) => [state.id, `${state.id}-frame`]),
  `${OPEN}-panel`, `${OPEN}-panel-search`, `${OPEN}-panel-list`,
  ...Array.from({ length: 8 }, (_, index) => [`${OPEN}-panel-row-${index}`, `${OPEN}-panel-heading-${index}`]).flat(),
];

describe("DraftBranchPicker", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("draft-branch-picker", { colorScheme: scheme });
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

  test("a finger held on the closed picker shows its hint, and lifting does not open it", async () => {
    const app = await openUnit("draft-branch-picker", { platform: "ios", clock: {} });
    const state = draftBranchPickerStates.find(({ id }) => id !== OPEN)!;
    const picker = `id:${state.id}`;
    const hint = `text:${state.selectedBranchLabel ?? t("chat.chatInput.branch")}`;
    await app.keyboard.press("escape");
    await app.clock?.runFor(500);
    const shown = app.count(hint);
    await app.dragAndHold(picker, { x: 0 }, { hold: 650 });
    expect(app.count(hint)).toBe(shown + 1);
    await app.drop();
    await app.clock?.runFor(300);
    expect(app.accessibility(picker)?.expanded).toBe(false);
    await app.clock?.runFor(1700);
    expect(app.count(hint)).toBe(shown);
  });

  test("shows React's texts", async () => {
    const app = await openUnit("draft-branch-picker");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the trigger names the branch, or says Branch without one, and marks uncommitted changes", async () => {
    const app = await openUnit("draft-branch-picker");
    expect(app.accessibility("id:branch-picker")?.label).toBe("main");
    expect(app.accessibility("id:branch-picker-no-label")?.label).toBe(t("chat.chatInput.branch"));
    expect(app.count(`label:${t("chat.draftDirtyNotice.label")}`)).toBe(1);
    expect(app.count(`label:${t("sessions.sidebar.group.space")}`)).toBe(1);
  });

  test("opening refreshes once and lists root, worktrees and spaces under their headings", async () => {
    const app = await openUnit("draft-branch-picker");
    await app.press("id:branch-picker");
    await app.waitFor("id:branch-picker-panel");
    expect(probeCount(app, "branch-picker-refresh")).toBe(1);
    const texts = app.texts();
    for (const text of [t("chat.chatInput.projectRoot"), t("chat.chatInput.worktrees"), t("spaces.picker.section"), "fix/login-redirect", "⏳ feature/new-thing", "Review space"]) {
      expect(texts).toContain(text);
    }
  });

  test("search filters the rows and says when nothing matches", async () => {
    const app = await openUnit("draft-branch-picker");
    await app.type(`id:${OPEN}-panel-search`, "login");
    expect(app.texts()).toContain("fix/login-redirect");
    expect(app.texts()).not.toContain("feature/sidebar-badges");
    await app.type(`id:${OPEN}-panel-search`, "zzzz");
    await app.waitFor(`id:${OPEN}-panel-empty`);
    expect(app.texts()).toContain(t("chat.chatInput.draftPicker.noBranchesFound"));
    await app.keyboard.press("enter");
    expect(probeCount(app, `${OPEN}-select`)).toBe(0);
    await app.keyboard.press("escape");
    await app.waitFor(`id:${OPEN}-panel`, { state: "gone" });
    await app.press(`id:${OPEN}`);
    await app.waitFor(`id:${OPEN}-panel-search`);
    expect(app.texts()).toContain("feature/sidebar-badges");
  });

  for (const [next, previous] of [["down", "up"], ["ctrl+n", "ctrl+p"]]) {
    test(`${next} and ${previous} move the highlight and return focus after a pick`, async () => {
      const app = await openUnit("draft-branch-picker");
      await app.waitFor(`id:${OPEN}-panel`);
      expect(app.accessibility(`id:${OPEN}-panel-search`)?.role).toBe("combobox");
      expect(app.accessibility(`id:${OPEN}-panel-row-1`)?.selected).toBe(true);
      await app.keyboard.press(next);
      expect(app.accessibility(`id:${OPEN}-panel-row-3`)?.selected).toBe(true);
      await app.keyboard.press(previous);
      expect(app.accessibility(`id:${OPEN}-panel-row-1`)?.selected).toBe(true);
      await app.keyboard.press(next);
      await app.keyboard.press("enter");
      expect(probeCount(app, `${OPEN}-select:/work/app-worktrees/sidebar-badges`)).toBe(1);
      await app.waitUntil(() => probeCount(app, "branch-picker-composer-focus") > 0);
    });
  }

  test("a row press picks it once; the create actions run their action once", async () => {
    const app = await openUnit("draft-branch-picker");
    await app.press(`id:${OPEN}-panel-row-3`);
    expect(probeCount(app, `${OPEN}-select:/work/app-worktrees/sidebar-badges`)).toBe(1);
    await app.press("id:branch-picker");
    await app.press("id:branch-picker-panel-new-space");
    expect(probeCount(app, "branch-picker-space")).toBe(1);
    expect(probeCount(app, "branch-picker-select")).toBe(0);
  });

  for (const [label, action] of [[t("chat.chatInput.worktreeQuick"), "quick"], [t("chat.chatInput.worktreeCustom"), "custom"]] as const) {
    test(`${action} remains available while filtering and does not select the active branch`, async () => {
      const app = await openUnit("draft-branch-picker");
      await app.type(`id:${OPEN}-panel-search`, "login");
      expect(app.accessibility(`label:${label}`)?.role).toBe("button");
      await app.press(`label:${label}`);
      expect(probeCount(app, `${OPEN}-${action}`)).toBe(1);
      expect(probeCount(app, `${OPEN}-select`)).toBe(0);
    });
  }

  test("the shortcut reveals a selected row deep in a bounded list and keeps its value", async () => {
    const app = await openUnit("draft-branch-picker", { width: 460, height: 940 });
    await app.keyboard.press("mod+b");
    const target = "id:branch-picker-deep-panel-row-303";
    await app.waitFor(target);
    expect(app.accessibility(target)?.selected).toBe(true);
    expect(app.shows("id:branch-picker-deep-panel-row-1")).toBe(false);
    await app.keyboard.press("enter");
    expect(probeCount(app, `branch-picker-deep-select:${longDraftBranchWorktrees[300].value}`)).toBe(1);
  });

  test("keyboard and search can reach worktrees outside the mounted list", async () => {
    const app = await openUnit("draft-branch-picker", { width: 460, height: 940 });
    await app.press("id:branch-picker-list");
    const search = "id:branch-picker-list-panel-search";
    await app.waitFor(search);
    expect(app.shows("id:branch-picker-list-panel-row-63")).toBe(false);
    for (let step = 0; step < 60; step += 1) await app.keyboard.press("down");
    await app.waitFor("id:branch-picker-list-panel-row-62");
    await app.keyboard.press("enter");
    expect(probeCount(app, `branch-picker-list-select:${longDraftBranchWorktrees[59].value}`)).toBe(1);
    await app.press("id:branch-picker-list");
    await app.waitFor(search);
    await app.type(search, "branch-449");
    await app.keyboard.press("enter");
    expect(probeCount(app, `branch-picker-list-select:${longDraftBranchWorktrees[449].value}`)).toBe(1);
  });

  test("a machine picker offers its root, remote worktrees and remote creation", async () => {
    const app = await openUnit("draft-branch-picker", { width: 460, height: 940 });
    await app.press("id:branch-picker-remote");
    await app.waitFor("id:branch-picker-remote-panel-search");
    expect(app.texts()).toContain("Starts in a new worktree on island");
    expect(app.texts()).toContain("fix-login-remote");
    expect(app.count("id:branch-picker-remote-panel-new-space")).toBe(0);
    await app.type("id:branch-picker-remote-panel-search", "fix");
    expect(app.shows("id:branch-picker-remote-panel-row-3")).toBe(false);
    await app.press(`label:${t("chat.chatInput.machines.worktreeQuickOn", { machine: "island" })}`);
    expect(probeCount(app, "branch-picker-remote-create:quick:/nodes/sample/app")).toBe(1);
    expect(probeCount(app, "branch-picker-remote-select")).toBe(0);
  });
});
