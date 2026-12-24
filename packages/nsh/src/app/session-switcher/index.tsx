import { cleanup, Clipboard, effect, platform, signal, untracked } from "nsh";
import type { Accessor, JSX, ViewRef } from "nsh";
import { useMemo } from "react";

import { reservedComposerCommandNames } from "@/components/chat/composer/submit/guestCommands";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { useComposerConfigDirectory } from "@/hooks/useComposerConfigDirectory";
import { useGuestActions, useGuestCommands } from "@/hooks/useGuestSurfaces";
import type { ProjectEntry } from "@/lib/api/types";
import { toastContextFileOpenFailure, validateContextFileOpen } from "@/lib/contextFileOpenGuard";
import { guestSessionActions, type GuestActionEntry } from "@/lib/guests/actions";
import { guestPackageIconSrc, resolveGuestIconName } from "@/lib/guests/icon";
import { guardGuestPageLeave } from "@/lib/guests/page-dirty";
import { runGuestSessionAction } from "@/lib/guests/session-action";
import { useGuestsStore } from "@/lib/guests/store";
import { showOpenCodeStatus } from "@/lib/openCodeStatus";
import { openSessionLink } from "@/lib/router/openSessionFromRoute";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeUrlResolver } from "@/lib/runtime-url";
import type { Session } from "@/lib/opencode/model";
import {
  addProject,
  openArchive,
  openNewWorktreeDialog,
  openNotes,
  openOverview,
  openTodos,
  pinCurrentSession,
  showContextUsage,
  toggleReasoningTraces,
} from "@/lib/paletteCommands";
import { restartOpenCodeWithFeedback } from "@/lib/restartOpenCode";
import { machineProjectInView } from "@/lib/worktrees/machineProjectInView";
import { GLOBAL_SESSIONS_FULL_REFRESH_INTERVAL_MS } from "@/hooks/useGlobalSessionsPolling";
import { useSettingsRuntimeContext } from "@/hooks/useSettingsRuntimeContext";
import { useTabletLayout } from "@/lib/device";
import { getSettingsNavIcon, SETTINGS_PAGE_METADATA, type SettingsPageSlug, type SettingsRuntimeContext } from "@/lib/settings/metadata";
import { createDraftQuickWorktree } from "../draft/quick-worktree";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";
import {
  refreshGlobalSessionsWhenShown,
  resolveGlobalSessionDirectory,
  useGlobalSessionsStore,
} from "@/stores/useGlobalSessionsStore";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { selectCommandsForComposer, useCommandsStore } from "@/stores/useCommandsStore";
import { useFileSearchStore } from "@/stores/useFileSearchStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionPinnedStore } from "@/stores/useSessionPinnedStore";
import { useSessionOrderingStore } from "@/sync/session-ordering";
import { openOrToggleLeadDraft } from "@/sync/session-lead";
import { useSessionTurnActivity } from "@/sync/global-session-status";
import { useHasSessionTurnDuration } from "@/sync/session-turn-duration";
import { useInputStore } from "@/sync/input-store";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { useSessionWorktreeStore } from "@/sync/session-worktree-store";
import { useSessionMessageRecordsForExport } from "@/sync/use-sync";

