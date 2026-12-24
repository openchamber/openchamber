import { describe, expect, test } from "nsh/test";

import type { WorkingFocusRequest } from "@/components/views/git/useUnifiedGitPanel";
import type { WorkingChangesGroup } from "@/components/views/git/workingChangeGroups";
import { sectionEntryKey, workingEntryKey } from "@/components/views/git/workingEntry";
import type { WorkingEntry, WorkingSection } from "@/components/views/git/workingEntry";

import { useWorkingFocus } from "../../../../../src/ported/components/views/git/useWorkingFocus";
import type { SectionScroller } from "../../../../../src/ported/components/views/git/useWorkingFocus";
import { createElement } from "../../../../../src/state/hooks/react";
import { act, createHookRoot } from "../../../../../src/state/hooks/roots";

const root = "/repo";
const nested = "/repo/packages/lib";

function group(repository: string, section: WorkingSection, paths: readonly string[]): WorkingChangesGroup {
  return {
    id: `${section}@${repository}`,
    title: section,
    entries: paths.map((path) => ({ path, index: "M", working_dir: " " })),
    statsScope: section === "staged" ? "staged" : "working",
    actionSymbol: section === "staged" ? "-" : "+",
    actionAllLabel: "",
    getActionLabel: () => "",
    onActionFile: () => {},
    onActionAll: () => {},
    onViewDiff: () => {},
    onRevertFile: () => {},
    repository,
    section,
  };
}

type Calls = {
  revealed: string[];
  expanded: string[];
  selected: WorkingEntry[];
  shown: WorkingEntry[];
  wanted: string[];
  expired: number;
  scrolled: string[];
  registered: Array<[string, string | null]>;
  cancelled: number;
};

function harness(groups: readonly WorkingChangesGroup[]) {
  const calls: Calls = { revealed: [], expanded: [], selected: [], shown: [], wanted: [], expired: 0, scrolled: [], registered: [], cancelled: 0 };
  const scroller: SectionScroller<string> = {
    registerSectionRef: (key, node) => { calls.registered.push([key, node]); },
    scrollTo: (key) => { calls.scrolled.push(key); },
    cancel: () => { calls.cancelled += 1; },
  };
  let request: WorkingFocusRequest | null = null;
  let fetchedAt = 0;
  let result: ReturnType<typeof useWorkingFocus<string>> | null = null;
  const hookRoot = createHookRoot(null, null);
  const Probe = () => {
    result = useWorkingFocus<string>({
      focusRequest: request,
      groups,
      root,
      repositories: [root, nested],
      revealGroup: (id) => { calls.revealed.push(id); },
      expand: (key) => { calls.expanded.push(key); },
      select: (entry) => { calls.selected.push(entry); },
      show: (entry) => { calls.shown.push(entry); },
      wantRepository: (directory) => { calls.wanted.push(directory); },
      expire: () => { calls.expired += 1; },
      lastStatusFetch: () => fetchedAt,
      sectionScroller: scroller,
    });
    return null;
  };
  const render = () => act(() => hookRoot.render(createElement(Probe, {})));
  return {
    calls,
    render,
    request: (next: WorkingFocusRequest | null) => { request = next; return render(); },
    statusRead: (at: number) => { fetchedAt = at; return render(); },
    actions: () => {
      if (!result) throw new Error("useWorkingFocus has not rendered");
      return result;
    },
  };
}

describe("useWorkingFocus", () => {
  test("a request for a listed file reveals its group, expands, selects and scrolls to it once", async () => {
    const h = harness([group(root, "unstaged", ["src/a.ts"])]);
    const request = { path: "src/a.ts", staged: false, nonce: 1 };
    await h.request(request);
    const entry = { repository: root, section: "unstaged", path: "src/a.ts" } satisfies WorkingEntry;
    expect(h.calls.revealed).toEqual([`unstaged@${root}`]);
    expect(h.calls.expanded).toEqual([workingEntryKey(entry)]);
    expect(h.calls.selected).toEqual([entry]);
    expect(h.calls.scrolled).toEqual([workingEntryKey(entry)]);
    await h.render();
    expect(h.calls.selected).toEqual([entry]);
  });

  test("the section the request asks for wins when the file is in both", async () => {
    const h = harness([group(root, "unstaged", ["src/a.ts"]), group(root, "staged", ["src/a.ts"])]);
    await h.request({ path: "src/a.ts", staged: true, nonce: 1 });
    expect(h.calls.selected.map((entry) => entry.section)).toEqual(["staged"]);
  });

  test("a file in a nested repository matches that repository's group, and a listed folder covers files inside it", async () => {
    const h = harness([group(root, "unstaged", ["packages/lib/src/x.ts"]), group(nested, "unstaged", ["src/"])]);
    await h.request({ path: "packages/lib/src/x.ts", staged: false, nonce: 1 });
    expect(h.calls.selected).toEqual([{ repository: nested, section: "unstaged", path: "src/" }]);
  });

  test("a file not listed asks for its repository once, waits for the next status read, then expires", async () => {
    const h = harness([group(nested, "unstaged", [])]);
    await h.request({ path: "packages/lib/src/missing.ts", staged: false, nonce: 1 });
    expect(h.calls.wanted).toEqual([nested]);
    expect(h.calls.expired).toBe(0);
    await h.render();
    expect(h.calls.wanted).toEqual([nested]);
    expect(h.calls.expired).toBe(0);
    await h.statusRead(10);
    expect(h.calls.expired).toBe(1);
    await h.statusRead(20);
    expect(h.calls.expired).toBe(1);
    expect(h.calls.selected).toEqual([]);
  });

  test("without a status reader a missing file waits instead of expiring", async () => {
    const calls: string[] = [];
    let expired = 0;
    const focusRequest: WorkingFocusRequest = { path: "gone.ts", staged: false, nonce: 1 };
    const hookRoot = createHookRoot(null, null);
    const Probe = () => {
      useWorkingFocus({
        focusRequest,
        groups: [],
        root,
        repositories: [root],
        revealGroup: () => {},
        expand: () => {},
        select: () => {},
        show: () => {},
        wantRepository: (directory) => { calls.push(directory); },
        expire: () => { expired += 1; },
      });
      return null;
    };
    await act(() => hookRoot.render(createElement(Probe, {})));
    await act(() => hookRoot.render(createElement(Probe, {})));
    expect(calls).toEqual([root]);
    expect(expired).toBe(0);
  });

  test("registerRefIn keeps one register per section and keys rows by section and path", async () => {
    const h = harness([]);
    await h.render();
    const register = h.actions().registerRefIn("section-1");
    expect(h.actions().registerRefIn("section-1")).toBe(register);
    register("src/a.ts", "node-a");
    register("src/a.ts", null);
    expect(h.calls.registered).toEqual([[sectionEntryKey("section-1", "src/a.ts"), "node-a"], [sectionEntryKey("section-1", "src/a.ts"), null]]);
  });

  test("revealEntry opens and shows without selecting or scrolling, and cancel reaches the scroller", async () => {
    const h = harness([group(root, "staged", ["src/a.ts"])]);
    await h.render();
    const entry = { repository: root, section: "staged", path: "src/a.ts" } satisfies WorkingEntry;
    h.actions().revealEntry(entry);
    expect(h.calls.revealed).toEqual([`staged@${root}`]);
    expect(h.calls.shown).toEqual([entry]);
    expect(h.calls.selected).toEqual([]);
    expect(h.calls.scrolled).toEqual([]);
    h.actions().cancel();
    expect(h.calls.cancelled).toBe(1);
  });
});
