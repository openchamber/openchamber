import "../../../../../../src/host/install";

import { signal } from "nsh";
import { afterEach, beforeEach, describe, expect, test } from "nsh/test";
import { createElement } from "../../../../../../src/state/hooks/react";
import { act, createHookRoot } from "../../../../../../src/state/hooks/roots";

import type { ProjectEntry } from "@/lib/api/types";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionDisplayStore, type ProjectSortOrder } from "@/stores/useSessionDisplayStore";
import { useProjectsInSidebarOrder } from "../../../../../../src/ported/components/session/sidebar/list/useProjectsInSidebarOrder";
import {
  bindNativeSidebarLists,
  type NativeDirectorySessions,
  type NativeSessionRow,
} from "../../../../../../src/ported/components/session/sidebar/nativeSidebarLists";

const projects: ProjectEntry[] = [
  { id: "charlie", path: "/repos/charlie", label: "Charlie", addedAt: 100, lastOpenedAt: 300 },
  { id: "alpha", path: "/repos/alpha", label: "Alpha", addedAt: 400, lastOpenedAt: 400 },
  { id: "delta", path: "/repos/delta", label: "Delta", addedAt: 200, lastOpenedAt: 200 },
  { id: "bravo", path: "/repos/bravo", label: "Bravo", addedAt: 300, lastOpenedAt: 100 },
];

const row = (id: string, directory: string, updated: number): NativeSessionRow => ({
  id, title: id, updated, busy: false, projectId: "global", directory, created: updated, cost: 0,
});

const initialProjects = useProjectsStore.getState();
const initialDisplay = useSessionDisplayStore.getState();

describe("useProjectsInSidebarOrder", () => {
  let root: ReturnType<typeof createHookRoot>;
  let shown: string[] = [];
  let shownList: readonly { id: string }[] = [];
  let renders = 0;
  let unbind: () => void = () => {};
  const nativeSessions = signal<{ entries: NativeDirectorySessions[] }>({ entries: [] });

  let props: { items: readonly { id: string }[]; enabled?: boolean } = { items: [] };
  const Harness = () => {
    renders += 1;
    shownList = useProjectsInSidebarOrder(props.items, props.enabled);
    shown = shownList.map((item) => item.id);
    return null;
  };
  const render = (items: readonly { id: string }[], enabled?: boolean) => act(() => {
    props = { items, enabled };
    root.render(createElement(Harness, {}));
  });
  const seed = (entries: NativeDirectorySessions[]) => act(() => { nativeSessions.set({ entries }); });

  beforeEach(() => {
    root = createHookRoot(null, null);
    renders = 0;
    nativeSessions.set({ entries: [] });
    unbind = bindNativeSidebarLists({ sessions: nativeSessions });
    useProjectsStore.setState({ projects, manualProjectOrder: ["delta", "bravo", "charlie", "alpha"] });
    useSessionDisplayStore.setState({ projectSortOrder: "manual" });
  });

  afterEach(async () => {
    await act(() => { root.unmount(); });
    unbind();
    useProjectsStore.setState(initialProjects, true);
    useSessionDisplayStore.setState(initialDisplay, true);
  });

  test("follows each sidebar sort and re-sorts when the sidebar sort changes", async () => {
    await render(projects);
    expect(shown).toEqual(["delta", "bravo", "charlie", "alpha"]);

    const expected: Array<[ProjectSortOrder, string[]]> = [
      ["a-z", ["alpha", "bravo", "charlie", "delta"]],
      ["z-a", ["delta", "charlie", "bravo", "alpha"]],
      ["date-added", ["alpha", "bravo", "delta", "charlie"]],
      ["recent", ["alpha", "charlie", "delta", "bravo"]],
    ];
    for (const [order, ids] of expected) {
      await act(() => { useSessionDisplayStore.setState({ projectSortOrder: order }); });
      expect(shown).toEqual(ids);
    }
  });

  test("Recent ranks by the newest native session in each project, sub-folders included by path", async () => {
    useSessionDisplayStore.setState({ projectSortOrder: "recent" });
    await render(projects);
    expect(shown).toEqual(["alpha", "charlie", "delta", "bravo"]);

    await seed([
      { directory: "/repos/bravo", items: [row("in-bravo", "/repos/bravo/src", 900)] },
      { directory: "/repos/delta", items: [row("in-delta", "/repos/delta", 500)] },
      { directory: "/tmp/other", items: [row("elsewhere", "/tmp/other", 10_000)] },
    ]);
    expect(shown).toEqual(["bravo", "delta", "alpha", "charlie"]);

    const before = shownList;
    await seed([
      { directory: "/repos/bravo", items: [row("in-bravo", "/repos/bravo/src", 950)] },
      { directory: "/repos/delta", items: [row("in-delta", "/repos/delta", 500)] },
    ]);
    expect(shownList).toBe(before);
  });

  test("entries that are not projects stay first, and a closed list reads nothing", async () => {
    const withChat = [{ id: "chat" }, ...projects];
    useSessionDisplayStore.setState({ projectSortOrder: "recent" });
    await render(withChat, false);
    expect(shown).toEqual(["chat", "charlie", "alpha", "delta", "bravo"]);

    const closedRenders = renders;
    await seed([{ directory: "/repos/bravo", items: [row("in-bravo", "/repos/bravo", 900)] }]);
    expect(renders).toBe(closedRenders);

    await render(withChat, true);
    expect(shown).toEqual(["chat", "bravo", "alpha", "charlie", "delta"]);

    await render(withChat, false);
    expect(shown).toEqual(["chat", "bravo", "alpha", "charlie", "delta"]);
  });

  test("an empty list renders without error", async () => {
    await render([]);
    expect(shown).toEqual([]);
  });
});
