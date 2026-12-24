import { computed, effect, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import type { GuestSurfaceDocking } from "@/lib/guests/surfaces";
import type { DraftSpaceTarget } from "@/lib/spaces/space-creation-requests";
import { panelContentDirectory } from "@/lib/spaces/space-creation-requests";
import { isPluginContextPanelMode, pluginIdFromMode } from "@/lib/surfaces/modes";
import type { ContextZone } from "@/lib/workspace/zones";
import { CONTEXT_ZONES, getZoneView, resolveZoneActiveTab, zoneOfMode } from "@/lib/workspace/zones";
import type { ContextPanelDirectoryState, ContextPanelTab } from "@/stores/ui/types";
import type { ContextPanelMode, PendingDiffScope } from "@/stores/useUIStore";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select, snapshot } from "../state/bind";
import { BrowserPane } from "./browser-pane";
import { ChatView } from "./chat-view";
import { ContextPanelHeaderSlotProvider } from "./context-panel-header-slot";
import { DiffView } from "./diff-view";
import { EditorTreeColumn } from "./editor-tree-column";
import { FilesView } from "./files-view";
import { FolderGonePane } from "./folder-gone-pane";
import { GitView } from "./git-view";
import { GuestPanelContent } from "./guest-panel-content";
import { Icon } from "./icon";
import { PauseClock } from "./pause-clock";
import { ReceivedPagePanel } from "./received-page-panel";
import { SideChatSessionLine } from "./side-chat-session-line";
import { SidebarFilesTree } from "./sidebar-files-tree";
import { SpacePreparing } from "./space-preparing";
import { TerminalView } from "./terminal-view";
import { WalkthroughView } from "./walkthrough-view";
import { ZonePane } from "./zone-pane";
import { typography } from "./typography";

type BrowserTab = {
  directory: string;
  id: string;
  targetPath: string | null;
  ownerSessionId: string | null;
  usesUserLogins: boolean;
};
type ZonePresentation = { activeTab: ContextPanelTab | null; hidden: boolean; interactive: boolean };
type PaneState = ZonePresentation & { zone: ContextZone; isOpen: boolean };
type Bindings<C extends (props: never) => JSX.Element, K extends PropertyKey> = Partial<Omit<Parameters<C>[0], K>>;

export type ContextSurfacePanesProps = {
  effectiveDirectory?: string;
  panelState?: ContextPanelDirectoryState | null;
  draftSpace?: DraftSpaceTarget | null;
  folderGone?: boolean;
  chatCovered?: boolean;
  zonePresentation?: Partial<Record<ContextZone, ZonePresentation>>;
  displacedZones?: ReadonlySet<ContextZone>;
  headerSlots?: Partial<Record<ContextZone, Parameters<typeof ContextPanelHeaderSlotProvider>[0]["value"]>>;
  loadedBrowserTabs?: readonly BrowserTab[];
  guestSurfaces?: ReadonlyMap<string, { sharedSurface: boolean; docking?: GuestSurfaceDocking }>;
  onShownBrowserTab?: (directory: string, tabId: string | null) => void;
  onViewChat?: (directory: string, sessionId: string) => void | (() => void);
  selectEditorFile?: (directory: string, path: string, options: { allowOutsideRoot: boolean }) => void;
  sameEditorUpstream?: (path: string, directory: string) => boolean;
  files?: Bindings<typeof FilesView, "visible" | "onCloseFile" | "testID">;
  tree?: Bindings<typeof SidebarFilesTree, "visible" | "testID">;
  terminal?: (tab: ContextPanelTab) => Bindings<typeof TerminalView, "visible" | "directory" | "onLastTabClosed" | "testID">;
  browser?: (tab: BrowserTab) => Bindings<typeof BrowserPane, "directory" | "siteDirectory" | "initialUrl" | "tabID" | "ownerSessionId" | "usesUserLogins" | "visible" | "panelOpen" | "testID">;
  chat?: Bindings<typeof ChatView, "pinnedSession" | "readOnly" | "testID">;
  sideChat?: Bindings<typeof SideChatSessionLine, "sessionId" | "directory" | "testID">;
  git?: Bindings<typeof GitView, "isActive" | "diffScope" | "onDiffScopeChange" | "targetFilePath" | "testID">;
  diff?: (tab: ContextPanelTab) => Bindings<typeof DiffView, "directory" | "visible" | "diffScope" | "onDiffScopeChange" | "testID">;
  walkthrough?: Bindings<typeof WalkthroughView, "directory" | "visible" | "testID">;
  receivedPage?: (receivedId: string) => Bindings<typeof ReceivedPagePanel, "receivedId" | "testID">;
  testID?: string;
};

