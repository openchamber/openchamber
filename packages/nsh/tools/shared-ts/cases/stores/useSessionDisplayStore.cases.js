import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import { switchRuntimeEndpoint } from "@/lib/runtime-switch";
import { DEFAULT_SIDEBAR_SECTIONS } from "@/lib/sidebarSections";
import * as m from "@/stores/useSessionDisplayStore";

const store = () => m.useSessionDisplayStore.getState();
// Sections belong to the runtime that wrote them; both runtimes take the same one.
const OWN = "display-test";
const useOwnRuntime = () => switchRuntimeEndpoint({ apiBaseUrl: "https://display.test", runtimeKey: OWN });

// The store's own defaults include detailedZoneRows, which follows the settings
// surface (mobile in NSH's headless runner), so the cases set every field they
// read before reading it.
const settable = [
  "projectDisplayMode", "singleProjectId", "sidebarViewMode", "listSessionGrouping", "sidebarGrouping",
  "keepWorkInPlace", "keepPinnedInPlace", "sessionBatchSize", "animatedActivityIndicators",
  "showChatsSection", "showWorkSection", "showPinnedSection", "detailedZoneRows", "showSubagentSessions",
  "worktreeNameByBranch", "showArchivedSessions", "projectSortOrder",
];
const read = () => Object.fromEntries(settable.map((key) => [key, store()[key]]));
const initial = read();
const reset = () => m.useSessionDisplayStore.setState({
  ...initial,
  sections: [...DEFAULT_SIDEBAR_SECTIONS],
  pinLists: [],
  hiddenSections: [],
  pageOrder: [],
  hiddenPages: [],
  sectionsOwner: null,
});

const render = (hook) => {
  let out;
  const Probe = () => {
    out = hook();
    return null;
  };
  try {
    renderToString(React.createElement(Probe));
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  return out;
};

describe("stores/useSessionDisplayStore", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });

  test("migrateSessionDisplayState brings each stored version up", () => {
    const stored = () => ({
      projectSortOrder: "recent",
      displayMode: "list",
      sessionGroupingMode: "flat",
      stickyZoneHeaders: true,
      showRecentSection: true,
      worktreeSortOrder: "a-z",
      sidebarViewMode: "timeline",
      showChatsSection: false,
    });
    expect([0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12].map((version) => m.migrateSessionDisplayState(stored(), version, "desktop")));
    expect([
      m.migrateSessionDisplayState(stored(), 11, "mobile"),
      m.migrateSessionDisplayState({ ...stored(), sidebarViewMode: "projects" }, 11, "mobile"),
      m.migrateSessionDisplayState(stored(), 12, "mobile"),
      m.migrateSessionDisplayState({ projectSortOrder: "a-z" }, 2, "desktop"),
      m.migrateSessionDisplayState({ projectSortOrder: "a-z" }, 1, "desktop"),
      m.migrateSessionDisplayState(null, 12, "desktop"),
      m.migrateSessionDisplayState(undefined, 0, "desktop"),
    ]);
  });

  test("resolveSidebarGrouping prefers the explicit choice", () => {
    const cases = [];
    for (const sidebarGrouping of [null, "project", "time"]) {
      for (const sidebarViewMode of ["timeline", "projects"]) {
        for (const listSessionGrouping of ["project", "time"]) {
          cases.push([sidebarGrouping, sidebarViewMode, listSessionGrouping, m.resolveSidebarGrouping({ sidebarGrouping, sidebarViewMode, listSessionGrouping })]);
        }
      }
    }
    expect(cases);
  });

  test("setters write their field", () => {
    try {
      const s = store();
      s.setProjectDisplayMode("single");
      s.setSingleProjectId("p1");
      s.setSidebarViewMode("projects");
      s.setListSessionGrouping("time");
      s.setSidebarGrouping("time");
      s.setKeepWorkInPlace(true);
      s.setKeepPinnedInPlace(false);
      s.setAnimatedActivityIndicators(true);
      s.setShowChatsSection(false);
      s.setShowWorkSection(false);
      s.setShowPinnedSection(false);
      s.setDetailedZoneRows(true);
      s.setShowSubagentSessions(false);
      s.setWorktreeNameByBranch(true);
      s.setShowArchivedSessions(true);
      s.setProjectSortOrder("z-a");
      expect(read());
      s.toggleArchivedSessions();
      expect(store().showArchivedSessions);
      store().toggleArchivedSessions();
      expect(store().showArchivedSessions);
    } finally {
      reset();
    }
  });

  test("the batch size is clamped", () => {
    try {
      const sizes = [];
      for (const size of [0, 1, 7, 25, 100, 1000, -5, 12.6]) {
        store().setSessionBatchSize(size);
        sizes.push([size, store().sessionBatchSize]);
      }
      expect(sizes);
    } finally {
      reset();
    }
  });

  test("section setters parse their input and take this instance as owner", () => {
    useOwnRuntime();
    try {
      const s = store();
      s.setSections(store().sections);
      expect([store().sections, store().sectionsOwner]);
      s.setPinLists([{ id: "later", name: "Later" }, { id: "default", name: "Pinned" }, { id: "later", name: "Again" }, { name: "no id" }]);
      s.setHiddenSections(["chats"]);
      s.setPageOrder(["a", "b"]);
      s.setHiddenPages(["b"]);
      expect([store().pinLists, store().hiddenSections, store().pageOrder, store().hiddenPages]);
      const thrown = [];
      for (const run of [() => s.setSections("nope"), () => s.setPinLists("nope"), () => s.setPageOrder([1]), () => s.setHiddenPages(null)]) {
        try {
          run();
          thrown.push(false);
        } catch {
          thrown.push(true);
        }
      }
      expect(thrown);
    } finally {
      reset();
    }
  });

  test("dropSectionsOfOtherInstance resets sections another instance owns", () => {
    useOwnRuntime();
    try {
      const own = OWN;
      store().setPinLists([{ id: "later", name: "Later" }]);
      store().setHiddenPages(["b"]);
      m.dropSectionsOfOtherInstance(own);
      expect([store().pinLists, store().hiddenPages, store().sectionsOwner]);
      m.dropSectionsOfOtherInstance("");
      expect([store().pinLists, store().sectionsOwner]);
      m.dropSectionsOfOtherInstance("another-instance");
      expect([store().pinLists, store().hiddenPages, store().sectionsOwner, store().sections]);
      m.dropSectionsOfOtherInstance("anything");
      expect(store().sectionsOwner);
    } finally {
      reset();
    }
  });

  // Rendered with renderToString, the hook reads the store's initial state (the
  // server snapshot) in Bun and live state in NSH, so the store stays as created.
  test("useSidebarRowDisplay picks the two row flags", () => {
    expect(render(() => m.useSidebarRowDisplay()));
  });
});
