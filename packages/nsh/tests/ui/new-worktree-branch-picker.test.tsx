import { describe, expect, test } from "nsh/test";
import type { App, AccessibilityNode } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { newWorktreeBranchPickerStates } from "../../src/ui/new-worktree-branch-picker.states";
import reactDark from "../../units/new-worktree-branch-picker/react.dark.layout.json";
import reactLight from "../../units/new-worktree-branch-picker/react.light.layout.json";
import { withoutTriggerSheen } from "../helpers/react-box";
import { openUnit, probeCount } from "../helpers/open-unit";
import type { ReferenceDump } from "../helpers/reference-a";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";

const unit = "new-worktree-branch-picker";
const searchLabel = t("session.newWorktree.searchBranches");
const desktopSearch = "id:branch-empty-command-root";
const desktopInput = `${desktopSearch} >> label:${searchLabel} >> nth=0`;
const firstMatch = "id:branch-empty-command-feature/one";
const secondMatch = "id:branch-empty-command-feature/two";

async function openPicker(app: App, id: string, mobile = false) {
  await app.press(`id:${id}`);
  await app.waitFor(`id:${id}-${mobile ? "dialog" : "command-root"}`);
}

function assertHighlight(app: App, active: string, inactive: string) {
  expect(app.viewStyle(active)?.backgroundColor).toMatch(/^#[0-9a-f]{6,8}$/i);
  expect(app.viewStyle(inactive)?.backgroundColor ?? null).toBe(null);
}

function accessibilityNodes(node: AccessibilityNode | null): AccessibilityNode[] {
  return node ? [node, ...node.children.flatMap(accessibilityNodes)] : [];
}

describe("NewWorktreeBranchPicker", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", withoutTriggerSheen(reactDark, (id) => !id.startsWith("branch-mobile"))]] as const) {
    test(`every closed trigger and label match React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const reference: ReferenceDump = react;
      const ids = newWorktreeBranchPickerStates.flatMap(({ id }) => [id, `${id}-label`]);
      for (const id of ids) {
        expect(reference.nodes.filter((node) => node.testID === id)).toHaveLength(1);
        expect(app.count(`id:${id}`)).toBe(1);
      }
      expectHeightsAndFills(app, reference, ids);
      await expectHoverFill(app, reference, "branch-empty");
    });
  }

  test("every fixture label displays the text React renders", async () => {
    const app = await openUnit(unit);
    for (const { id } of newWorktreeBranchPickerStates) {
      const label = reactLight.nodes.find((node: { testID: string | null }) => node.testID === `${id}-label`);
      expect(label?.text).toBeTruthy();
      expect(app.texts()).toContain(label?.text);
    }
  });

  test("every trigger is a button named by its value or translated placeholder", async () => {
    const app = await openUnit(unit);
    for (const state of newWorktreeBranchPickerStates) {
      const name = state.value || t(state.placeholderKey);
      expect(app.accessibility(`id:${state.id}`)).toMatchObject({
        role: "button", name, disabled: state.disabled ?? false,
      });
      expect(app.texts()).toContain(name);
    }
  });

  test("the dropdown groups local and remote branches and puts remote defaults first", async () => {
    const app = await openUnit(unit);
    await openPicker(app, "branch-defaults");
    const root = "id:branch-defaults-command";
    expect(app.accessibility("id:branch-defaults")?.expanded).toBe(true);
    const headings = [
      t("session.newWorktree.defaultBranches"),
      t("session.newWorktree.localBranches"),
      t("session.newWorktree.remoteBranches"),
    ];
    const positions = headings.map((heading) => app.layout(`${root}-group-${heading}`)?.y);
    expect(positions.every((position) => position !== undefined)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => Number(a) - Number(b)));
    expect(app.count(`${root}-remotes/origin/main`)).toBe(1);

    const controls = accessibilityNodes(app.accessibility(`${root}-root`));
    expect(controls.some(({ role }) => role === "listbox")).toBe(true);
    expect(controls.find(({ name }) => name === "origin/main")).toMatchObject({ role: "option", disabled: false });
    expect(controls.find(({ name }) => name === searchLabel)).toMatchObject({ disabled: false });
  });

  test("hover highlights a remote option and pressing it reports its value and label once", async () => {
    const app = await openUnit(unit);
    await openPicker(app, "branch-empty");
    const remote = "id:branch-empty-command-remotes/origin/fix/sidebar-sync";
    await app.hover(remote);
    assertHighlight(app, remote, "id:branch-empty-command-main");
    await app.press(remote);
    await app.waitFor(desktopSearch, { state: "gone" });
    expect(probeCount(app, "branch-empty:select:remotes/origin/fix/sidebar-sync:origin/fix/sidebar-sync")).toBe(1);
    expect(app.accessibility("id:branch-empty")).toMatchObject({
      expanded: false, name: "remotes/origin/fix/sidebar-sync",
    });
  });

  for (const [down, up] of [["down", "up"], ["ctrl+n", "ctrl+p"], ["ctrl+j", "ctrl+k"]] as const) {
    test(`${down}/${up} move the highlight and Return chooses without taking focus from search`, async () => {
      const app = await openUnit(unit);
      await openPicker(app, "branch-empty");
      await app.type(desktopSearch, "feature");
      await app.waitFor(`id:branch-empty-command-group-${t("session.newWorktree.matchingBranches")}`);
      assertHighlight(app, firstMatch, secondMatch);
      await app.keyboard.press(down);
      assertHighlight(app, secondMatch, firstMatch);
      expect(app.value(desktopInput)).toBe("feature");
      await app.keyboard.press(up);
      assertHighlight(app, firstMatch, secondMatch);
      await app.keyboard.press("return");
      await app.waitFor(desktopSearch, { state: "gone" });
      expect(probeCount(app, "branch-empty:select:feature/one:feature/one")).toBe(1);
    });
  }

  test("group jumps and boundary keys keep the highlight in the command list", async () => {
    const app = await openUnit(unit);
    await openPicker(app, "branch-defaults");
    const root = "id:branch-defaults-command";
    const first = `${root}-remotes/origin/main`;
    const local = `${root}-main`;
    const last = `${root}-remotes/origin/fix/sidebar-sync`;
    await app.keyboard.press("home");
    assertHighlight(app, first, local);
    await app.keyboard.press("alt+down");
    assertHighlight(app, local, first);
    await app.keyboard.press("alt+up");
    assertHighlight(app, first, local);
    await app.keyboard.press("end");
    assertHighlight(app, last, first);
    await app.keyboard.press("meta+up");
    assertHighlight(app, first, last);
    await app.keyboard.press("meta+down");
    assertHighlight(app, last, first);
  });

  test("Tab and Enter open the dropdown, autofocus search and restore trigger focus on Escape", async () => {
    const app = await openUnit(unit);
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    await app.waitFor(desktopSearch);
    await app.keyboard.press("f");
    expect(app.value(desktopInput)).toBe("f");
    await app.keyboard.press("escape");
    await app.waitFor(desktopSearch, { state: "gone" });
    expect(app.storage()["__probe__"] ?? "").toBe("");
    await app.keyboard.press("return");
    await app.waitFor(desktopSearch);
    expect(app.value(desktopInput)).toBe("");
  });

  test("a pointer-opened dropdown also autofocuses search", async () => {
    const app = await openUnit(unit);
    await openPicker(app, "branch-empty");
    await app.keyboard.press("f");
    expect(app.value(desktopInput)).toBe("f");
    await app.keyboard.press("escape");
    await app.waitFor(desktopSearch, { state: "gone" });
  });

  test("Space opens the focused trigger and Escape dismisses the phone sheet", async () => {
    const app = await openUnit(unit);
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    await app.waitFor(desktopSearch);
    await app.keyboard.press("escape");
    await app.waitFor(desktopSearch, { state: "gone" });
    await openPicker(app, "branch-mobile", true);
    await app.keyboard.press("escape");
    await app.waitFor("id:branch-mobile-dialog", { state: "gone" });
    expect(app.storage()["__probe__"] ?? "").toBe("");
  });

  test("the desktop list can browse past the initial view and search for the last remote branch", async () => {
    const app = await openUnit(unit);
    await openPicker(app, "branch-many");
    const root = "id:branch-many-command-root";
    const last = "id:branch-many-command-remotes/origin/branch-449";
    expect(app.texts()).not.toContain("Next");
    expect(app.layout(last)?.clipped ?? true).toBe(true);
    const later = "id:branch-many-command-remotes/origin/branch-060";
    expect(app.layout(later)?.clipped ?? true).toBe(true);
    await app.scroll("role:listbox", 1800);
    await app.waitUntil(() => app.layout(later)?.clipped === false);
    await app.keyboard.press("end");
    await app.waitUntil(() => app.layout(last)?.clipped === false);
    await app.type(root, "branch-449");
    await app.waitFor(last);
    expect(app.layout(last)?.clipped).toBe(false);
    await app.keyboard.press("return");
    expect(probeCount(app, "branch-many:select:remotes/origin/branch-449:origin/branch-449")).toBe(1);
  });

  test("the phone mounts 200 branches, grows by 200 near the end and can choose the final row", async () => {
    const app = await openUnit(unit);
    await openPicker(app, "branch-mobile-many", true);
    const scroll = "id:branch-mobile-many-scroll";
    const row = (index: number) => `id:branch-mobile-many-row-remotes/origin/branch-${index}`;
    expect(app.layout(row(196))).not.toBeNull();
    expect(app.layout(row(197))).toBeNull();
    await app.scroll(scroll, 10000);
    await app.waitUntil(() => app.layout(row(396)) !== null);
    expect(app.layout(row(397))).toBeNull();
    const search = "id:branch-mobile-many-search";
    await app.type(search, "branch-449");
    await app.waitFor(row(449));
    await app.clear(search);
    expect(app.layout(row(196))).not.toBeNull();
    expect(app.layout(row(197))).toBeNull();
    await app.scroll(scroll, 10000);
    await app.waitUntil(() => app.layout(row(396)) !== null);
    await app.scroll(scroll, 10000);
    await app.waitUntil(() => app.layout(row(449)) !== null);
    await app.scroll(scroll, 10000);
    await app.press(row(449));
    await app.waitFor("id:branch-mobile-many-dialog", { state: "gone" });
    expect(probeCount(app, "branch-mobile-many:select:remotes/origin/branch-449:origin/branch-449")).toBe(1);
    await openPicker(app, "branch-mobile-many", true);
    expect(app.layout(row(196))).not.toBeNull();
    expect(app.layout(row(197))).toBeNull();
  });

  test("loading masks existing branches, and empty and no-match messages differ in both layouts", async () => {
    const app = await openUnit(unit);
    for (const prefix of ["branch", "branch-mobile"]) {
      const mobile = prefix === "branch-mobile";
      const close = async () => {
        if (mobile) await app.press("id:panel-close");
        else await app.keyboard.press("escape");
      };
      for (const [state, key] of [
        ["loading", "session.newWorktree.loadingBranches"],
        ["none", "session.newWorktree.noBranchesFound"],
      ] as const) {
        const id = `${prefix}-${state}`;
        const status = `id:${id}-${mobile ? "status" : "command-empty"}`;
        await openPicker(app, id, mobile);
        await app.waitFor(status);
        expect(app.texts()).toContain(t(key));
        expect(app.count(`id:${id}-${mobile ? "row" : "command"}-main`)).toBe(0);
        await close();
        await app.waitFor(status, { state: "gone" });
      }
      const id = mobile ? prefix : "branch-empty";
      await openPicker(app, id, mobile);
      await app.type(mobile ? `id:${id}-search` : desktopSearch, "zzzz");
      const status = `id:${id}-${mobile ? "status" : "command-empty"}`;
      await app.waitFor(status);
      expect(app.texts()).toContain(t("session.newWorktree.noMatchingBranches"));
      await close();
      await app.waitFor(status, { state: "gone" });
    }
    expect(app.storage()["__probe__"] ?? "").toBe("");
  });

  test("disabled triggers cannot open a dropdown or sheet", async () => {
    const app = await openUnit(unit);
    for (const id of ["branch-disabled", "branch-mobile-disabled"]) {
      expect(app.enabled(`id:${id}`)).toBe(false);
      await expect(app.press(`id:${id}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(app.count(`id:${id}-command-root`) + app.count(`id:${id}-dialog`)).toBe(0);
    }
    expect(app.storage()["__probe__"] ?? "").toBe("");
    for (let index = 0; index < 4; index += 1) await app.keyboard.press("tab");
    await app.keyboard.press("return");
    await app.waitFor("id:branch-loading-command-empty");
    await app.keyboard.press("escape");
    await app.waitFor("id:branch-loading-command-empty", { state: "gone" });
    for (let index = 0; index < 6; index += 1) await app.keyboard.press("tab");
    await app.keyboard.press("return");
    await app.waitFor("id:branch-mobile-loading-status");
  });

  test("the phone sheet has a named dialog, manual search focus, a Close button and branch buttons", async () => {
    const app = await openUnit(unit);
    await openPicker(app, "branch-mobile", true);
    const dialog = "id:branch-mobile-dialog";
    const search = "id:branch-mobile-search";
    const input = `${search} >> label:${searchLabel} >> nth=0`;
    expect(app.accessibility(dialog)).toMatchObject({ role: "dialog", name: t("session.newWorktree.selectSourceBranch") });
    expect(app.accessibility("id:panel-close")).toMatchObject({ role: "button", name: t("dialog.common.actions.close"), disabled: false });
    expect(app.accessibility(`label:${searchLabel} >> nth=0`)).toMatchObject({ name: searchLabel, disabled: false });
    expect(app.accessibility("id:branch-mobile-row-feature/one")).toMatchObject({ role: "button", name: "feature/one", disabled: false });
    assertHighlight(app, "id:branch-mobile-row-feature/one-surface", "id:branch-mobile-row-feature/two-surface");
    await app.keyboard.press("f");
    expect(app.value(input)).toBe("");
    await app.type(search, "feature");
    await app.waitFor(`id:branch-mobile-section-${t("session.newWorktree.matchingBranches")}`);
    await app.press("id:branch-mobile-row-feature/two");
    await app.waitFor(dialog, { state: "gone" });
    expect(probeCount(app, "branch-mobile:select:feature/two:feature/two")).toBe(1);
    expect(app.accessibility("id:branch-mobile")?.name).toBe("feature/two");
    await openPicker(app, "branch-mobile", true);
    expect(app.value(input)).toBe("");
    await app.press("id:panel-close");
    await app.waitFor(dialog, { state: "gone" });
  });

  test("the RTL fixture uses the Arabic placeholder and search translation", async () => {
    const app = await openUnit(unit, {}, { state: "branch-rtl" });
    await app.waitFor("id:branch-rtl");
    expect(app.accessibility("id:branch-rtl")?.name).toBe("اختر فرعًا…");
    await openPicker(app, "branch-rtl");
    expect(app.accessibility("label:البحث في الفروع… >> nth=0")).not.toBeNull();
  });
});
