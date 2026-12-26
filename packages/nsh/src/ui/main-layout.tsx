import { effect, signal, untracked, View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import { railDockOf } from "@/lib/workspace/zones";
import type { ContextZonePlacement } from "@/lib/workspace/zones";
import type { useSessionUIStore } from "@/sync/session-ui-store";

import { ChatFrame } from "./chat-frame";
import { ChatView } from "./chat-view";
import type { CommandPalette } from "./command-palette/command-palette";
import { ContextPanel } from "./context-panel";
import { ContextPanelRail } from "./context-panel-rail";
import { ContextSurfacePanes } from "./context-surface-panes";
import { DetachedPanelRail } from "./detached-panel-rail";
import { MainCollisionBoundary } from "./dropdown-menu/main-collision-boundary";
import { ErrorBoundary } from "./error-boundary/error-boundary";
import type { FileContentSearchPalette } from "./file-content-search/file-content-search";
import { GuestHosts } from "./guest-hosts";
import { Header } from "./header";
import type { HelpDialog } from "./help-dialog/help-dialog";
import { LeadAppearanceHost } from "./lead-appearance";
import type { OpenCodeStatusDialog } from "./opencode-status/opencode-status-dialog";
import { PluginPane } from "./plugin-pane";
import { ProjectActionsProvider } from "./project-actions-provider";
import { SessionDialogs } from "./session-dialogs";
import { SessionSidebar } from "./session-sidebar";
import { Sidebar } from "./sidebar";
import type { SidebarPeek } from "./sidebar";
import type { SidebarListControlsSlot } from "./sidebar-header";
import { SidebarTopBar } from "./sidebar-top-bar";
import { SpaceActionsSheetHost, SpaceDeleteDialogHost } from "./space-dialog-hosts";
import { TitlebarLeftControls } from "./titlebar-left-controls";
import { ZoneDropOverlay } from "./zone-drop-overlay";

type Surface = "run" | "scheduled-tasks" | "archive" | "integrations" | "usage" | "source-board" | "overview" | "worktrees" | "spaces";
type Dialog = "command" | "file-search" | "help" | "project-actions" | "diagnostics" | "space-access" | "space-apply" | "space-setup-output";
type Draft = Pick<ReturnType<typeof useSessionUIStore.getState>["newSessionDraft"], "open">;
type ViewFactory = () => JSX.Element;
type ChildProps<C extends (props: never) => JSX.Element> = Parameters<C>[0];
type ViewLoader = () => Promise<ViewFactory>;

export type MainLayoutProps = {
  testID?: string;
  isMobile?: boolean;
  isSidebarOpen?: boolean;
  isSettingsDialogOpen?: boolean;
  setSettingsDialogOpen?: (open: boolean) => void;
  sidebarPeek?: SidebarPeek;
  isolatedSpacesEnabled?: boolean;
  contextPanelDetached?: boolean;
  contextSurfaceZones?: ContextZonePlacement;
  surfacePages?: readonly Surface[];
  openDialogs?: readonly Dialog[];
  openGuestPageId?: string | null;
  guestPages?: readonly { id: string }[];
  runtimeKey?: string;
  currentSessionId?: string | null;
  newSessionDraft?: Draft;
  closeGuestPage?: () => void;
  closeMainSurfaces?: () => void;
  closeDialog?: (dialog: Dialog) => void;
  setIsMobile?: (mobile: boolean) => void;
  setChatCovered?: (covered: boolean) => void;
  followZonePlacement?: () => () => void;
  registerCloseTabTarget?: (close: () => void, main: ViewRef, priority: number) => () => void;
  onChatFrameRef?: (view: ViewRef) => void;
  commandPalette?: Omit<ChildProps<typeof CommandPalette>, "open" | "onOpenChange">;
  fileSearch?: Omit<ChildProps<typeof FileContentSearchPalette>, "visible" | "onOpenChange">;
  helpDialog?: Omit<ChildProps<typeof HelpDialog>, "open" | "onOpenChange">;
  diagnosticsDialog?: Omit<ChildProps<typeof OpenCodeStatusDialog>, "open" | "onOpenChange">;
  zoneFitArbiter?: JSX.Element;
  devTools?: JSX.Element;
  renderSidebar?: (slot: { isVisible: boolean; listControlsSlot: SidebarListControlsSlot }) => JSX.Element;
  renderCenter?: (slot: { active: boolean }) => JSX.Element;
  renderContextPanel?: (zone: "left" | "bottom" | "right") => JSX.Element;
  surfaceLoaders?: Partial<Record<Surface, ViewLoader>>;
  dialogLoaders?: Partial<Record<Dialog, ViewLoader>>;
};

const SURFACES: readonly Surface[] = ["run", "scheduled-tasks", "archive", "integrations", "usage", "source-board", "overview", "worktrees", "spaces"];
const DIALOGS: readonly Dialog[] = ["command", "file-search", "help", "project-actions", "diagnostics", "space-access", "space-apply", "space-setup-output"];
const SPACE_DIALOGS: readonly Dialog[] = ["space-access", "space-apply", "space-setup-output"];
const surfaceLoaders = {
  run: async () => { const { RunOverview } = await import("./run-overview"); return () => <RunOverview />; },
  "scheduled-tasks": async () => { const { ScheduledTasksDialog } = await import("./scheduled-tasks-dialog"); return () => <ScheduledTasksDialog />; },
  archive: async () => { const { ArchiveView } = await import("./archive-view"); return () => <ArchiveView />; },
  integrations: async () => { const { IntegrationsCatalogView } = await import("./integrations-catalog-view"); return () => <IntegrationsCatalogView />; },
  usage: async () => { const { UsageStatsView } = await import("./usage-stats-view"); return () => <UsageStatsView />; },
  "source-board": async () => { const { SourceBoardView } = await import("./source-board-view"); return () => <SourceBoardView />; },
  overview: async () => { const { OverviewView } = await import("./overview-view"); return () => <OverviewView />; },
  worktrees: async () => { const { WorktreesView } = await import("./worktrees-view"); return () => <WorktreesView />; },
  spaces: async () => { const { SpacesView } = await import("./spaces-view"); return () => <SpacesView />; },
} satisfies Record<Surface, ViewLoader>;
const part = (id: string | undefined, name: string) => id ? `${id}-${name}` : undefined;

function OnDemand(props: { needed: boolean; load: ViewLoader; onFailure: () => void }) {
  const loaded = signal<{ source: ViewLoader; view: ViewFactory } | null>(null);
  effect(() => {
    const source = props.load;
    if (!props.needed || untracked(loaded)?.source === source) return;
    let active = true;
    void source().then((view) => {
      if (active) loaded.set({ source, view });
    }, () => {
      if (active) props.onFailure();
    });
    return () => { active = false; };
  });
  return <>{props.needed && loaded()?.source === props.load ? loaded()?.view() : null}</>;
}

function LeftSidebar(props: MainLayoutProps) {
  const listControls = signal<JSX.Element | null>(null);
  const listControlsSlot = { show: (controls: JSX.Element | null) => listControls.set(controls) };
  const peek = () => !props.isSidebarOpen && !props.isMobile ? props.sidebarPeek : undefined;
  return (
    <Sidebar isOpen={props.isSidebarOpen ?? false} isMobile={props.isMobile ?? false} class="border-border"
      topBar={<SidebarTopBar actionsSlotRef={() => undefined}>{listControls()}</SidebarTopBar>} peek={peek()}>
      {props.renderSidebar
        ? props.renderSidebar({ isVisible: !!props.isSidebarOpen || !!peek()?.state, listControlsSlot })
        : <SessionSidebar isVisible={!!props.isSidebarOpen || !!peek()?.state} listControlsSlot={listControlsSlot} />}
    </Sidebar>
  );
}

export function MainLayout(props: MainLayoutProps = {}) {
  const main = signal<ViewRef | null>(null);
  const railAtBottom = () => railDockOf(props.contextSurfaceZones ?? {}) === "bottom";
  const guest = () => props.guestPages?.find((page) => page.id === props.openGuestPageId);
  const surfaceOpen = (surface: Surface) => (surface !== "spaces" || props.isolatedSpacesEnabled === true) && props.surfacePages?.includes(surface) === true;
  const covered = () => SURFACES.some(surfaceOpen) || !!guest();
  const chatActive = () => !covered() && !props.isSettingsDialogOpen;
  const closeSurfaces = () => props.closeMainSurfaces?.();
  const closeDialog = (dialog: Dialog) => props.closeDialog?.(dialog);
  let previousRuntime = props.runtimeKey;
  let previousSession = props.currentSessionId;
  let previousDraft = props.newSessionDraft;

  effect(() => props.followZonePlacement?.());
  effect(() => {
    const runtime = props.runtimeKey;
    const runtimeChanged = runtime !== previousRuntime;
    previousRuntime = runtime;
    if (props.openGuestPageId && (runtimeChanged || !guest())) untracked(() => props.closeGuestPage?.());
  });
  effect(() => {
    const session = props.currentSessionId;
    const draft = props.newSessionDraft;
    const selected = !!session && session !== previousSession;
    const draftOpened = draft?.open && draft !== previousDraft;
    previousSession = session;
    previousDraft = draft;
    if (selected || draftOpened) untracked(closeSurfaces);
  });
  effect(() => {
    const active = covered();
    untracked(() => props.setChatCovered?.(active));
  });
  effect(() => {
    const publish = props.setChatCovered;
    return () => publish?.(false);
  });
  effect(() => {
    const ref = main();
    if (ref && covered()) return props.registerCloseTabTarget?.(closeSurfaces, ref, 1);
  });
  effect(() => {
    const mobile = props.isMobile ?? false;
    untracked(() => props.setIsMobile?.(mobile));
  });

  const dialogs = {
    command: async () => {
      const { CommandPalette } = await import("./command-palette/command-palette");
      return () => props.commandPalette ? <CommandPalette {...props.commandPalette} open={dialogOpen("command")} onOpenChange={(open) => { if (!open) closeDialog("command"); }} /> : null;
    },
    "file-search": async () => {
      const { FileContentSearchPalette } = await import("./file-content-search/file-content-search");
      return () => props.fileSearch ? <FileContentSearchPalette {...props.fileSearch} visible={dialogOpen("file-search")} onOpenChange={(open) => { if (!open) closeDialog("file-search"); }} /> : null;
    },
    help: async () => {
      const { HelpDialog } = await import("./help-dialog/help-dialog");
      return () => props.helpDialog ? <HelpDialog {...props.helpDialog} open={dialogOpen("help")} onOpenChange={(open) => { if (!open) closeDialog("help"); }} /> : null;
    },
    "project-actions": async () => { const { ProjectActionsDialog } = await import("./project-actions-dialog"); return () => <ProjectActionsDialog />; },
    diagnostics: async () => {
      const { OpenCodeStatusDialog } = await import("./opencode-status/opencode-status-dialog");
      return () => props.diagnosticsDialog ? <OpenCodeStatusDialog {...props.diagnosticsDialog} open={dialogOpen("diagnostics")} onOpenChange={(open) => { if (!open) closeDialog("diagnostics"); }} /> : null;
    },
    "space-access": async () => { const { SpaceAccessDialog } = await import("./space-access-dialog"); return () => <SpaceAccessDialog />; },
    "space-apply": async () => { const { SpaceApplyDialog } = await import("./space-apply-dialog"); return () => <SpaceApplyDialog />; },
    "space-setup-output": async () => { const { SpaceSetupOutputDialog } = await import("./space-setup-output"); return () => <SpaceSetupOutputDialog />; },
  } satisfies Record<Dialog, ViewLoader>;
  const dialogOpen = (dialog: Dialog) => (!SPACE_DIALOGS.includes(dialog) || props.isolatedSpacesEnabled === true) && props.openDialogs?.includes(dialog) === true;
  const loadSettings = async () => {
    const { SettingsWindow } = await import("./settings-window");
    return () => <SettingsWindow open={props.isSettingsDialogOpen === true} onOpenChange={(open) => props.setSettingsDialogOpen?.(open)} />;
  };
  const lazySurface = (surface: Surface) => (
    <OnDemand needed={surfaceOpen(surface)} load={props.surfaceLoaders?.[surface] ?? surfaceLoaders[surface]} onFailure={closeSurfaces} />
  );
  const panel = (zone: "left" | "bottom" | "right") => {
    if (zone !== "right" && props.contextPanelDetached) return null;
    return props.renderContextPanel ? props.renderContextPanel(zone) : <ContextPanel zone={zone} />;
  };
  return (
    <ProjectActionsProvider>
      <View testID={props.testID} class="relative h-full flex-row bg-background">
        {DIALOGS.map((dialog) => SPACE_DIALOGS.includes(dialog) && !props.isolatedSpacesEnabled ? null : (
          <OnDemand needed={dialogOpen(dialog)} load={props.dialogLoaders?.[dialog] ?? dialogs[dialog]} onFailure={() => closeDialog(dialog)} />
        ))}
        <SessionDialogs />
        <LeadAppearanceHost />
        {props.isolatedSpacesEnabled ? <><SpaceActionsSheetHost /><SpaceDeleteDialogHost testID={part(props.testID, "space-delete")} /></> : null}
        <TitlebarLeftControls />
        <View class="min-w-0 flex-1 flex-row overflow-hidden bg-oc-shell">
          <LeftSidebar {...props} />
          <View class="relative min-w-0 flex-1 flex-col">
            <Header />
            <View testID={part(props.testID, "workspace")} class={`relative min-h-0 flex-1 ${railAtBottom() ? "flex-col" : "flex-row"}`}>
              <View class="relative min-h-0 min-w-0 flex-1 flex-col">
                <View testID={part(props.testID, "row")} class="relative min-h-0 flex-1 flex-row">
                  {panel("left")}
                  <View class="relative min-h-0 min-w-0 flex-1 flex-row">
                    <View class="relative min-h-0 min-w-0 flex-1 flex-col">
                      <ChatFrame
                        testID={part(props.testID, "chat-frame")}
                        flushStart={props.isSidebarOpen === true && !props.isMobile}
                        bottomGap={props.contextPanelDetached === true}
                        covered={covered()}
                      >
                        <View testID={part(props.testID, "main")} ref={main.set} role="region" class="relative min-h-0 flex-1 overflow-hidden">
                          <View testID={part(props.testID, "chat")} ref={props.onChatFrameRef} class="absolute inset-0"
                            style={{ visibility: covered() ? "hidden" : "visible" }} accessibilityElementsHidden={covered()}>
                            <MainCollisionBoundary.Provider value={main}>
                              <ErrorBoundary>{props.renderCenter ? props.renderCenter({ active: chatActive() }) : <ChatView active={chatActive()} />}</ErrorBoundary>
                            </MainCollisionBoundary.Provider>
                          </View>
                          {SURFACES.map((surface) => surface === "usage" ? (
                            surfaceOpen(surface) ? <View testID={part(props.testID, "usage")} class="absolute inset-0 z-10 bg-background"><ErrorBoundary>{lazySurface(surface)}</ErrorBoundary></View> : null
                          ) : surface === "spaces" && !surfaceOpen(surface) ? null : (
                            <ErrorBoundary>{lazySurface(surface)}</ErrorBoundary>
                          ))}
                          {(() => {
                            const guestPage = guest();
                            return guestPage ? (
                              <View testID={part(props.testID, "guest")} class="absolute inset-0 z-10 bg-background">
                                <ErrorBoundary><PluginPane mode={`plugin:${guestPage.id}`} surface="page" item={null} onDismiss={props.closeGuestPage} /></ErrorBoundary>
                              </View>
                            ) : null;
                          })()}
                        </View>
                      </ChatFrame>
                      {panel("bottom")}
                    </View>
                    {panel("right")}
                    {props.contextPanelDetached ? null : <><ContextSurfacePanes /><ZoneDropOverlay />{props.zoneFitArbiter}</>}
                  </View>
                </View>
              </View>
              <View testID={part(props.testID, "rail")}>
                <ErrorBoundary>{props.contextPanelDetached ? <DetachedPanelRail horizontal={railAtBottom()} /> : <ContextPanelRail />}</ErrorBoundary>
              </View>
              <ErrorBoundary><GuestHosts /></ErrorBoundary>
            </View>
          </View>
        </View>
        <OnDemand needed={props.isSettingsDialogOpen === true} load={loadSettings} onFailure={() => props.setSettingsDialogOpen?.(false)} />
        {props.devTools}
      </View>
    </ProjectActionsProvider>
  );
}
