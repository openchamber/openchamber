import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { worktreeSectionContentStates } from "../../src/ui/worktree-section-content.states";
import reactDark from "../../units/worktree-section-content/react.dark.layout.json";
import reactLight from "../../units/worktree-section-content/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const partIds = worktreeSectionContentStates.flatMap(({ id }) => [id, `${id}-state`]);
const openRows = () => openUnit("worktree-section-content", {}, { rows: "true" });

describe("WorktreeSectionContent", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("worktree-section-content", { colorScheme: scheme });
      for (const id of partIds) {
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

  test("shows React's texts", async () => {
    const app = await openUnit("worktree-section-content");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("without a project it asks for one, and a project without worktrees says it has none", async () => {
    const app = await openUnit("worktree-section-content");
    const texts = app.texts();
    expect(texts).toContain(t("settings.openchamber.worktrees.state.selectProject"));
    expect(texts).toContain(t("settings.openchamber.worktrees.list.empty"));
    expect(texts).toContain(t("settings.openchamber.worktrees.list.title"));
  });

  test("loading and a folder outside git each say so", async () => {
    const app = await openRows();
    const texts = app.texts();
    expect(texts).toContain(t("settings.openchamber.worktrees.list.loading"));
    expect(texts).toContain(t("settings.openchamber.worktrees.state.gitOnly"));
  });

  test("each worktree shows its label, branch or detached head and its path, and its delete button names it", async () => {
    const app = await openRows();
    const texts = app.texts();
    expect(texts).toContain("Sidebar sync");
    expect(texts).toContain(t("settings.openchamber.worktrees.list.detachedHead"));
    expect(texts).toContain("~/app-worktrees/sidebar");
    expect(app.accessibility("id:worktrees-rows-worktree-0-delete")).toMatchObject({
      role: "button",
      label: t("settings.openchamber.worktrees.list.deleteWorktreeAria", { name: "feature/sidebar" }),
    });
    await app.press("id:worktrees-rows-worktree-0-delete");
    expect(probeCount(app, "delete:/work/app-worktrees/sidebar")).toBe(1);
  });

  test("delete buttons stay hidden until hover on a desktop and show on a phone", async () => {
    const app = await openRows();
    expect(app.viewStyle("id:worktrees-rows-worktree-0-delete")?.opacity).toBe(0);
    expect(app.viewStyle("id:worktrees-mobile-worktree-0-delete")?.opacity).toBe(1);
    await app.hover("id:worktrees-rows-worktree-0");
    expect(app.viewStyle("id:worktrees-rows-worktree-0-delete")?.opacity).toBe(1);
  });

  test("an archived worktree restores and deletes once, and a busy one takes no press", async () => {
    const app = await openRows();
    expect(app.texts()).toContain(t("settings.openchamber.worktrees.archived.title"));
    expect(app.texts()).toContain("feature/old · ~/app-worktrees/old");
    expect(app.accessibility("id:worktrees-rows-archive-0-restore")?.label).toBe(t("sessions.archive.worktree.restoreAria", { label: "Old experiment" }));
    await app.press("id:worktrees-rows-archive-0-restore");
    expect(probeCount(app, "restore:a1")).toBe(1);
    await app.press("id:worktrees-rows-archive-0-delete");
    expect(probeCount(app, "delete-archive:a1")).toBe(1);
    await expect(app.press("id:worktrees-rows-archive-1-restore")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await expect(app.press("id:worktrees-rows-archive-1-delete")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "restore:a2")).toBe(0);
  });
});