import { t } from "../../lib/i18n";
import { memo, select, snapshot, track } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { CommandPalette as CommandPaletteView, type ViewMode } from "../../ui/command-palette/command-palette";
import { appearanceCommands } from "../../ui/command-palette-appearance";
import { createCommands } from "../../ui/command-palette-create-commands";
import { GuestActionHosts } from "../../ui/guest-hosts";
import type { IconName } from "../../ui/icon";
import { icons } from "../../ui/icons";
import { MobileSessionSwitcher } from "../../ui/mobile-session-switcher";
import { OpenCodeStatusDialog } from "../../ui/opencode-status/opencode-status-dialog";
import type { HeapSnapshotState } from "../../ui/opencode-status/opencode-status.states";
import { SessionSwitcherDropdown } from "../../ui/session-switcher-dropdown";
import { copySessionLink } from "../../ui/session-menu-actions";
import { toast } from "../../ui/toast";
import type { SessionSwitcherSources } from "../../ui/session-switcher-dropdown";
import { translateUi } from "../../lib/i18n/ui-translate";
import { effectiveDirectory } from "../shell/shell-state";
import { workspaceNative } from "../sidebar/native-source";
import { openMessageHit, paletteMessageSearch } from "./palette-messages";
import { paletteFileEntries, paletteGroups, settingsTitle, type PaletteCommand, type PaletteSettingsPage } from "./palette";
import {
  buildSwitcherItems,
  compactDateLabel,
  findSwitcherItemAncestorIds,
  sessionActivityTime,
  switcherSessions,
  SWITCHER_MAX_PARENTS,
} from "./switcher-items";
import { liveBranches, liveTurns, mobileRowState, switcherStatusById, type SwitcherNative } from "./switcher-status";

export type { SwitcherNative } from "./switcher-status";


export function switcherNative(given: SwitcherNative | undefined): Accessor<SwitcherNative | null> {
  const native = signal<SwitcherNative | null>(given ?? null);
  if (!given) {
    let active = true;
    cleanup(() => { active = false; });
    void workspaceNative().then((value) => { if (active) native.set(value); }).catch(() => undefined);
  }
  return native;
}

const sameList = <T,>(left: readonly T[], right: readonly T[]) => left.length === right.length && left.every((value, index) => value === right[index]);

export type SessionSwitcherSourcesInput = {
  enabled: Accessor<boolean>;
  scopeProjectId?: Accessor<string | null | undefined>;
  native: Accessor<SwitcherNative | null>;
  currentSessionId?: Accessor<string | null>;
};

export function sessionSwitcherSources(input: SessionSwitcherSourcesInput): Accessor<SessionSwitcherSources> {
  const activeSessions = select(useGlobalSessionsStore, (state) => state.activeSessions);
  const projects = select(useProjectsStore, (state) => state.projects);
  const worktrees = select(useSessionUIStore, (state) => state.availableWorktreesByProject);
  const storeSessionId = select(useSessionUIStore, (state) => state.currentSessionId);
  const currentSessionId = () => (input.currentSessionId ? input.currentSessionId() : storeSessionId());
  const branches = memo(() => liveBranches(input.native()));

  const items = memo(() => input.enabled() ? buildSwitcherItems({
    activeSessions: activeSessions(),
    projects: projects(),
    availableWorktreesByProject: worktrees(),
    branches: branches(),
    scopeProjectId: input.scopeProjectId?.() ?? null,
    currentSessionId: currentSessionId(),
    maxParents: SWITCHER_MAX_PARENTS,
  }) : [], sameList);
  const listed = memo(() => switcherSessions(items()), sameList);
  const turns = memo(() => input.enabled() ? liveTurns(input.native(), activeSessions()) : null);

  return memo(() => {
    const sessions = listed();
    const now = Date.now();
    const current = currentSessionId();
    const live = turns();
    return {
      items: items(),
      statusById: live ? switcherStatusById(sessions, live) : undefined,
      timeLabelById: new Map(sessions.map((session) => [session.id, compactDateLabel(sessionActivityTime(session) || now, now)])),
      currentSessionAncestorIds: current ? findSwitcherItemAncestorIds(items(), current) : null,
    };
  });
}

export function headerSessionSwitcherSources(native?: SwitcherNative): Accessor<SessionSwitcherSources> {
  const open = select(useUIStore, (state) => state.isSessionDropdownOpen);
  return sessionSwitcherSources({ enabled: open, native: switcherNative(native) });
}

export type SessionSwitcherProps = {
  open?: boolean;
  onClose?: () => void;
  onSelectSession: (sessionId: string) => void;
  children?: JSX.Element;
  mobile?: boolean;
  scopeProjectId?: string | null;
  native?: SwitcherNative;
  anchorRef?: Accessor<ViewRef | null>;
  testID?: string;
};