const browserKey = (tab: BrowserTab) => `${tab.directory}\u0000${tab.id}`;
const EMPTY_TABS: readonly ContextPanelTab[] = [];

function paneState(panel: ContextPanelDirectoryState | null | undefined, placement: ReturnType<typeof useUIStore.getState>["contextSurfaceZones"], zone: ContextZone, covered: boolean) {
  const activeTab = panel ? resolveZoneActiveTab(panel, placement, zone) : null;
  return { activeTab, isOpen: Boolean(panel && activeTab && getZoneView(panel, zone).isOpen) && !covered };
}

export function ContextSurfacePanes(props: ContextSurfacePanesProps) {
  const effectiveDirectory = () => props.effectiveDirectory ?? "";
  const directoryKey = computed(() => normalizeContextPanelDirectoryKey(effectiveDirectory()));
  const storedPanel = select(useUIStore, (state) => state.contextPanelByDirectory[directoryKey()]);
  const placement = select(useUIStore, (state) => state.contextSurfaceZones);
  const treeVisible = select(useUIStore, (state) => state.contextEditorTreeVisible);
  const editorVisible = select(useUIStore, (state) => state.contextEditorVisible);
  const treeSide = select(useUIStore, (state) => state.fileTreeSide);
  const agentSharesLogins = select(useUIStore, (state) => state.agentBrowserSharesLogins);
  const panel = computed(() => props.panelState === undefined ? directoryKey() ? storedPanel() : null : props.panelState);
  const tabs = () => panel()?.tabs ?? EMPTY_TABS;
  const zoneStates = computed(() => ({
    left: paneState(panel(), placement(), "left", false),
    right: paneState(panel(), placement(), "right", false),
    bottom: paneState(panel(), placement(), "bottom", props.chatCovered === true),
  }));
  const zoneFor = (mode: ContextPanelMode): PaneState => {
    const zone = zoneOfMode(placement(), mode);
    const { activeTab, isOpen } = zoneStates()[zone];
    return { zone, isOpen, ...(props.zonePresentation?.[zone] ?? { activeTab, hidden: !isOpen, interactive: isOpen }) };
  };
  const preparing = () => props.draftSpace?.kind === "preparing";
  const gone = () => !props.draftSpace && props.folderGone === true;
  const draftDirectory = () => props.draftSpace?.kind === "ready" ? props.draftSpace.directory : null;
  const file = () => zoneFor("file");
  const browser = () => zoneFor("browser");
  const git = () => zoneFor("git");
  const diff = () => zoneFor("diff");
  const terminal = () => zoneFor("terminal");
  const walkthrough = () => zoneFor("walkthrough");
  const chat = () => zoneFor("chat");
  const matchingTab = (mode: ContextPanelMode) => tabs().find((tab) => tab.mode === mode);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const folderGone = () => <FolderGonePane directory={effectiveDirectory()} />;
  const shown = (pane: PaneState, tab: ContextPanelTab) => pane.activeTab?.id === tab.id;
  const active = (pane: PaneState, tab: ContextPanelTab) => pane.isOpen && shown(pane, tab);
  const header = (pane: PaneState, isActive: boolean, content: JSX.Element) => (
    <ContextPanelHeaderSlotProvider value={isActive ? props.headerSlots?.[pane.zone] ?? null : null}>{content}</ContextPanelHeaderSlotProvider>
  );

  const shownBrowser = computed(() => {
    const tab = zoneStates()[browser().zone].activeTab;
    return tab?.mode === "browser" ? tab.id : null;
  });
  effect(() => {
    const directory = directoryKey();
    const tabId = shownBrowser();
    untracked(() => props.onShownBrowserTab?.(directory, tabId));
  });
  const chosenFile = computed(() => {
    const tab = zoneStates()[file().zone].activeTab;
    return tab?.mode === "file" ? tab.targetPath : null;
  });
  effect(() => {
    const targetPath = chosenFile();
    const directory = panelContentDirectory(props.draftSpace ?? null, effectiveDirectory());
    if (!targetPath || !directory) return;
    const root = normalizeContextPanelDirectoryKey(directory);
    const allowOutsideRoot = !props.draftSpace && props.sameEditorUpstream?.(targetPath, directory) === true;
    untracked(() => props.selectEditorFile?.(root, targetPath, { allowOutsideRoot }));
  });

  const chatTab = computed(() => chat().isOpen && chat().activeTab?.mode === "chat" ? chat().activeTab : null);
  const sessionId = computed(() => {
    const key = chatTab()?.dedupeKey;
    return key?.startsWith("session:") ? key.slice("session:".length).trim() || null : null;
  });
  const chatDirectory = computed(() => {
    const own = chatTab()?.targetDirectory;
    return (own ? normalizeContextPanelDirectoryKey(own) : "") || directoryKey() || null;
  });
  effect(() => {
    const session = sessionId();
    const directory = chatDirectory();
    if (session && directory) return untracked(() => props.onViewChat?.(directory, session));
  });

  const browserTabs = computed((): readonly BrowserTab[] => {
    if (props.loadedBrowserTabs) return props.loadedBrowserTabs;
    const tab = browser().activeTab;
    if (tab?.mode !== "browser" || !browser().isOpen || !directoryKey()) return [];
    return [{ directory: directoryKey(), id: tab.id, targetPath: tab.targetPath, ownerSessionId: tab.ownerSessionId, usesUserLogins: tab.usesUserLogins === true }];
  });
  const seenTabs = signal<ReadonlySet<string>>(new Set());
  const displayedTabs = computed(() => CONTEXT_ZONES.flatMap((zone) => {
    const { activeTab, isOpen } = zoneStates()[zone];
    return isOpen && activeTab && (activeTab.mode === "pages" || isPluginContextPanelMode(activeTab.mode)) ? [activeTab.id] : [];
  }));
  effect(() => {
    const displayed = displayedTabs();
    if (!displayed.length) return;
    untracked(() => {
      const previous = seenTabs();
      if (displayed.some((tabId) => !previous.has(tabId))) seenTabs.set(new Set([...previous, ...displayed]));
    });
  });
  const hasBeenShown = (tab: ContextPanelTab) => displayedTabs().includes(tab.id) || seenTabs().has(tab.id);
  const changeDiffScope = (tab: ContextPanelTab, scope: PendingDiffScope) => {
    const directory = directoryKey();
    if (!directory || (tab.mode === "git" && tab.diffScope === scope)) return;
    snapshot(useUIStore).openContextPanelTab(directory, {
      mode: tab.mode, targetPath: tab.targetPath, targetDirectory: tab.mode === "diff" ? tab.targetDirectory : undefined,
      stagedDiff: scope === "staged", diffScope: scope,
    });
  };
  const hasFileTabs = () => tabs().some((tab) => tab.mode === "file");
  const hasEditorFile = () => tabs().some((tab) => tab.mode === "file" && tab.targetPath);
  const showsEditor = () => hasEditorFile() && (editorVisible() || !treeVisible());
  const fileActive = () => file().activeTab?.mode === "file";

  return (
    <>
      {hasFileTabs() ? (
        <ZonePane {...file()} className={`absolute inset-0 ${treeSide() === "left" ? "flex-row-reverse" : "flex-row"} ${fileActive() ? "flex" : "hidden"}`} testID={id("file")}>
          {preparing() || gone() ? (
            <View class="h-full min-w-0 flex-1">{gone() ? folderGone() : <SpacePreparing />}</View>
          ) : <>
            {hasEditorFile() || !treeVisible() ? (
              <View class={`h-full min-w-0 flex-1 ${hasEditorFile() && !showsEditor() ? "hidden" : ""}`}>
                {hasEditorFile() ? (
                  <FilesView {...props.files} testID={id("editor")} visible={!file().hidden && fileActive() && showsEditor()}
                    onCloseFile={(path: string) => { if (directoryKey()) snapshot(useUIStore).closeContextFile(directoryKey(), path); }} />
                ) : (
                  <View testID={id("editor-empty")} class="h-full items-center justify-center gap-3 p-6">
                    <Icon name="file-code" class="h-12 w-12 text-muted-foreground/50" />
                    <Text class={`text-center ${typography("ui-header")} text-foreground`}>{t("contextPanel.editorEmpty.title")}</Text>
                    <Text class={`max-w-sm text-center ${typography("micro")} text-muted-foreground`}>{t("contextPanel.editorEmpty.description")}</Text>
                  </View>
                )}
              </View>
            ) : null}
            <EditorTreeColumn visible={treeVisible()} fill={!showsEditor()} stretch={file().zone === "bottom"} side={treeSide()}>
              <SidebarFilesTree {...props.tree} testID={id("tree")} visible={treeVisible() && file().isOpen && fileActive()} />
            </EditorTreeColumn>
          </>}
        </ZonePane>
      ) : null}
      <Each of={chatTab() && sessionId() ? [chatTab()!.id] : []}>{() => (
        <ZonePane {...chat()} className="absolute inset-0 bg-background" testID={id("chat")}>
          <View role="region" accessibilityLabel={t("contextPanel.iframe.sessionChatTitle", { sessionID: sessionId() ?? "" })} class="h-full flex-col">
            <SideChatSessionLine {...props.sideChat} sessionId={sessionId() ?? ""} directory={chatDirectory()} />
            <View class="min-h-0 flex-1"><ChatView {...props.chat} pinnedSession={{ sessionId: sessionId() ?? "", directory: chatDirectory() }} readOnly={chatTab()?.readOnly} /></View>
          </View>
        </ZonePane>
      )}</Each>
      <Each of={browserTabs()} key={browserKey}>{(entry) => {
        const inDirectory = () => entry().directory === directoryKey();
        const isShown = () => inDirectory() && browser().activeTab?.id === entry().id;
        const siteDirectory = () => inDirectory() ? draftDirectory() ?? entry().directory : entry().directory;
        return (
          <ZonePane {...browser()} className={`absolute inset-0 ${isShown() ? "" : "invisible pointer-events-none"}`} testID={id(`browser-${entry().id}`)}>
            <View class="h-full" accessibilityElementsHidden={!isShown()}>
              <PauseClock paused={!isShown()}>
                {inDirectory() && gone() ? folderGone() : inDirectory() && preparing() ? <SpacePreparing /> : (
                  <Each of={[entry().ownerSessionId !== null && !entry().usesUserLogins && !agentSharesLogins() ? `${siteDirectory()}\u0000agent` : siteDirectory()]}>{() => (
                    <BrowserPane {...props.browser?.(entry())}
                      initialUrl={entry().targetPath ?? ""} directory={siteDirectory()} siteDirectory={siteDirectory()} tabID={entry().id} ownerSessionId={entry().ownerSessionId}
                      usesUserLogins={entry().usesUserLogins} visible={isShown() && browser().isOpen} panelOpen={inDirectory() && browser().isOpen} />
                  )}</Each>
                )}
              </PauseClock>
            </View>
          </ZonePane>
        );
      }}</Each>
      <Each of={matchingTab("git") ? [matchingTab("git")!] : []} key={(tab) => tab.id}>{(tab) => (
        <ZonePane {...git()} active={shown(git(), tab())} className={`absolute inset-0 ${shown(git(), tab()) ? "" : "hidden"}`} testID={id("git")}>
          {header(git(), shown(git(), tab()), gone() ? folderGone() : (
            <GitView {...props.git} isActive={active(git(), tab())} diffScope={tab().diffScope ?? (tab().stagedDiff ? "staged" : null)}
              onDiffScopeChange={(scope: PendingDiffScope) => { const current = git().activeTab; if (current?.mode === "git") changeDiffScope(current, scope); }} targetFilePath={tab().targetPath} />
          ))}
        </ZonePane>
      )}</Each>
      <Each of={tabs().filter((tab) => tab.mode === "diff")} key={(tab) => tab.id}>{(tab) => (
        <ZonePane {...diff()} active={shown(diff(), tab())} className={`absolute inset-0 ${shown(diff(), tab()) ? "" : "hidden"}`} testID={id(`diff-${tab().id}`)}>
          {header(diff(), shown(diff(), tab()), gone() && !tab().targetDirectory ? folderGone() : preparing() && !tab().targetDirectory ? <SpacePreparing /> : (
            <DiffView {...props.diff?.(tab())} directory={tab().targetDirectory ?? draftDirectory()} visible={active(diff(), tab())}
              hideStackedFileSidebar stackedDefaultCollapsedAll pinSelectedFileHeaderToTopOnNavigate showOpenInEditorAction flushContent
              diffScope={tab().diffScope ?? (tab().stagedDiff ? "staged" : null)}
              onDiffScopeChange={(scope: PendingDiffScope) => { const current = diff().activeTab; if (current?.mode === "diff") changeDiffScope(current, scope); }} />
          ))}
        </ZonePane>
      )}</Each>
      {matchingTab("terminal") ? (
        <ZonePane {...terminal()} className={`absolute inset-0 ${terminal().activeTab?.mode === "terminal" ? "" : "hidden"}`} testID={id("terminal")}>
          {header(terminal(), terminal().activeTab?.mode === "terminal", gone() && !matchingTab("terminal")?.targetDirectory ? folderGone() : (
            <TerminalView {...props.terminal?.(matchingTab("terminal")!)} testID={id("terminal-content")} directory={matchingTab("terminal")?.targetDirectory}
              visible={terminal().isOpen && terminal().activeTab?.mode === "terminal"}
              onLastTabClosed={() => {
                const tab = matchingTab("terminal");
                if (tab && directoryKey()) snapshot(useUIStore).closeContextPanelTab(directoryKey(), tab.id);
              }} />
          ))}
        </ZonePane>
      ) : null}
      {matchingTab("walkthrough") ? (
        <ZonePane {...walkthrough()} className={`absolute inset-0 ${walkthrough().activeTab?.mode === "walkthrough" ? "" : "hidden"}`} testID={id("walkthrough")}>
          {header(walkthrough(), walkthrough().activeTab?.mode === "walkthrough", gone() && !matchingTab("walkthrough")?.targetDirectory ? folderGone() : (
            <WalkthroughView {...props.walkthrough} directory={matchingTab("walkthrough")?.targetDirectory ?? effectiveDirectory()}
              visible={walkthrough().isOpen && walkthrough().activeTab?.mode === "walkthrough"} />
          ))}
        </ZonePane>
      ) : null}
      <Each of={tabs().filter((tab) => tab.mode === "pages" && tab.targetPath && hasBeenShown(tab))} key={(tab) => tab.id}>{(tab) => {
        const page = () => zoneFor("pages");
        const receivedId = () => tab().targetPath ?? "";
        return (
          <ZonePane {...page()} className={`absolute inset-0 ${shown(page(), tab()) ? "" : "hidden"}`} testID={id(`page-${tab().id}`)}>
            <ReceivedPagePanel {...props.receivedPage?.(receivedId())} receivedId={receivedId()} />
          </ZonePane>
        );
      }}</Each>
      <Each of={tabs().filter((tab) => isPluginContextPanelMode(tab.mode) && hasBeenShown(tab))} key={(tab) => tab.id}>{(tab) => {
        const mode = () => {
          const value = tab().mode;
          return isPluginContextPanelMode(value) ? value : null;
        };
        const pluginZone = () => zoneFor(tab().mode);
        const guest = () => {
          const plugin = mode();
          return plugin ? props.guestSurfaces?.get(pluginIdFromMode(plugin)) : undefined;
        };
        const surfaceMounted = () => active(pluginZone(), tab());
        const panelOpen = () => {
          const directoryPanel = panel();
          const zone = pluginZone().zone;
          return Boolean(directoryPanel && getZoneView(directoryPanel, zone).isOpen) || props.displacedZones?.has(zone) === true;
        };
        return () => {
          const plugin = mode();
          if (!plugin || (guest()?.sharedSurface && !guest()?.docking && !surfaceMounted())) return null;
          const visible = shown(pluginZone(), tab());
          return (
            <ZonePane {...pluginZone()} className={`absolute inset-0 ${visible ? "" : "opacity-0 pointer-events-none"}`} inert={!visible} testID={id(`plugin-${tab().id}`)}>
              <GuestPanelContent mode={plugin} sharedSurface={guest()?.sharedSurface === true} docking={guest()?.docking ?? null} surfaceMounted={surfaceMounted()} panelOpen={panelOpen()} />
            </ZonePane>
          );
        };
      }}</Each>
    </>
  );
}
