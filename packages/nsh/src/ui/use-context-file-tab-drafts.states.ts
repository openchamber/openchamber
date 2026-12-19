import type { ContextPanelDirectoryState, ContextPanelTab } from "@/stores/ui/types";

const unit = "use-context-file-tab-drafts";

export type ContextFileTabDraftsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    tabs: ContextPanelTab[];
    draftPaths: string[];
    closeIds: string[];
    guard?: "defer" | "save";
    withoutDirectory?: boolean;
  };
};

function tab(dedupeKey: string, label: string, targetPath: string | null, mode: "file" | "git" = "file"): ContextPanelTab {
  return {
    id: mode === dedupeKey ? mode : `${mode}:${dedupeKey}`,
    mode,
    targetPath,
    targetDirectory: null,
    dedupeKey,
    label,
    sessionTitleFallback: null,
    readOnly: false,
    stagedDiff: false,
    diffScope: null,
    preview: false,
    ownerSessionId: null, targetSessionId: null,
    touchedAt: 0,
  };
}

const draft = tab("base-draft", "draft.md", "/drafts/base/draft.md");
const clean = tab("base-clean", "clean.md", "/drafts/base/clean.md");
const pathless = tab("base-pathless", "Files", null);
const nonFile = tab("git", "draft.md", draft.targetPath, "git");
const other = tab("base-other", "other.md", "/drafts/base/other.md");
const narrowDraft = tab("narrow-draft", "release-notes-in-progress.md", "/drafts/narrow/release-notes-in-progress.md");
const narrowClean = tab("narrow-clean", "index.md", "/drafts/narrow/index.md");
const rtlDraft = tab("rtl-draft", "notes.md", "/drafts/rtl/notes.md");
const rtlClean = tab("rtl-clean", "outline.md", "/drafts/rtl/outline.md");
const rtlOther = tab("rtl-other", "ideas.md", "/drafts/rtl/ideas.md");

export const contextFileTabDraftsStates: readonly ContextFileTabDraftsState[] = [
  {
    id: `${unit}-base`, width: 320, direction: "ltr",
    props: {
      tabs: [draft, clean, pathless, nonFile, other],
      draftPaths: ["/drafts/base/draft.md", "/drafts/base/other.md"],
      closeIds: [nonFile.id, pathless.id, clean.id, draft.id],
      guard: "defer",
    },
  },
  {
    id: `${unit}-narrow`, width: 224, direction: "ltr",
    props: {
      tabs: [narrowDraft, narrowClean],
      draftPaths: ["/drafts/narrow/release-notes-in-progress.md"],
      closeIds: [narrowClean.id],
    },
  },
  {
    id: `${unit}-rtl`, width: 320, direction: "rtl",
    props: {
      tabs: [rtlDraft, rtlClean, rtlOther],
      draftPaths: ["/drafts/rtl/notes.md", "/drafts/rtl/ideas.md"],
      closeIds: [rtlDraft.id, rtlClean.id],
      guard: "save",
    },
  },
  {
    id: `${unit}-empty`, width: 320, direction: "ltr",
    props: { tabs: [], draftPaths: [], closeIds: [], guard: "defer", withoutDirectory: true },
  },
];

export const fixtureDirectory = (id: string) => `/drafts/${id}`;
export const rowID = (tabId: string) => `${unit}-${tabId}-row`;
export const markID = (tabId: string) => `${unit}-${tabId}-mark`;

export function fixturePanels(states: readonly ContextFileTabDraftsState[]): Record<string, ContextPanelDirectoryState> {
  return Object.fromEntries(states.map(({ id, props }) => {
    const closed = { isOpen: false, expanded: false, activeTabId: null };
    return [fixtureDirectory(id), {
      ...closed, tabs: props.tabs, zones: { left: closed, bottom: closed }, touchedAt: 0,
    }];
  }));
}
