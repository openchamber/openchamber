import type { InstalledGuest } from "@/lib/guests/types";
import type { DraftSpaceTarget } from "@/lib/spaces/space-creation-requests";
import type { ContextZone, ContextZonePlacement } from "@/lib/workspace/zones";
import type { ContextPanelDirectoryState, ContextPanelTab, ContextPanelTabDescriptor } from "@/stores/ui/types";

export const UNIT = "context-surface-panes";
export const ROOT = "/workspace/context-fixture";
export const TARGET = "/workspace/where-terminal-opens";
export const FILE = `${ROOT}/README.txt`;
export const SPACE = "/mnt/workspaces/space-fixture";
export const GUEST: InstalledGuest = {
  id: "fixture-extension", name: "Fixture extension", icon: "plug", entry: "panel.html", entryDock: "bottom", entrySize: 45,
  capabilities: { requested: [], granted: [] }, service: { runtime: "host", granted: true, surface: true },
};
export const SIMPLE_GUEST: InstalledGuest = { ...GUEST, id: "fixture-page", service: undefined };
export const SURFACE_GUEST: InstalledGuest = { ...GUEST, id: "fixture-surface", entry: undefined };

function tab(id: string, descriptor: ContextPanelTabDescriptor): ContextPanelTab {
  return { id, targetPath: null, targetDirectory: null, label: null, sessionTitleFallback: null, readOnly: false, stagedDiff: false, diffScope: null, preview: false, ownerSessionId: null, targetSessionId: null, ...descriptor, dedupeKey: descriptor.dedupeKey ?? id, touchedAt: 1 };
}
const emptyFile = tab("files", { mode: "file" });
const file = tab("file", { mode: "file", targetPath: FILE });
const terminal = tab("terminal", { mode: "terminal", targetDirectory: TARGET });
const git = tab("git", { mode: "git" });
const diff = tab("diff", { mode: "diff", targetPath: FILE, targetDirectory: TARGET, stagedDiff: true });
const localDiff = tab("local-diff", { mode: "diff", targetPath: FILE });
const chat = tab("chat", { mode: "chat", dedupeKey: "session:ses_fixture", targetDirectory: TARGET, readOnly: true });
const invalidChat = tab("chat", { mode: "chat", dedupeKey: "missing-session" });
const browser = tab("browser", { mode: "browser" });
const browserSecond = tab("browser-alt", { mode: "browser", ownerSessionId: "ses_fixture" });
const walkthrough = tab("walkthrough", { mode: "walkthrough" });
const page = tab("page", { mode: "pages", targetPath: "received_fixture" });
const plugin = tab("plugin", { mode: "plugin:fixture-extension" });
const simplePlugin = tab("plugin", { mode: "plugin:fixture-page" });
const surfacePlugin = tab("plugin", { mode: "plugin:fixture-surface" });

export type SurfaceState = {
  id: string;
  tabs: ContextPanelTab[];
  activeTab?: string;
  activeZone?: ContextZone;
  editorVisible?: boolean;
  treeVisible?: boolean;
  treeSide?: "left" | "right";
  folderGone?: boolean;
  covered?: boolean;
  draft?: DraftSpaceTarget;
  lifecycle?: "terminal" | "plugin" | "page" | "browser";
  closed?: boolean;
  width?: number;
  locale?: "ar" | "uk";
};

export const surfaces: readonly SurfaceState[] = [
  { id: UNIT, tabs: [emptyFile], treeVisible: false },
  { id: `${UNIT}-empty`, tabs: [] },
  { id: `${UNIT}-tree`, tabs: [emptyFile], treeVisible: true },
  { id: `${UNIT}-editor`, tabs: [file], treeVisible: true, editorVisible: true, treeSide: "left" },
  { id: `${UNIT}-editor-hidden`, tabs: [file], treeVisible: true, editorVisible: false },
  { id: `${UNIT}-preparing`, tabs: [emptyFile], draft: { kind: "preparing" } },
  { id: `${UNIT}-draft-ready`, tabs: [file], draft: { kind: "ready", directory: SPACE } },
  { id: `${UNIT}-folder-gone`, tabs: [emptyFile], folderGone: true },
  { id: `${UNIT}-terminal`, tabs: [terminal, git], lifecycle: "terminal" },
  { id: `${UNIT}-terminal-local-gone`, tabs: [{ ...terminal, targetDirectory: null }], folderGone: true },
  { id: `${UNIT}-terminal-target-gone`, tabs: [terminal], folderGone: true },
  { id: `${UNIT}-terminal-closed`, tabs: [terminal], closed: true },
  { id: `${UNIT}-git`, tabs: [git] },
  { id: `${UNIT}-git-gone`, tabs: [git], folderGone: true },
  { id: `${UNIT}-diff-target`, tabs: [diff], folderGone: true },
  { id: `${UNIT}-diff-gone`, tabs: [localDiff], folderGone: true },
  { id: `${UNIT}-diff-preparing`, tabs: [localDiff], draft: { kind: "preparing" } },
  { id: `${UNIT}-chat`, tabs: [chat] },
  { id: `${UNIT}-chat-invalid`, tabs: [invalidChat] },
  { id: `${UNIT}-chat-covered`, tabs: [chat], activeZone: "bottom", covered: true },
  { id: `${UNIT}-browser`, tabs: [browser, browserSecond], lifecycle: "browser" },
  { id: `${UNIT}-browser-gone`, tabs: [browser], folderGone: true },
  { id: `${UNIT}-browser-preparing`, tabs: [browser], draft: { kind: "preparing" } },
  { id: `${UNIT}-walkthrough`, tabs: [walkthrough] },
  { id: `${UNIT}-walkthrough-gone`, tabs: [walkthrough], folderGone: true },
  { id: `${UNIT}-walkthrough-target`, tabs: [{ ...walkthrough, targetDirectory: TARGET }], folderGone: true },
  { id: `${UNIT}-page`, tabs: [page, git], lifecycle: "page" },
  { id: `${UNIT}-page-unseen`, tabs: [page, git], activeTab: "git" },
  { id: `${UNIT}-plugin`, tabs: [plugin, git], lifecycle: "plugin" },
  { id: `${UNIT}-plugin-simple`, tabs: [simplePlugin] },
  { id: `${UNIT}-plugin-surface`, tabs: [surfacePlugin, git], lifecycle: "plugin" },
  { id: `${UNIT}-narrow`, tabs: [emptyFile], width: 240, treeVisible: false },
  { id: `${UNIT}-rtl`, tabs: [emptyFile], width: 280, locale: "ar", treeVisible: false, activeZone: "left" },
  { id: `${UNIT}-uk`, tabs: [emptyFile], width: 280, locale: "uk", treeVisible: false },
];

export function surfaceState(id: string | null | undefined): SurfaceState {
  return surfaces.find((state) => state.id === id) ?? surfaces[0];
}

export function panelState(state: SurfaceState, activeTab = state.activeTab ?? state.tabs[0]?.id ?? null): ContextPanelDirectoryState {
  const zone = state.activeZone ?? "right";
  const view = { isOpen: !state.closed && activeTab !== null, expanded: false, activeTabId: activeTab };
  const closed = { isOpen: false, expanded: false, activeTabId: null };
  return { ...(zone === "right" ? view : closed), tabs: state.tabs, touchedAt: 1, zones: { left: zone === "left" ? view : closed, bottom: zone === "bottom" ? view : closed } };
}

export function surfacePlacement(state: SurfaceState): ContextZonePlacement {
  const placement: ContextZonePlacement = {};
  if (state.activeZone) for (const tab of state.tabs) placement[tab.mode] = state.activeZone;
  return placement;
}