export function SessionSwitcher(props: SessionSwitcherProps) {
  const storeMobile = select(useUIStore, (state) => state.isMobile);
  const dropdownOpen = select(useUIStore, (state) => state.isSessionDropdownOpen);
  const mobile = () => props.mobile ?? storeMobile();
  const isOpen = () => (mobile() ? props.open === true : dropdownOpen());
  const native = switcherNative(props.native);
  const sources = sessionSwitcherSources({ enabled: isOpen, scopeProjectId: () => props.scopeProjectId, native });

  effect(() => {
    const wanted = props.open;
    if (mobile() || wanted === undefined) return;
    if (snapshot(useUIStore).isSessionDropdownOpen !== wanted) snapshot(useUIStore).setSessionDropdownOpen(wanted);
  });

  let wasOpen = untracked(dropdownOpen);
  effect(() => {
    const open = dropdownOpen();
    if (wasOpen && !open && !untracked(mobile)) props.onClose?.();
    wasOpen = open;
  });

  cleanup(useSessionUIStore.subscribe((state, previous) => {
    const id = state.currentSessionId;
    if (!id || id === previous.currentSessionId) return;
    const open = untracked(mobile) ? props.open === true : snapshot(useUIStore).isSessionDropdownOpen;
    if (open) props.onSelectSession(id);
  }));

  const tabletLayout = useHook(() => useTabletLayout().enabled);
  const rowStatus = (sessionId: string) => {
    const activity = useHook(() => useSessionTurnActivity(sessionId));
    const status = () => sources().statusById?.get(sessionId);
    const turnActivity = () => activity() ?? status()?.activity ?? null;
    const hasDuration = useHook(() => useHasSessionTurnDuration(sessionId, turnActivity() !== null));
    return () => ({ ...mobileRowState(status()), turnActivity: turnActivity(), hasActivityDuration: hasDuration() });
  };

  return () => {
    if (mobile()) {
      return (
        <MobileSessionSwitcher
          testID={props.testID}
          open={props.open === true}
          onClose={() => props.onClose?.()}
          items={isOpen() ? sources().items : []}
          anchorRef={props.anchorRef}
          useRowState={rowStatus}
          isTabletLayout={tabletLayout()}
          timeLabel={(session: Session) => sources().timeLabelById?.get(session.id) ?? compactDateLabel(sessionActivityTime(session))}
          onShown={() => { void refreshGlobalSessionsWhenShown(GLOBAL_SESSIONS_FULL_REFRESH_INTERVAL_MS); }}
        />
      );
    }
    if (!props.children) return null;
    return (
      <SessionSwitcherDropdown
        testID={props.testID}
        align="start"
        scopeProjectId={props.scopeProjectId}
        sources={sources()}
      >
        {props.children}
      </SessionSwitcherDropdown>
    );
  };
}

const COMMAND_ICONS = new Map<string, IconName>([
  ["new-session", "add"],
  ["new-worktree", "flashlight"],
  ["new-worktree-dialog", "worktree"],
  ["new-lead", "lead"],
  ["cycle-theme", "palette"],
  ["toggle-reasoning-traces", "brain-ai-3"],
]);

const UNREACHABLE_COMMANDS = new Set(["cycle-theme"]);

const isIconName = (name: string): name is IconName => name in icons;
const touchDevice = () => platform.idiom === "phone" || platform.idiom === "pad";

function settingsPageIcon(slug: SettingsPageSlug): IconName | "mcp" {
  if (slug === "mcp") return "mcp";
  const icon = getSettingsNavIcon(slug);
  return icon && isIconName(icon) ? icon : "settings-3";
}

function paletteSettingsPages(runtime: SettingsRuntimeContext): PaletteSettingsPage[] {
  return SETTINGS_PAGE_METADATA
    .filter((page) => page.slug !== "home" && (page.isAvailable?.(runtime) ?? true))
    .map((page) => ({
      slug: page.slug,
      searchText: `${settingsTitle(page.slug)} ${page.title} ${page.group} ${(page.keywords ?? []).join(" ")}`,
      icon: settingsPageIcon(page.slug),
    }));
}

