import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { mobileSectionCases, mobileSectionProject } from "../../src/ui/mobile-section-rows.states";
import reactDark from "../../units/mobile-section-rows/react.dark.layout.json";
import reactLight from "../../units/mobile-section-rows/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactText } from "../helpers/react-text";

const unit = "mobile-section-rows";
const target = (part: string) => `id:${unit}-${part}`;
const openCase = (part: string) => openUnit(unit, {}, { case: `${unit}-${part}` });
const projectLabel = { label: mobileSectionProject.label };

type ReferenceRow = { testID?: string; bounds: { height: number }; background?: string | null; text?: string | null };

describe("mobile sidebar section rows", () => {
  for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`rows match React in ${colorScheme}`, async () => {
      const app = await openUnit(unit, { colorScheme });
      for (const { id } of mobileSectionCases()) {
        const row: ReferenceRow | undefined = reference.nodes.find((node: ReferenceRow) => node.testID === id);
        const actual = app.layout(`id:${id}`);
        expect(row).toBeDefined();
        expectReactBox({ id: row?.testID, height: actual?.height }, { id: row?.testID, height: row?.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: row?.background });
        if (row?.text) expectReactText(app.texts(), row.text.trim());
      }
    });
  }

  for (const part of ["zone", "projects", "group", "folder"] as const) {
    test(`${part} is an expandable button and can be activated by keyboard`, async () => {
      const app = await openCase(part);
      expect(app.accessibility(target(part))?.role).toBe("button");
      expect(app.accessibility(target(part))?.name.length).toBeGreaterThan(0);
      expect(app.accessibility(target(part))?.expanded).toBe(true);
      await app.keyboard.press("tab");
      await app.keyboard.press("enter");
      expect(app.accessibility(target(part))?.expanded).toBe(false);
      expect(probeCount(app, `${unit}-${part}-toggle`)).toBe(1);
      if (part === "group") expect(probeCount(app, `${unit}-group:main`)).toBe(1);
      if (part === "folder") expect(probeCount(app, `${unit}-folder:folder-1`)).toBe(1);
      await app.press(target(part));
      expect(app.accessibility(target(part))?.expanded).toBe(true);
      expect(probeCount(app, `${unit}-${part}-toggle`)).toBe(2);
    });
  }

  for (const [part, label] of [["group-empty", "Main"], ["folder-empty", "Release"]] as const) {
    test(`${part} keeps its name and ignores activation`, async () => {
      const app = await openCase(part);
      const row = app.accessibility(target(part));
      expect(row?.role).toBe("button");
      expect(row?.name).toBe(label);
      expect(row?.disabled).toBe(false);
      expect(row?.expanded ?? null).toBe(null);
      await app.keyboard.press("tab");
      await app.keyboard.press("enter");
      await app.press(target(part));
      expect(probeCount(app, `${unit}-${part}-toggle`)).toBe(0);
    });
  }

  test("project controls dispatch their own actions", async () => {
    const app = await openCase("project");
    expect(app.accessibility(target("project-toggle"))?.name).toBe(t("sessions.sidebar.group.collapseAria", projectLabel));
    expect(app.accessibility(target("project-new-worktree"))?.name).toBe(t("sessions.sidebar.project.actions.newWorktree"));
    expect(app.accessibility(target("project-new-session"))?.name).toBe(t("mobile.sessions.newSessionInProjectAria", projectLabel));
    for (const part of ["project-toggle", "project-new-worktree", "project-new-session"]) {
      expect(app.accessibility(target(part))?.role).toBe("button");
      await app.press(target(part));
    }
    expect(app.accessibility(target("project-toggle"))?.expanded).toBe(false);
    expect(probeCount(app, `${unit}-project-toggle`)).toBe(1);
    expect(probeCount(app, `${unit}-project-new-worktree:${mobileSectionProject.id}`)).toBe(1);
    expect(probeCount(app, `${unit}-project-new-session`)).toBe(1);
  });

  test("the project context menu opens and closes without starting a session", async () => {
    const app = await openCase("project");
    await app.rightClick(target("project-new-session"));
    await app.waitFor(target("project-menu-new-lead"));
    const lead = app.accessibility(target("project-menu-new-lead"));
    expect(lead?.role).toBe("menuitem");
    expect(lead?.name).toBe(t("sessions.sidebar.project.actions.newLead"));
    expect(app.accessibility(target("project-menu-new-session"))?.name).toBe(t("sessions.sidebar.project.actions.newSession"));
    await app.keyboard.press("escape");
    await app.rightClick(target("project-new-session"));
    await app.press(target("project-menu-new-lead"));
    expect(probeCount(app, `${unit}-project-new-lead`)).toBe(1);
    expect(probeCount(app, `${unit}-project-new-session`)).toBe(0);
  });

  test("swiping a project reveals the two actions; the first row press dismisses them", async () => {
    const app = await openCase("project-ready-to-swipe");
    const remove = t("mobile.sessions.removeProjectAria", projectLabel);
    expect(app.count(`role:button[${remove}]`)).toBe(0);
    await app.touch([{ id: 1, actions: [
      { type: "down", target: target("project-ready-to-swipe-toggle"), position: { x: 100, y: 20 } },
      { type: "move", position: { x: 200, y: 20 } },
      { type: "up" },
    ] }]);
    expect(app.accessibility(target("project-ready-to-swipe-remove"))?.name).toBe(remove);
    await app.press(target("project-ready-to-swipe-toggle"));
    expect(probeCount(app, `${unit}-project-ready-to-swipe-toggle`)).toBe(0);
    expect(app.count(`role:button[${remove}]`)).toBe(0);
    await app.press(target("project-ready-to-swipe-toggle"));
    expect(probeCount(app, `${unit}-project-ready-to-swipe-toggle`)).toBe(1);
  });

  test("removal requires confirmation; edit receives the project ID", async () => {
    const remove = await openCase("project-revealed");
    await remove.press(target("project-revealed-remove"));
    expect(remove.accessibility(target("project-revealed-remove"))?.name).toBe(t("mobile.sessions.confirmRemoveProjectAria", projectLabel));
    expect(probeCount(remove, `${unit}-project-revealed-removed`)).toBe(0);
    await remove.press(target("project-revealed-remove"));
    expect(probeCount(remove, `${unit}-project-revealed-removed`)).toBe(1);

    const edit = await openCase("project-revealed");
    expect(edit.accessibility(target("project-revealed-edit"))?.name).toBe(t("mobile.sessions.editProjectAria", projectLabel));
    await edit.press(target("project-revealed-edit"));
    expect(probeCount(edit, `${unit}-project-revealed-edit:${mobileSectionProject.id}`)).toBe(1);
    expect(probeCount(edit, `${unit}-project-revealed-removed`)).toBe(0);
  });

  test("load, access, and trust rows expose only the applicable actions", async () => {
    const app = await openUnit(unit);
    expect(app.count(target("loading-retry"))).toBe(0);
    expect(app.count(target("permission-denied-no-grant-grant"))).toBe(0);
    expect(app.count(target("trust-paused-retry"))).toBe(0);
    expect(app.count(target("trust-paused-no-path-review-trust"))).toBe(0);
    expect(app.texts()).toContain(t("sessions.sidebar.group.empty.machineFolderFailed", { machine: "Workshop" }));
    for (const [part, label, called] of [
      ["load-failed-retry", "sessions.sidebar.group.empty.retry", "load-failed-retry"],
      ["permission-denied-grant", "sessions.sidebar.group.empty.grantAccess", "permission-denied-grant"],
      ["trust-paused-review-trust", "sessions.sidebar.group.empty.reviewTrust", "trust-paused:/workspace/openchamber"],
    ] as const) {
      expect(app.accessibility(target(part))?.role).toBe("button");
      expect(app.accessibility(target(part))?.name).toBe(t(label));
      await app.press(target(part));
      expect(probeCount(app, `${unit}-${called}`)).toBe(1);
    }
  });
});
