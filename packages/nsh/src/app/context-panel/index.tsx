import { cleanup, Clipboard, effect, platform, signal, untracked, View } from "nsh";
import type { JSX, Point, ViewRef } from "nsh";
import { shallow } from "zustand/shallow";

import { isBrowserClientRuntime } from "@/lib/desktop";
import { closeFilesKeepingDrafts, fileDraftKey, useFileDraftsStore } from "@/lib/fileDrafts";
import { useGuestsStore } from "@/lib/guests/store";
import { isPluginContextPanelMode, type PluginContextPanelMode } from "@/lib/surfaces/modes";
import { CONTEXT_SURFACES } from "@/lib/surfaces/registry";
import type { ContextSurfaceDescriptor } from "@/lib/surfaces/registry";
import { CLOSED_ZONE_VIEW, getZoneView, isZoneShown, resolveZoneActiveTab, zoneOfMode } from "@/lib/workspace/zones";
import type { ContextZone } from "@/lib/workspace/zones";
import { isTrackerBranchTab } from "@/stores/ui/contextTabs";
import type { ContextPanelTab } from "@/stores/ui/types";
import { normalizeContextPanelDirectoryKey, resolveContextZoneReturnTarget, useUIStore } from "@/stores/useUIStore";
import type { PendingDiffScope } from "@/stores/useUIStore";
import { getSessionIDFromDedupeKey, useSessionTitleMap } from "@/components/layout/contextPanelSessionTitles";
import { isZoneDisplaced } from "@/components/layout/zoneFitWatch";
import { useEffectiveDirectory } from "@/hooks/useEffectiveDirectory";
import { useGuestSurfaces, useGuestTabsInScope } from "@/hooks/useGuestSurfaces";
import { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import { traitsOf } from "@/lib/locations/traits";
import { useBrowserFaviconStore } from "@/stores/useBrowserFaviconStore";
import { useGitStatus } from "@/stores/useGitStore";

import { createCloseTabPlace } from "../../host/close-tab-place";
import type { RegisterCloseTab } from "../../host/close-tab-place";
import { t } from "../../lib/i18n";
import { WORK_STATUS_COLUMN_WIDTH } from "../../ported/components/chat/work-status/useWorkStatusVisibility";
import { useRightSlotStore } from "../../ported/components/layout/rightSlot";
import { withLocalReveal } from "../../sources/server-locality";
import { memo, select, snapshot, track } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { arrowKeyRegion, pressArrowKeyRegion } from "../../ui/arrow-key-region";
import { ContextPanel } from "../../ui/context-panel";
import { createContextPanelHeaderSlot } from "../../ui/context-panel-header-slot";
import { expandedChatSizeOf } from "../../ui/context-panel-size";
import { DiffViewIcon } from "../../ui/diff-icon";
import { FileTypeIcon } from "../../ui/file-type-icon";
import { GuestModePane } from "../../ui/guest-mode-pane";
import { Icon } from "../../ui/icon";
import { PauseClock } from "../../ui/pause-clock";
import { toast } from "../../ui/toast";
import { useContextFileTabDrafts } from "../../ui/use-context-file-tab-drafts";
import { ZoneDragContext } from "../../ui/zone-drag";
import { drawnOn } from "../../web/page/page-root";
import type { TabDragOut } from "../../ui/zone-drag";
import { LeadSurface } from "../lead/lead-panel";
import { ReceivedPagesSurface, WorkflowsSurface } from "../surfaces";
import { followViewedChat } from "../viewed-chats";
import { guestTabsOf, keptGuestPanes } from "./guest-panes";
import { createKeptPanes, isMovable, KeptPanesContext, KeptPanesOwner } from "./kept-panes";
import type { PaneHome } from "./kept-panes";
import { BrowserPanel } from "../browser";
import { otherSideReserved } from "../other-side-zone";
import { ChatSurface } from "./chat-surface";
import { modeLabel, modeTabs, tabTexts } from "./panel-state";
import { ContextSurface, holdKnowledgeRecordings, NotesSurface } from "./surfaces";
import { BranchPullTab } from "./branch-pull-tab";
import { TrackerTab } from "./tracker-tab";
import { BrowserTabIcon, browserFaviconFor, ChatTabIcon, GuestTabIcon, TrackerTabIcon } from "./tab-icons";

export type ContextPanelScreenProps = {
  zone?: ContextZone;
  variant?: "center" | "side";
  detached?: boolean;
  onDetach?: () => void;
  availableSize?: number;
  git?: (pane: { tab: () => ContextPanelTab; visible: () => boolean; onDiffScopeChange: (scope: PendingDiffScope) => void }) => JSX.Element;
  terminal?: (pane: { visible: () => boolean; onLastTabClosed: () => void }) => JSX.Element;
  files?: JSX.Element;
  diff?: (input: { tab: () => ContextPanelTab; visible: () => boolean }) => JSX.Element;
  walkthrough?: (input: { directory: () => string; visible: () => boolean }) => JSX.Element;
  guestPane?: (props: { mode: PluginContextPanelMode; active: boolean; panelOpen?: boolean }) => JSX.Element | null;
  testID?: string;
};

const MULTI_INSTANCE_MODES = new Set(["file", "chat", "browser", "pr", "pages"]);
const ICON_CLASS = "size-3.5";

function surfaceIcon(tab: ContextPanelTab, look: { favicons: Record<string, string>; guestSurfaces: readonly ContextSurfaceDescriptor[]; active: boolean; visible: boolean }): JSX.Element | undefined {
  if (tab.mode === "file") return tab.targetPath ? <FileTypeIcon filePath={tab.targetPath} class={ICON_CLASS} /> : undefined;
  if (tab.mode === "diff") return <DiffViewIcon class={ICON_CLASS} />;
  if (tab.mode === "pr") return <TrackerTabIcon url={tab.targetPath} active={look.active} visible={look.visible} />;
  if (tab.mode === "notes") return <Icon name="sticky-note" class={ICON_CLASS} />;
  if (tab.mode === "chat") {
    const sessionId = getSessionIDFromDedupeKey(tab.dedupeKey);
    return sessionId ? <ChatTabIcon sessionId={sessionId} /> : <Icon name="chat-4" class={ICON_CLASS} />;
  }
  if (isPluginContextPanelMode(tab.mode)) return <GuestTabIcon surface={look.guestSurfaces.find((surface) => surface.mode === tab.mode)} />;
  if (tab.mode === "browser") return <BrowserTabIcon favicon={browserFaviconFor(tab.targetPath ?? "", look.favicons)} />;
  const surface = CONTEXT_SURFACES.find((entry) => entry.mode === tab.mode);
  return surface ? <Icon name={surface.icon} class={ICON_CLASS} /> : undefined;
}

export function ContextPanelScreen(props: ContextPanelScreenProps) {
  const zone = (): ContextZone => props.zone ?? "right";
  const sharedPanes = KeptPanesContext();
  const panes = sharedPanes ?? createKeptPanes();

  const directory = useHook(() => useEffectiveDirectory() ?? "");
  const directoryKey = memo(() => normalizeContextPanelDirectoryKey(directory()));

  const storedPanel = memo(() => {
    const key = directoryKey();
    return key ? track(useUIStore).contextPanelByDirectory[key] : undefined;
  });
  const panelState = useHook(() => useGuestTabsInScope(storedPanel()));
  const placement = select(useUIStore, (state) => state.contextSurfaceZones);
  const returnStack = memo(() => {
    const key = directoryKey();
    return key ? track(useUIStore).contextZoneReturnStack[key]?.[zone()] : undefined;
  });
  const treeVisible = select(useUIStore, (state) => state.contextEditorTreeVisible);
  const editorVisible = select(useUIStore, (state) => state.contextEditorVisible);
  const treeWidth = select(useUIStore, (state) => state.contextEditorTreeWidth);
  const treeSide = select(useUIStore, (state) => state.fileTreeSide);
  const zoneSize = memo(() => track(useUIStore).contextZoneSizes[zone()]);
  const availableSize = memo(() => props.availableSize === undefined || props.variant ? props.availableSize
    : props.availableSize - otherSideReserved(zone(), panelState(), track(useUIStore), track(useRightSlotStore)));
  const expandedChatManual = memo(() => track(useUIStore).contextZoneExpandedChatSizes[zone()]);
  const sidebarWidth = select(useUIStore, (state) => state.sidebarWidth);
  const sidebarOpen = select(useUIStore, (state) => state.isSidebarOpen && !state.isMobile);
  const guests = select(useGuestsStore, (state) => state.guests);
  const guestSurfaces = useHook(() => useGuestSurfaces());
  const guestLabels = memo(() => ({ guests: guests(), surfaces: guestSurfaces() }));
  const favicons = select(useBrowserFaviconStore, (state) => state.byOrigin);
  const runtimeAPIs = useHook(() => useRuntimeAPIs());

  const workStatusReserved = select(useRightSlotStore, (state) => state.workStatusReserved);
  const workStatusBeside = select(useRightSlotStore, (state) => state.workStatusBesidePanel);
  const mainChatCovered = select(useRightSlotStore, (state) => state.chatCovered);
  const chatCovered = () => !props.variant && mainChatCovered();

  const tabs = () => panelState()?.tabs ?? [];
  const storedActiveTab = memo(() => {
    const panel = panelState();
    return panel ? resolveZoneActiveTab(panel, placement(), zone()) : null;
  });
  const zoneView = memo(() => {
    const panel = panelState();
    return panel ? getZoneView(panel, zone()) : CLOSED_ZONE_VIEW;
  });
  const isOpen = () => Boolean(!props.detached && zoneView().isOpen && storedActiveTab()) && !(zone() === "bottom" && chatCovered());
  holdKnowledgeRecordings(() => isOpen() && zoneOfMode(placement() ?? {}, "notes") === zone() && tabs().some((tab) => tab.mode === "notes"));
  let shownId: string | null = null;
  const activeTab = memo(() => {
    const tab = storedActiveTab();
    const id = tab?.id ?? null;
    if (isOpen()) {
      shownId = id;
      return tab;
    }
    return !props.detached && (shownId === null || shownId === id) ? tab : null;
  });

  const hasEditorFile = () => tabs().some((tab) => tab.mode === "file" && Boolean(tab.targetPath));
  const showsEditor = () => hasEditorFile() && (editorVisible() || !treeVisible());

  const chatSessionIds = memo(() => {
    const ids: string[] = [];
    if (!isOpen() || activeTab()?.mode !== "chat") return ids;
    for (const tab of tabs()) {
      const id = tab.mode === "chat" ? getSessionIDFromDedupeKey(tab.dedupeKey) : null;
      if (id && !ids.includes(id)) ids.push(id);
    }
    return ids;
  });
  const titles = useHook(() => useSessionTitleMap(chatSessionIds()));
  const trackerBranch = useHook(() => {
    const key = directoryKey();
    return useGitStatus(activeTab()?.mode === "pr" && key ? key : null)?.current ?? null;
  });

  const draftKeys = select(useFileDraftsStore, (state) => Object.keys(state.drafts), shallow);
  const drafts = () => useContextFileTabDrafts(directoryKey(), tabs(), {
    closeFilesKeepingDrafts: panes.closeFileTabs() ?? closeFilesKeepingDrafts,
    hasFileDraft: (path) => draftKeys().includes(fileDraftKey(path)),
  });
  const closeTabs = (ids: string[]) => drafts().closeTabsKeepingDrafts(ids);

  const closeTabPlace = createCloseTabPlace();
  const sharesMainRuntime = Boolean(props.variant) && platform.os !== "web";
  const registerCloseTab: RegisterCloseTab = sharesMainRuntime ? () => () => undefined : closeTabPlace.register;
  const filesShown = memo(() => isOpen() && activeTab()?.mode === "file");
  effect(() => {
    const file = panes.editorFile();
    if (file && filesShown()) return registerCloseTab(file.close);
  });
  const shortcutTabId = memo(() => {
    const tab = activeTab();
    if (!tab || !isOpen() || !MULTI_INSTANCE_MODES.has(tab.mode) || isTrackerBranchTab(tab)) return null;
    return tab.mode === "file" && tab.targetPath && showsEditor() ? null : tab.id;
  });
  effect(() => {
    const id = shortcutTabId();
    if (id) return registerCloseTab(() => untracked(() => closeTabs([id])));
  });

  const panelTabs = memo(() => {
    const active = activeTab();
    const own = modeTabs(tabs(), active);
    const texts = tabTexts(own, directory(), titles(), guestLabels(), trackerBranch());
    const { unsavedMark } = drafts();
    return own.map((tab, index) => {
      const text = texts[index];
      return {
        tab,
        item: {
          ...text,
          icon: drawnOn("context", () => surfaceIcon(tab, { favicons: favicons(), guestSurfaces: guestSurfaces(), active: tab.id === active?.id, visible: isOpen() })),
          closeLabel: t("contextPanel.tab.closeTabAria", { label: text.label }),
          accessory: drawnOn("context", () => unsavedMark(tab, tab.id === active?.id)),
        },
      };
    });
  });

  const returnTarget = memo(() => resolveContextZoneReturnTarget(panelState(), placement(), zone(), returnStack()));
  const closeLabel = () => {
    const target = returnTarget();
    return target
      ? t("contextPanel.actions.backToPanel", { panel: modeLabel(target.tab.mode, guestLabels()) })
      : t("contextPanel.actions.closePanel");
  };

  const mode = () => activeTab()?.mode;
  const pluginLabel = () => {
    const current = mode();
    return current && isPluginContextPanelMode(current) ? modeLabel(current, guestLabels()) : undefined;
  };
  const modeIcon = () => {
    const tab = activeTab();
    return tab && !MULTI_INSTANCE_MODES.has(tab.mode) ? surfaceIcon(tab, { favicons: favicons(), guestSurfaces: guestSurfaces(), active: true, visible: true }) : undefined;
  };
  const arrowKeys = arrowKeyRegion(() => isOpen() && activeTab()?.mode === "file");
  const chatTab = memo(() => {
    const tab = activeTab();
    const sessionId = tab?.mode === "chat" ? getSessionIDFromDedupeKey(tab.dedupeKey) : null;
    return sessionId ? { sessionId, directory: tab?.targetDirectory ?? directory() } : null;
  }, (a, b) => a?.sessionId === b?.sessionId && a?.directory === b?.directory);
  followViewedChat(memo(() => (isOpen() ? chatTab() : null)));
  const bodyTab = memo(activeTab, (a, b) => a === b || Boolean(a && b && a.id === b.id && a.mode === b.mode && a.targetPath === b.targetPath));
  const GuestPaneOfTab = props.guestPane ?? GuestModePane;
  const renderPane = ({ tab, zone: home, visible, directory: ownDirectory }: PaneHome): JSX.Element => {
    const { id, mode, dedupeKey, targetDirectory } = untracked(tab);
    const homeTestID = (part: string) => home().testID() ? `${home().testID()}-${part}` : undefined;
    if (isPluginContextPanelMode(mode)) return <GuestPaneOfTab mode={mode} active={home().shownId() === id} panelOpen={home().panelOpen()} />;
    switch (mode) {
      case "chat": {
        const sessionId = getSessionIDFromDedupeKey(dedupeKey);
        return sessionId
          ? <ChatSurface sessionId={sessionId} directory={targetDirectory ?? untracked(home().directory)} panelDirectory={() => home().directory()} readOnly={() => tab().readOnly === true} testID={homeTestID("chat")} />
          : null;
      }
      case "diff": return props.diff?.({ tab, visible }) ?? null;
      case "walkthrough": return props.walkthrough?.({ directory: () => tab().targetDirectory ?? home().directory(), visible }) ?? null;
      case "terminal": return props.terminal?.({
        visible,
        onLastTabClosed: () => {
          const key = normalizeContextPanelDirectoryKey(untracked(() => home().directory()));
          if (key) snapshot(useUIStore).closeContextPanelTab(key, untracked(tab).id);
        },
      }) ?? null;
      case "git": return props.git?.({
        tab,
        visible,
        onDiffScopeChange: (scope) => untracked(() => {
          const key = normalizeContextPanelDirectoryKey(home().directory());
          if (!key || home().shownId() !== id || tab().diffScope === scope) return;
          snapshot(useUIStore).openContextPanelTab(key, { mode: "git", targetPath: tab().targetPath, stagedDiff: scope === "staged", diffScope: scope });
        }),
      }) ?? null;
      case "file": return props.files ?? null;
      case "browser": return (
        <BrowserPanel
          directory={ownDirectory ?? home().directory()}
          current={ownDirectory === undefined || ownDirectory === normalizeContextPanelDirectoryKey(home().directory())}
          tabId={id}
          inContextWindow={Boolean(props.variant)}
          testID={homeTestID("browser")}
        />
      );
      default: return null;
    }
  };
  const retainedContent = () => {
    const tab = bodyTab();
    if (tab && isMovable(tab)) return isPluginContextPanelMode(tab.mode) || tab.mode === "browser" ? undefined : panes.place(panes.keyOf(tab, directory()));
    switch (tab?.mode) {
      case "pr": return tab.targetPath ? (
        <TrackerTab
          testID={props.testID ? `${props.testID}-tracker` : undefined}
          url={tab.targetPath}
          directory={tab.targetDirectory ?? directory()}
          panelDirectory={directory()}
          tabId={tab.id}
          foreign={Boolean(tab.targetDirectory)}
          visible={isOpen()}
        />
      ) : <BranchPullTab testID={props.testID ? `${props.testID}-pull` : undefined} directory={directory()} />;
      case "context": return <ContextSurface visible={isOpen()} />;
      case "notes": return <NotesSurface visible={isOpen()} />;
      case "workflows": return <WorkflowsSurface directory={directory() || null} />;
      case "subagents": return <LeadSurface directory={directory() || null} />;
      case "pages": return <ReceivedPagesSurface directory={directory() || null} receivedId={tab.targetPath} />;
      default: return undefined;
    }
  };

  const guestTabs = memo(() => guestTabsOf(tabs(), (mode) => zoneOfMode(placement() ?? {}, mode) === zone()));
  let lastShownId: string | null = null;
  const shownTabId = memo(() => {
    const id = activeTab()?.id ?? null;
    if (isOpen()) lastShownId = id;
    return id === lastShownId ? id : null;
  });
  const keptGuests = memo(() => keptGuestPanes(guestTabs(), panes.seenGuests(), shownTabId()).map((guest) => ({ ...guest, key: panes.keyOf(guest, "") })));
  const guestsPanelOpen = memo(() => zoneView().isOpen || isZoneDisplaced(directoryKey(), zone()));
  const keptBrowsers = memo(() => (zoneOfMode(placement() ?? {}, "browser") === zone() ? panes.browserPanes() : [])
    .map((pane) => ({ key: pane.key, active: pane.id === shownTabId() && pane.directory === directoryKey() })));
  const keptContent = () => (
    <>
    <Each of={keptGuests()} key={(pane) => pane.key}>
      {(pane) => (
        <View testID={props.testID ? `${props.testID}-guest-pane` : undefined} accessibilityElementsHidden={!pane().active} class={pane().active ? "absolute inset-0" : "invisible pointer-events-none absolute inset-0"}>
          {panes.place(pane().key)}
        </View>
      )}
    </Each>
    <Each of={keptBrowsers()} key={(pane) => pane.key}>
      {(pane) => (
        <View accessibilityElementsHidden={!pane().active} class={pane().active ? "absolute inset-0" : "invisible pointer-events-none absolute inset-0"}>
          <PauseClock paused={!pane().active}>{panes.place(pane().key)}</PauseClock>
        </View>
      )}
    </Each>
    </>
  );

  const statusColumnWidth = () => zone() === "right" && !props.variant && workStatusReserved() && workStatusBeside() && !chatCovered()
    ? WORK_STATUS_COLUMN_WIDTH : 0;

  const zoneDrag = ZoneDragContext();
  function startDrag(dragged: ContextPanelTab["mode"], isOutside: (point: Point) => boolean): TabDragOut | null {
    if (!zoneDrag) return null;
    const key = directoryKey();
    const gesture = zoneDrag.start({ mode: dragged, label: modeLabel(dragged, guestLabels()), from: zone() }, isOutside);
    return { move: gesture.move, finish: () => gesture.finish(key), cancel: gesture.cancel };
  }
  const ownZone = untracked(zone);
  const setZone = (ref: ViewRef | null) => { if (ownZone === "bottom") zoneDrag?.setBottomZone(ref); };
  cleanup(() => {
    setZone(null);
    zoneDrag?.setCard(ownZone, null);
  });

  const bodyShown = signal(untracked(isOpen));
  const toolbar = drawnOn("context", createContextPanelHeaderSlot);
  panes.join(ownZone, {
    directory,
    detached: () => props.detached === true,
    tabs,
    bodyTab: memo(() => isOpen() || bodyShown() ? activeTab() : null),
    shownId: shownTabId,
    isOpen: memo(isOpen),
    panelOpen: guestsPanelOpen,
    toolbar,
    registerCloseTab,
    arrowKeys,
    testID: () => props.testID,
    startDrag,
    render: renderPane,
  });

  const withKey = (run: (key: string) => void) => {
    const key = directoryKey();
    if (key) run(key);
  };
  const ui = () => snapshot(useUIStore);

  return (
    <>
    {sharedPanes ? null : <KeptPanesOwner panes={panes} />}
    <ContextPanel
      testID={props.testID}
      toolbarSlot={toolbar}
      onBodyShown={bodyShown.set}
      zone={zone()}
      variant={props.variant}
      onDetach={props.onDetach}
      onPressInside={() => {
        pressArrowKeyRegion(arrowKeys);
        closeTabPlace.markUsed();
      }}
      onFocusInside={closeTabPlace.markUsed}
      activeTab={activeTab()}
      tabs={panelTabs()}
      open={isOpen()}
      expanded={zoneView().expanded}
      size={zoneSize()}
      availableSize={availableSize()}
      expandedChatSize={expandedChatSizeOf(zone(), expandedChatManual(), sidebarWidth())}
      statusColumnWidth={statusColumnWidth()}
      chatCovered={chatCovered()}
      leftZoneShown={zone() === "bottom" && isZoneShown(panelState(), placement(), "left")}
      besideSidebar={!props.variant && sidebarOpen()}
      effectiveDirectory={directory()}
      directoryKey={directoryKey()}
      modeLabel={pluginLabel()}
      modeIcon={modeIcon()}
      retainedContent={retainedContent()}
      keptContent={keptContent()}
      keepsBody={keptBrowsers().length > 0}
      fileVisibility={{
        tree: treeVisible(),
        editor: showsEditor(),
        treeSide: treeSide(),
        treeWidth: treeWidth(),
        hasEditorFile: hasEditorFile(),
      }}
      closeLabel={closeLabel()}
      onClose={() => withKey((key) => {
        const panel = panelState();
        ui().closeContextZone(key, zone(), {
          returnToPrevious: true,
          eligibleTabIds: panel ? new Set(panel.tabs.map((tab) => tab.id)) : undefined,
        });
      })}
      onToggleExpanded={() => withKey((key) => ui().toggleContextPanelExpanded(key, zone()))}
      onToggleFileTree={() => ui().toggleContextEditorTree()}
      onToggleFileEditor={() => ui().toggleContextEditor()}
      onNewBrowserTab={() => withKey((key) => ui().openNewContextBrowserTab(key))}
      onSelectTab={(id) => withKey((key) => ui().setActiveContextPanelTab(key, id))}
      onCloseTabs={closeTabs}
      onPinTab={(id) => withKey((key) => ui().pinContextPanelTab(key, id))}
      onReorder={(id, overId) => withKey((key) => ui().reorderContextPanelTabs(key, id, overId))}
      onZoneRef={setZone}
      onCardRef={(ref) => zoneDrag?.setCard(ownZone, ref)}
      onHeaderDragOut={zoneDrag ? (tab) => startDrag(tab.mode, () => true) : undefined}
      onTabDragOut={zoneDrag ? (id, isOutside) => {
        const tab = tabs().find((entry) => entry.id === id);
        return tab ? startDrag(tab.mode, isOutside) : null;
      } : undefined}
      onCopyPath={(path, relative) => {
        void Clipboard.writeText(path).catch(() => "failed" as const).then((result) => {
          if (result === "failed") toast.error(t("sidebarFilesTree.toast.copyFailed"));
          else toast.success(t(relative ? "filesView.toast.relativePathCopied" : "sidebarFilesTree.toast.pathCopied"));
        });
      }}
      fileReveal={{ revealPath: withLocalReveal(runtimeAPIs().files)?.revealPath, isBrowserClient: isBrowserClientRuntime(runtimeAPIs().runtime.platform), foreignDisk: traitsOf(directory()).foreignDisk }}
      onResizeEnd={(size, kind) => {
        if (kind === "file-tree") ui().setContextEditorTreeWidth(size);
        else if (kind === "expanded-chat") ui().setContextZoneExpandedChatSize(zone(), size);
        else ui().setContextZoneSize(zone(), size);
      }}
    />
    </>
  );
}