function paletteCommands(isMobile: boolean, overviewAvailable: boolean): PaletteCommand[] {
  const ui = () => snapshot(useUIStore);
  const run = (fn: () => void | boolean | Promise<void>) => () => { void fn(); };
  const withIcon = (entry: { id: string; title: string; shortcutId?: PaletteCommand["shortcutId"]; secondary?: boolean; onSelect: () => void }): PaletteCommand[] => {
    const icon = COMMAND_ICONS.get(entry.id);
    return icon && !UNREACHABLE_COMMANDS.has(entry.id) ? [{ ...entry, icon }] : [];
  };

  const created = createCommands({
    t,
    run,
    startSession: () => {
      guardGuestPageLeave(() => {
        ui().setSessionSwitcherOpen(false);
        snapshot(useSessionUIStore).openNewSessionDraft();
      });
    },
    createWorktreeSession: () => createDraftQuickWorktree(machineProjectInView()),
    openNewWorktreeDialog,
    openOrToggleLeadDraft: () => openOrToggleLeadDraft(),
  }).flatMap(withIcon);
  const appearance = appearanceCommands(t, run, {
    toggleReasoningTraces,
  }).flatMap(withIcon);
  const sidebarTitle = isMobile ? t("commandPalette.item.showSessionSwitcher") : t("commandPalette.item.toggleSidebar");

  const currentSession = () => snapshot(useSessionUIStore).currentSessionId;
  const copyCurrentSessionId = () => {
    const sessionId = currentSession();
    if (!sessionId) return;
    void Clipboard.writeText(sessionId).catch(() => "failed" as const).then((result) => {
      if (result === "failed") toast.error(t("sessions.sidebar.session.copyId.error"));
      else toast.success(t("sessions.sidebar.session.copyId.success"));
    });
  };

  return [
    ...created,
    {
      id: "add-project",
      title: t("commandPalette.item.addProject"),
      icon: "folder-add",
      shortcutId: "add_project",
      onSelect: run(addProject),
    },
    {
      id: "toggle-sidebar",
      title: sidebarTitle,
      icon: "layout-left",
      shortcutId: "toggle_sidebar",
      onSelect: () => {
        if (isMobile) ui().setSessionSwitcherOpen(!ui().isSessionSwitcherOpen);
        else ui().toggleSidebar();
      },
    },
    {
      id: "toggle-terminal",
      title: t("commandPalette.item.toggleTerminal"),
      icon: "terminal-box",
      shortcutId: "toggle_terminal",
      onSelect: () => {
        const directory = snapshot(useDirectoryStore).currentDirectory;
        if (directory) ui().openContextSurface(directory, "terminal");
      },
    },
    {
      id: "context-usage",
      title: t("commandPalette.item.showContextUsage"),
      icon: "pie-chart",
      shortcutId: "show_context_usage",
      onSelect: run(showContextUsage),
    },
    ...appearance,
    {
      id: "open-status",
      secondary: true,
      title: t("commandPalette.item.showOpenCodeStatus"),
      icon: "pulse",
      shortcutId: "show_opencode_status",
      onSelect: () => { void showOpenCodeStatus(); },
    },
    {
      id: "open-settings",
      title: t("commandPalette.item.openSettings"),
      icon: "settings-3",
      shortcutId: "open_settings",
      onSelect: () => ui().setSettingsDialogOpen(true),
    },
    ...(overviewAvailable ? [{
      id: "open-overview",
      secondary: true,
      title: t("overview.title"),
      icon: "compass-3" as const,
      shortcutId: "open_overview" as const,
      onSelect: run(openOverview),
    }] : []),
    {
      id: "open-source-board",
      secondary: true,
      title: t("sourceBoard.title"),
      icon: "git-pull-request",
      shortcutId: "toggle_source_board",
      onSelect: () => ui().setSourceBoardOpen(true),
    },
    {
      id: "pin-session",
      secondary: true,
      title: t("commandPalette.item.pinSession"),
      icon: "pushpin",
      shortcutId: "pin_current_session",
      onSelect: run(pinCurrentSession(translateUi)),
    },
    {
      id: "copy-session-id",
      secondary: true,
      title: t("commandPalette.item.copySessionId"),
      icon: "file-copy",
      shortcutId: "copy_current_session_id",
      onSelect: copyCurrentSessionId,
    },
    {
      id: "copy-session-link",
      secondary: true,
      title: t("commandPalette.item.copySessionLink"),
      icon: "link",
      onSelect: () => {
        const sessionId = currentSession();
        if (sessionId) void copySessionLink(sessionId);
      },
    },
    {
      id: "open-archive",
      secondary: true,
      title: t("commandPalette.item.openArchive"),
      icon: "archive",
      shortcutId: "open_archive",
      onSelect: run(openArchive),
    },
    {
      id: "open-notes",
      secondary: true,
      title: t("commandPalette.item.openNotes"),
      icon: "sticky-note",
      shortcutId: "open_notes",
      onSelect: run(openNotes),
    },
    {
      id: "open-todos",
      secondary: true,
      title: t("commandPalette.item.openTodos"),
      icon: "checkbox-circle",
      shortcutId: "open_todos",
      onSelect: run(openTodos),
    },
    {
      id: "restart-opencode",
      secondary: true,
      title: t("commandPalette.item.restartOpenCode"),
      icon: "restart",
      shortcutId: "restart_opencode",
      onSelect: () => { void restartOpenCodeWithFeedback(translateUi); },
    },
  ];
}

