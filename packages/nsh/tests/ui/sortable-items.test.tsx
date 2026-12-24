import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { projectMenuKeys, sortableItemsStates } from "../../src/ui/sortable-items.states";
import interactions from "../../units/sortable-items/interactions.json";
import reactDark from "../../units/sortable-items/react.dark.layout.json";
import reactLight from "../../units/sortable-items/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const parts = ["header", "toggle", "label", "new-worktree", "menu-button", "new-session", "child", "status"];

const REPO = "sortable-items-repo";
const ALWAYS = "sortable-items-always";
const MENU = "sortable-items-menu-open";

async function play(app: App, id: string) {
  const scene = interactions.find((entry) => entry.id === id);
  if (!scene) throw new Error(`Missing interaction: ${id}`);
  for (const step of scene.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("SortableProjectItem", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("sortable-items", { colorScheme: scheme });
      await app.waitFor("id:sortable-items-missing-folder-folder-missing");
      const required = new Set(sortableItemsStates.flatMap((state) => {
        const { id, props } = state;
        return [
          id, `${id}-frame`, `${id}-child`,
          ...(props.hideHeader ? [] : ["header", "toggle", "label"].map((part) => `${id}-${part}`)),
          ...(state.folderMissing ? [`${id}-folder-missing`] : []),
          ...(props.menuOpen ? projectMenuKeys(state).map((key) => `${id}-menu-${key}`) : []),
        ];
      }));
      const ids = new Set([...required, ...sortableItemsStates.flatMap(({ id }) => parts.map((part) => `${id}-${part}`))]);
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          if (required.has(id)) throw new Error(`Missing React layout for ${id}`);
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expect(app.count(`id:${id}`)).toBe(expected.bounds.height === 0 ? 0 : 1);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("sortable-items");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the header toggles its project and names its controls", async () => {
    const app = await openUnit("sortable-items");
    await play(app, "sortable-items-repo-toggle");
    expect(probeCount(app, `${REPO}:toggle`)).toBe(1);
    expect(app.accessibility(`id:${REPO}-toggle`)?.role).toBe("button");
    expect(app.accessibility(`id:${REPO}-toggle`)?.expanded).toBe(true);
    expect(app.accessibility(`id:${ALWAYS}-toggle`)?.expanded).toBe(false);
    expect(app.accessibility(`id:${ALWAYS}-new-worktree`)?.label).toBe("New worktree");
    expect(app.accessibility(`id:${ALWAYS}-menu-button`)?.label).toBe("Project menu");
    expect(app.accessibility(`id:${ALWAYS}-new-session`)?.label).toBe("New draft session");
    expect(app.accessibility("id:sortable-items-mobile-new-session")?.label).toBe("New session");
  });

  test("the header's actions call their handlers once", async () => {
    const app = await openUnit("sortable-items");
    await play(app, "sortable-items-always-worktree");
    await play(app, "sortable-items-always-session");
    expect([probeCount(app, `${ALWAYS}:new-worktree`), probeCount(app, `${ALWAYS}:new-session`), probeCount(app, `${ALWAYS}:toggle`)]).toEqual([1, 1, 0]);
  });

  test("hover reveals the hidden actions of a desktop header", async () => {
    const app = await openUnit("sortable-items");
    expect(app.viewStyle(`id:${REPO}-new-session`)?.opacity).toBe(0);
    await play(app, "sortable-items-repo-actions-visible");
    expect(app.viewStyle(`id:${REPO}-new-session`)?.opacity).toBe(1);
    expect(app.viewStyle(`id:${ALWAYS}-new-session`)?.opacity).toBe(1);
  });

  test("the project menu lists its actions in React's order and runs the chosen one", async () => {
    const app = await openUnit("sortable-items", {}, { state: MENU });
    const state = sortableItemsStates.find((candidate) => candidate.id === MENU);
    if (!state) throw new Error("missing state");
    const ys = projectMenuKeys(state).map((key) => {
      const layout = app.layout(`id:${MENU}-menu-${key}`);
      if (!layout) throw new Error(`Missing menu item: ${key}`);
      return layout.y;
    });
    expect(ys.every((y, index) => y >= 0 && (index === 0 || y > ys[index - 1]))).toBe(true);
    for (const text of ["New lead", "Manage worktrees", "Copy path", "Close project"]) expect(app.texts()).toContain(text);
    await play(app, "sortable-items-copy-path");
    await app.waitUntil(() => probeCount(app, `${MENU}:copy:/Users/me/projects/openchamber`) === 1);
    expect(probeCount(app, `${MENU}:menu-key:none`)).toBe(1);
  });

  test("the menu button opens the project menu through the shared menu key", async () => {
    const app = await openUnit("sortable-items", {}, { state: ALWAYS });
    await play(app, "sortable-items-edit");
    expect(probeCount(app, `${ALWAYS}:menu-key:project:proj-always`)).toBe(1);
    expect(probeCount(app, `${ALWAYS}:edit`)).toBe(1);
  });

  test("a right click opens the same actions, unless directory controls are hidden", async () => {
    const app = await openUnit("sortable-items", {}, { state: REPO });
    await app.rightClick(`id:${REPO}-header`);
    await app.waitFor(`id:${REPO}-context-archive-all`);
    await app.press(`id:${REPO}-context-archive-all`);
    expect(probeCount(app, `${REPO}:archive-all`)).toBe(1);
    const chats = await openUnit("sortable-items", {}, { state: "sortable-items-chats" });
    await chats.rightClick("id:sortable-items-chats-header");
    await chats.wait(100);
    expect(chats.count("id:sortable-items-chats-context-new-lead")).toBe(0);
  });

  test("hidden directory controls drop the menu button and the worktree action", async () => {
    const app = await openUnit("sortable-items");
    expect(app.count("id:sortable-items-chats-menu-button")).toBe(0);
    expect(app.count("id:sortable-items-chats-new-worktree")).toBe(0);
    expect(app.count("id:sortable-items-no-create-new-session")).toBe(0);
    expect(app.count("id:sortable-items-hidden-header-header")).toBe(0);
    expect(app.count("id:sortable-items-hidden-header-child")).toBe(1);
  });

  test("the project picker lists the projects and selects one", async () => {
    const id = "sortable-items-picker";
    const app = await openUnit("sortable-items", {}, { state: id });
    expect(app.accessibility(`id:${id}-toggle`)?.label).toBe("Select project, currently openchamber");
    await play(app, "sortable-items-pick");
    expect(probeCount(app, `${id}:select:proj-site`)).toBe(1);
  });

  for (const [kind, id, label] of [
    ["finder", ALWAYS, "Reveal in Finder"],
    ["explorer", "sortable-items-missing-folder", "Show in Explorer"],
    ["other", "sortable-items-generic-reveal", "Show in file manager"],
  ] as const) {
    test(`the reveal entry names ${kind} and calls its handler once`, async () => {
      const app = await openUnit("sortable-items", {}, { state: id });
      await play(app, `sortable-items-reveal-${kind}`);
      expect(app.accessibility(`id:${id}-menu-reveal`)).toMatchObject({ role: "menuitem", name: label });
      if (kind !== "finder") expect(app.count(`id:${id}-menu-source-board`)).toBe(0);
      await app.press(`id:${id}-menu-reveal`);
      expect(probeCount(app, `${id}:reveal`)).toBe(1);
    });
  }

  test("shows the missing-folder warning and opens the board only for a repository with that action", async () => {
    const missing = "sortable-items-missing-folder";
    const folder = await openUnit("sortable-items", {}, { state: missing });
    expect(folder.accessibility(`id:${missing}-folder-missing`)?.name).toBe(t("sessions.sidebar.project.folderMissing"));
    const repo = await openUnit("sortable-items", {}, { state: ALWAYS });
    await play(repo, "sortable-items-source-board");
    expect(probeCount(repo, `${ALWAYS}:source-board`)).toBe(1);
  });

  test("a menu with no reveal handler still offers its remaining actions", async () => {
    const id = "sortable-items-rtl";
    const app = await openUnit("sortable-items", {}, { state: id });
    await play(app, "sortable-items-no-reveal");
    expect(app.count(`id:${id}-menu-reveal`)).toBe(0);
  });
});
