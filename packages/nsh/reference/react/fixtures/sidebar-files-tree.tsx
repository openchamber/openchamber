import { useEffect } from "react";
import { OpenCode } from "@opencode/client";
import { SidebarFilesTree } from "@/components/layout/SidebarFilesTree";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { noteSpaceCreationRequest } from "@/lib/spaces/space-creation-requests";
import type { SpaceEntry } from "@/lib/spaces/spaces-api";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { useFileSearchStore } from "@/stores/useFileSearchStore";
import { useFilesViewTabsStore } from "@/stores/useFilesViewTabsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncProvider } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import { SIDEBAR_FILES_ROOT, SIDEBAR_FILES_HEIGHT, SIDEBAR_FILES_ERROR, SIDEBAR_FILES_SPACE, SIDEBAR_FILES_SPACE_FILE, sidebarFilesStateOf, sidebarFilesEntriesOf, SIDEBAR_FILES_QUERY, sidebarFilesSearchHit } from "../../../src/ui/sidebar-files-tree.states";
import { Tagger } from "./tag";

const state = sidebarFilesStateOf(new URLSearchParams(window.location.search).get("state"));
useFileSearchStore.setState({
  searchFiles: async (_directory, query) => {
    if (query !== SIDEBAR_FILES_QUERY) return [];
    if (state.search === "loading") return new Promise<never>(() => undefined);
    return state.search === "results" ? [sidebarFilesSearchHit] : [];
  },
});
const sdk = OpenCode.make({ baseUrl: "http://tree.test", fetch: () => new Promise<Response>(() => undefined) });
const web = createWebAPIs();
const apis = {
  ...web,
  files: {
    ...web.files,
    searchContents: undefined,
    writeFile: undefined,
    uploadFile: undefined,
    rename: undefined,
    delete: undefined,
    revealPath: undefined,
    downloadFile: undefined,
    listDirectory: async (path: string) => {
      if (state.listing === "loading") await new Promise<never>(() => undefined);
      if (state.listing === "error" || (state.listing === "child-error" && path !== SIDEBAR_FILES_ROOT)) throw new Error(SIDEBAR_FILES_ERROR);
      const entries = path === SIDEBAR_FILES_SPACE
        ? [{ name: "logo.png", path: SIDEBAR_FILES_SPACE_FILE, isDirectory: false }]
        : sidebarFilesEntriesOf(state, path);
      return { directory: path, entries };
    },
  },
};
const space: SpaceEntry = {
  id: "a1b2c3d4e5f6", name: "Fix login", placeId: "docker", machine: null,
  projectDirectory: SIDEBAR_FILES_ROOT, projectFolder: { path: SIDEBAR_FILES_ROOT, found: null }, directory: SIDEBAR_FILES_SPACE,
  state: "preparing", stoppedIdle: false, step: "creating", failure: null, network: { mode: "allowlist", domains: [] },
  grants: [], access: null, needsAccess: [], accessFailures: [], damage: null, setup: null,
};
useSessionUIStore.getState().openNewSessionDraft({ directoryOverride: SIDEBAR_FILES_ROOT, pendingWorktreeRequestId: state.preparing ? "worktree_space" : undefined, preserveDirectoryOverride: true });
useFilesViewTabsStore.getState().expandPaths(SIDEBAR_FILES_ROOT, state.expanded);
useFilesViewTabsStore.getState().setSelectedPath(SIDEBAR_FILES_ROOT, state.selected);
if (state.preparing) {
  noteSpaceCreationRequest("worktree_space", space.id);
  useSpacesStore.getState().addJourneyEntry(space);
}

let enteredQuery = false;

function tagTree(fixture: HTMLElement) {
  const frame = fixture.querySelector("[data-testid=files-frame]");
  const content = frame?.firstElementChild;
  content?.setAttribute("data-testid", state.id);
  const header = content?.matches("section") ? content.firstElementChild : null;
  header?.setAttribute("data-testid", `${state.id}-header`);
  const input = header?.querySelector("input");
  input?.setAttribute("data-testid", `${state.id}-search-input`);
  if (input && state.search && !enteredQuery) {
    enteredQuery = true;
    queueMicrotask(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, SIDEBAR_FILES_QUERY);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  const retry = [...(content?.querySelectorAll("li button") ?? [])].find((button) => button.parentElement?.textContent?.includes(SIDEBAR_FILES_ERROR));
  for (const row of content?.querySelectorAll("li") ?? []) {
    if (row.textContent?.trim() === "No files found.") row.setAttribute("data-testid", `${state.id}-fallback-empty`);
  }
  retry?.setAttribute("data-testid", `${state.id}-fallback-refresh`);
  const firstRow = content?.querySelector("[data-tree-row-path]");
  firstRow?.parentElement?.setAttribute("data-testid", `${state.id}-tree`);
  for (const row of fixture.querySelectorAll<HTMLElement>("[data-tree-row-path]")) {
    const path = row.dataset.treeRowPath;
    if (!path) continue;
    const id = `${state.id}-row-${path}`;
    const button = row.querySelector("button.oc-file-tree-row");
    button?.parentElement?.setAttribute("data-testid", id);
    button?.setAttribute("data-testid", `${id}-button`);
  }
}

export function SidebarFilesTreeFixture() {
  useEffect(() => {
    if (state.locale) void useI18nStore.getState().setLocale(state.locale);
    const finish = (event: KeyboardEvent) => {
      if (state.preparing && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "r") {
        event.preventDefault();
        useSpacesStore.getState().addJourneyEntry({ ...space, state: "running", step: null });
      }
    };
    window.addEventListener("keydown", finish);
    return () => window.removeEventListener("keydown", finish);
  }, []);
  return (
    <SyncProvider sdk={sdk} directory={SIDEBAR_FILES_ROOT}>
      <I18nProvider>
        <RuntimeAPIContext.Provider value={apis}>
          <TooltipProvider>
            <Tagger apply={tagTree} />
            <div data-testid="files-frame" dir={state.direction} style={{ width: state.width, height: SIDEBAR_FILES_HEIGHT }}>
              <SidebarFilesTree visible={state.visible} />
            </div>
          </TooltipProvider>
        </RuntimeAPIContext.Provider>
      </I18nProvider>
    </SyncProvider>
  );
}