export type CommandPaletteProps = {
  open?: boolean;
  onClose?: () => void;
  native?: SwitcherNative;
};

export function CommandPalette(props: CommandPaletteProps) {
  const storeOpen = select(useUIStore, (state) => state.isCommandPaletteOpen);
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const overviewAvailable = select(useUIStore, (state) => state.overviewFeatureAvailable);
  const shortcutOverrides = select(useUIStore, (state) => state.shortcutOverrides);
  const open = () => props.open ?? storeOpen();
  const native = switcherNative(props.native);
  const branches = memo(() => liveBranches(native()));

  const directory = memo(() => {
    const ui = track(useSessionUIStore);
    const id = ui.currentSessionId;
    const attachment = id ? track(useSessionWorktreeStore).getAttachment(id) : undefined;
    return effectiveDirectory(ui, attachment) ?? "";
  });
  const contextPanel = memo(() => {
    const key = directory() ? normalizeContextPanelDirectoryKey(directory()) : "";
    return key ? track(useUIStore).contextPanelByDirectory[key] : undefined;
  });
  const commands = memo(() => paletteCommands(isMobile(), overviewAvailable()));
  const extensions = useHook(() => {
    const hasSession = useSessionUIStore((state) => Boolean(state.currentSessionId));
    const target = useComposerConfigDirectory(directory());
    const composerCommands = useCommandsStore((state) => selectCommandsForComposer(state, target));
    const actions = useGuestActions();
    const reservedNames = useMemo(() => reservedComposerCommandNames(composerCommands), [composerCommands]);
    const guestCommands = useGuestCommands(reservedNames);
    const guests = useGuestsStore((state) => state.guests);
    const loadRecords = useSessionMessageRecordsForExport();
    const runSessionAction = (entry: GuestActionEntry) => {
      const { currentSessionId: id, currentSessionDirectory } = snapshot(useSessionUIStore);
      if (!id) return;
      const session = snapshot(useGlobalSessionsStore).entityById.get(id);
      const directory = (session ? resolveGlobalSessionDirectory(session) : null) ?? currentSessionDirectory;
      void runGuestSessionAction({
        entry,
        t: translateUi,
        session: { id, title: session?.title, directory },
        loadRecords: async () => directory ? loadRecords({ directory, sessionID: id }).catch(() => null) : null,
        onLoadFailed: () => toast.error(translateUi("sessions.sidebar.session.export.failedLoadHistory")),
      });
    };

    const authenticatedAsset = getRuntimeUrlResolver().authenticatedAsset;
    const guestIcons = new Map(guests.map((guest) => [guest.id, guest.icon]));
    return [
      ...(hasSession ? guestSessionActions(actions).map((entry): PaletteCommand => ({
        id: `extension-action:${entry.nodeId ?? "local"}:${entry.guest.id}:${entry.action.id}`,
        secondary: true,
        title: entry.action.label,
        detail: entry.guest.name,
        keywords: entry.guest.name,
        guestIcon: { icon: entry.icon, iconSrc: entry.iconSrc },
        onSelect: () => runSessionAction(entry),
      })) : []),
      ...guestCommands.map(({ guestId, guestName, command, nodeId }): PaletteCommand => {
        const icon = nodeId ? "" : guestIcons.get(guestId) ?? "";
        return {
          id: `extension-command:${nodeId ?? "local"}:${guestId}:${command.name}`,
          secondary: true,
          title: `/${command.name}`,
          detail: guestName,
          keywords: `${guestName} ${command.description ?? ""}`,
          guestIcon: { icon: resolveGuestIconName(icon), iconSrc: guestPackageIconSrc(guestId, icon, authenticatedAsset) },
          onSelect: () => guardGuestPageLeave(() => {
            const ui = snapshot(useUIStore);
            ui.setSettingsDialogOpen(false);
            ui.closeMainSurfaces();
            snapshot(useInputStore).setPendingInputText(command.name, "slash-command");
          }),
        };
      }),
    ];
  });
  const settingsRuntime = useHook(() => useSettingsRuntimeContext(!touchDevice(), isMobile()));
  const settingsPages = memo(() => paletteSettingsPages(settingsRuntime()));

  const openSession = (session: Session) => {
    snapshot(useSessionUIStore).setCurrentSession(session.id, resolveGlobalSessionDirectory(session));
  };
  const openArchivedSession = (session: Session) => {
    void openSessionLink(session.id, null);
  };

  const paletteQuery = signal("");
  const paletteMode = signal<ViewMode>("all");
  const messageSearch = paletteMessageSearch({
    open,
    query: paletteQuery,
    mode: paletteMode,
    onOpenMessage: openMessageHit,
  });

  const local = (query: string) => ({ ...localGroups(query), ...messageSearch.groups() });
  const localGroups = (query: string) => {
    const globals = track(useGlobalSessionsStore);
    const sessionUi = track(useSessionUIStore);
    return paletteGroups({
      commands: [...commands(), ...extensions()],
      settingsPages: settingsPages(),
      activeSessions: globals.activeSessions,
      archivedSessions: globals.archivedSessions,
      projects: track(useProjectsStore).projects,
      pinnedSessionIds: track(useSessionPinnedStore).ids,
      sessionOrderRanks: track(useSessionOrderingStore).rankById,
      availableWorktreesByProject: sessionUi.availableWorktreesByProject,
      worktreeMetadata: sessionUi.worktreeMetadata,
      branches: branches(),
      shortcutOverrides: shortcutOverrides(),
      directory: directory(),
      contextPanel: contextPanel(),
      openSession,
      openArchivedSession,
      openSettingsPage: (slug: SettingsPageSlug) => {
        snapshot(useUIStore).setSettingsPage(slug);
        snapshot(useUIStore).setSettingsDialogOpen(true);
      },
      openProject: (project: ProjectEntry) => {
        guardGuestPageLeave(() => snapshot(useSessionUIStore).openNewSessionDraft({ selectedProjectId: project.id, directoryOverride: project.path }));
      },
      openFile,
    }, query);
  };

  const openFile = (path: string) => {
    const dir = untracked(directory);
    if (!dir) return;
    const files = getRegisteredRuntimeAPIs()?.files;
    if (!files) {
      snapshot(useUIStore).openContextFile(dir, path);
      return;
    }
    void validateContextFileOpen(files, path, { directory: dir })
      .then((validation) => {
        if (validation.ok) snapshot(useUIStore).openContextFile(dir, path);
        else toastContextFileOpenFailure(path, validation);
      })
      .catch(() => undefined);
  };

  const search = async (query: string, mode: "all" | "messages", signal: AbortSignal) => {
    if (mode !== "all") return { groups: {} };
    const files = await paletteFileEntries({
      directory: untracked(directory),
      nestedWorktreePaths: snapshot(useSessionUIStore).availableWorktrees.map((worktree) => worktree.path),
      searchFiles: (dir, text, limit, abort) => snapshot(useFileSearchStore).searchFiles(dir, text, limit, { type: "file", signal: abort }),
      openFile,
    }, query, signal).catch(() => []);
    return { groups: { files } };
  };

  const changeOpen = (next: boolean) => {
    if (snapshot(useUIStore).isCommandPaletteOpen !== next) snapshot(useUIStore).setCommandPaletteOpen(next);
    if (!next) props.onClose?.();
  };

  return (
    <>
    <GuestActionHosts />
    <OpenCodeStatus />
    <CommandPaletteView
      open={open()}
      onOpenChange={changeOpen}
      local={local}
      search={search}
      messages={messageSearch.info}
      onQueryChange={paletteQuery.set}
      onModeChange={paletteMode.set}
      directory={directory()}
      mobile={isMobile()}
      labels={{
        title: t("commandPalette.title"),
        placeholder: t("commandPalette.input.placeholder"),
        messagePlaceholder: t("commandPalette.messages.placeholder"),
        empty: t("commandPalette.empty.noResults"),
        back: t("search.omni.palette.back"),
        allMessages: t("commandPalette.messages.showAll"),
        loadMore: t("commandPalette.messages.loadMore"),
        loading: t("search.omni.status.searching"),
        searchingFiles: t("commandPalette.empty.searchingFiles"),
        error: t("search.omni.status.error"),
        navigate: t("commandPalette.footer.navigate"),
        open: t("commandPalette.footer.open"),
        close: t("commandPalette.footer.close"),
        openFiles: t("commandPalette.group.openFiles"),
        commands: t("commandPalette.group.commands"),
        settings: t("commandPalette.group.settings"),
        sessions: t("commandPalette.group.sessions"),
        archivedSessions: t("search.omni.result.archivedTag"),
        files: t("commandPalette.group.files"),
        projects: t("commandPalette.group.projects"),
        messages: t("commandPalette.group.messages"),
        archivedMessages: t("search.omni.result.archivedTag"),
      }}
    />
    </>
  );
}

function copyWithToast(text: string, success: () => void, failure: () => void) {
  void Clipboard.writeText(text).catch(() => "failed" as const).then((result) => {
    if (result === "failed") failure();
    else success();
  });
}

export function OpenCodeStatus() {
  const open = select(useUIStore, (state) => state.isOpenCodeStatusDialogOpen);
  const text = select(useUIStore, (state) => state.openCodeStatusText);
  const heap = signal<HeapSnapshotState>({ kind: "idle" });
  const writeSnapshot = () => {
    heap.set({ kind: "writing" });
    void opencodeClient.writeHeapSnapshot()
      .then(({ path }) => heap.set({ kind: "written", path }))
      .catch(() => heap.set({ kind: "failed" }));
  };
  return (
    <OpenCodeStatusDialog
      open={open()}
      onOpenChange={(next) => snapshot(useUIStore).setOpenCodeStatusDialogOpen(next)}
      statusText={text()}
      onCopy={(value) => copyWithToast(
        value,
        () => toast.success(t("openCodeStatusDialog.toast.copiedTitle"), { description: t("openCodeStatusDialog.toast.copiedDescription") }),
        () => toast.error(t("openCodeStatusDialog.toast.copyFailed")),
      )}
      snapshot={heap()}
      onWriteSnapshot={writeSnapshot}
      onCopySnapshotPath={(path) => copyWithToast(
        path,
        () => toast.success(t("openCodeStatusDialog.heapSnapshot.pathCopied")),
        () => toast.error(t("openCodeStatusDialog.heapSnapshot.copyFailed")),
      )}
    />
  );
}
