import { Clipboard, computed, platform, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { IconName as PackagesIconName } from "@/components/icon/icons";
import { openSessionInSidePanel } from "@/components/session/sessionSidePanel";
import { requestNewFolder } from "@/components/session/sidebar/folders/newFolderRequest";
import { machineCheckoutScopesOf } from "@/components/session/sidebar/list/machineProjects";
import { canAddSidebarSection, requestNewPinList } from "@/components/session/sidebar/sections/sectionActions";
import { getWorkFolderScope } from "@/components/session/sidebar/sessions/sessionFolderIdentity";
import { canShowSessionWorktreeMenu, getSessionWorktreeMenuDisabled } from "@/components/session/sidebar/sessions/sessionNodeItemUtils";
import { collectSessionMoveDescendants } from "@/components/session/sidebar/sessions/sessionSubtreeActions";
import {
  getSessionWorktreeMenuState,
  type SessionWorktreeMenuTarget,
  type StartSessionWorktreeMenuLoadArgs,
  type StartSessionWorktreeMenuLoadResult,
} from "@/components/session/sidebar/sessionWorktreeMenu";
import { openMachineWorkDialog } from "@/components/machine-work/machineWorkDialogState";
import { useSessionAiRenameAction } from "@/components/session/useSessionAiRenameAction";
import {
  buildSessionTreeMoveMessages,
  requestSessionTreeMove,
  useIsSessionWorktreeMovePending,
} from "@/lib/worktrees/sessionWorktreeMove";
import { getChatsRootFromDirectory } from "@/lib/chatDirectories";
import { useNodesStore } from "@/lib/locations/nodes-store";
import { traitsOf } from "@/lib/locations/traits";
import { getMultiRunIdentity } from "@/lib/multirun/identity";
import { useMultiRunMemberIds } from "@/lib/multirun/useMultiRuns";
import type { Session } from "@/lib/opencode/model";
import { normalizePath } from "@/lib/pathNormalization";
import { getLeadAvatar } from "@/lib/sessionLead";
import { getSessionPinList } from "@/lib/sessionPins";
import { isOperatorChildSession } from "@/lib/sessionOperatorChild";
import { formatShortcutOnPlatform, type ShortcutDisplayPlatform } from "@/lib/shortcuts/combo";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import { DEFAULT_PIN_LIST, SIDEBAR_PIN_LISTS_MAX } from "@/lib/sidebarSections";
import { formatDirectoryName } from "@/lib/utils";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useSessionFoldersStore } from "@/stores/useSessionFoldersStore";
import { useSessionWarmingStore } from "@/stores/useSessionWarmingStore";
import { useUIStore } from "@/stores/useUIStore";
import { setSessionLead } from "@/sync/session-lead";
import { setSessionPinList } from "@/sync/session-pins";
import { takeOverSession } from "@/sync/session-take-over";
import { canSessionBeUnread, isSessionUnread } from "@/sync/session-unread";
import { useSessionUIStore } from "@/sync/session-ui-store";
import type { WorktreeMetadata } from "@/types/worktree";

import { copySessionLink, toggleSessionMenuRead } from "./session-menu-actions";
import { useSessionMenuWiring } from "./session-menu-wiring";
import { t } from "../lib/i18n";
import { translateUi } from "../lib/i18n/ui-translate";
import { nativeSidebarLists } from "../ported/components/session/sidebar/nativeSidebarLists";
import { select, snapshot } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { ArrowsMerge } from "./arrows-merge";
import { MenuAvailability } from "./dropdown-menu/menu-availability";
import { GuestIcon } from "./guest-rail-icon";
import { HandToLeadSubmenu, LeadAppearanceMenuItem } from "./hand-to-lead-menu";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { PinToMenu } from "./pin-to-menu";
import { SessionAiRenameMenuItem } from "./session-ai-rename-menu-item";
import type { SessionAiRenameMenuItemProps } from "./session-ai-rename-menu-item";
import { SessionMachineMoveItems } from "./session-machine-move-items";
import type { SessionMenuSlots } from "./session-menu-slots";
import { SessionMenuItemHint } from "./session-menu-item-hint";
import { SessionReadMenuItem } from "./session-read-menu-item";
import { toast } from "./toast";
import { TrackBlockedByPinItem } from "./track-blocked-by-pin-item";

type SessionMenuWork = { inWork: boolean; toggle: () => void } | "blocked-by-pin";

export type SessionMenuFolders = {
  ownerKey: string | null;
  projectId: string | null;
  createInline?: (scope: string) => { id: string } | null;
};

export type SessionFolderMenuEntry = { key: string; name: string; current: boolean; select: () => void };

export type SessionFolderMenu = {
  entries: readonly SessionFolderMenuEntry[];
  canCreate: boolean;
  create: () => void;
  removeCurrent: (() => void) | null;
};

export type SessionWorktreeMenuTargetItem = { path: string; label: string; primary: boolean; current: boolean; disabled: boolean; move: () => void };

export type SessionWorktreeMenu = {
  disabled: boolean;
  targets: readonly SessionWorktreeMenuTargetItem[];
  loadFailed: boolean;
  showNewWorktreeAction: boolean;
  onOpenChange: (open: boolean) => void;
  moveToNew: () => void;
};

export type SessionMachineMove = { directory: string; source: string | null; projectLabel: string };

export type SessionGuestAction = { key: string; label: string; icon: PackagesIconName; iconSrc?: string; run: () => void };

export type SessionWarming = { enabled: boolean; warmed: boolean; setWarm: (warm: boolean) => Promise<void> };

export type SessionActionsMenuItemsProps = {
  session: Session;
  directory: string | null;
  open: boolean;
  slots: SessionMenuSlots;
  archived: boolean;
  pinned: boolean;
  work: SessionMenuWork | null;
  projectId: string | null;
  currentWorktree: WorktreeMetadata | null;
  descendants: readonly Session[];
  folders: SessionMenuFolders | null;
  touch?: boolean;
  onRename: () => void;
  onExport: () => void;
  onMoveSession: () => void;
  onArchive: () => void;
  onRestore: (() => void) | null;
  onDelete: () => void;
  machineActionUnavailable?: string | null;
  shortcuts?: { rename: string; archive: string };
  isStreaming?: boolean;
  isMovingToWorktree?: boolean;
  inLiveRun?: boolean;
  warming?: SessionWarming;
  directoryTraits?: { warming: boolean; isolated: boolean };
  canMoveToMachine?: boolean;
  machineMove?: SessionMachineMove | null;
  worktreeMenu?: SessionWorktreeMenu | null;
  startWorktreeLoad?: ((args: StartSessionWorktreeMenuLoadArgs) => StartSessionWorktreeMenuLoadResult) | null;
  folderMenu?: SessionFolderMenu | null;
  guestActions?: readonly SessionGuestAction[];
  pinList?: string | null;
  setSessionPinList?: (pinned: boolean, list: string | null) => Promise<void>;
  setSessionLead?: (lead: boolean) => Promise<void>;
  takeOverSession?: () => Promise<void>;
  openSessionInSidePanel?: () => void;
  openMiniChatWindow?: () => void;
  aiRenameAction?: SessionAiRenameMenuItemProps["aiRenameAction"];
  testID?: string;
};

type OpenTarget = { key: string; icon: JSX.Element; label: string; targetLabel: string; hint: string; disabled: boolean; run: () => void };

const MENU_ICON_CLASS = "me-1 size-3.5";
const SHORTCUT_PLATFORM: ShortcutDisplayPlatform = platform.os === "macos" || platform.os === "ios" ? "macos" : platform.os === "windows" ? "windows" : "other";

function MenuIcon(props: { name: IconName; destructive?: boolean }) {
  return <Icon name={props.name} class={`${MENU_ICON_CLASS} ${props.destructive ? "text-destructive" : "text-muted-foreground"}`} />;
}

function ItemLabel(props: { text: string; class?: string }) {
  return <Text class={`min-w-0 flex-1 truncate ${props.class ?? ""}`}>{props.text}</Text>;
}

function StoredAiRenameMenuItem(props: Omit<SessionAiRenameMenuItemProps, "aiRenameAction">) {
  const action = useHook(() => useSessionAiRenameAction(props.sessionID, props.directory, props.open));
  return () => <SessionAiRenameMenuItem sessionID={props.sessionID} directory={props.directory} open={props.open} Item={props.Item} testID={props.testID} aiRenameAction={action()} />;
}

export function SessionActionsMenuItems(props: SessionActionsMenuItemsProps) {
  const testID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const wiring = useSessionMenuWiring(props);
  const isCurrentSession = select(useSessionUIStore, (state) => state.currentSessionId === props.session.id);
  const shortcutOverrides = select(useUIStore, (state) => state.shortcutOverrides);
  const renameShortcut = () => props.shortcuts?.rename
    ?? formatShortcutOnPlatform(getEffectiveShortcutCombo("rename_current_session", shortcutOverrides()), "", SHORTCUT_PLATFORM);
  const archiveShortcut = () => props.shortcuts?.archive
    ?? formatShortcutOnPlatform(getEffectiveShortcutCombo("archive_current_session", shortcutOverrides()), "", SHORTCUT_PLATFORM);
  const sessionTitle = () => props.session.title || t("sessions.sidebar.session.untitled");
  const isSubtaskSession = () => Boolean(props.session.parentID);
  const leadAvatar = computed(() => getLeadAvatar(props.session));
  const canLead = () => !props.archived && !isSubtaskSession() && !isOperatorChildSession(props.session);
  const liveRunMembers = useHook(() => useMultiRunMemberIds(props.session.id).length > 0);
  const inLiveRun = () => props.inLiveRun ?? liveRunMembers();
  const multiRunKey = computed(() => (inLiveRun() ? getMultiRunIdentity(props.session)?.key ?? null : null));
  const warmingEnabled = select(useSessionWarmingStore, (state) => state.enabled);
  const warmed = select(useSessionWarmingStore, (state) => props.session.id in state.sessions);
  const warming = (): SessionWarming => props.warming ?? {
    enabled: warmingEnabled(),
    warmed: warmed(),
    setWarm: async (warm) => {
      if (props.directory) await snapshot(useSessionWarmingStore).setSessionWarm(props.session.id, props.directory, warm);
    },
  };
  const directoryTraits = () => props.directoryTraits ?? traitsOf(props.directory);
  const canKeepWarm = () => warming().enabled && !props.archived && !isSubtaskSession()
    && Boolean(props.directory) && directoryTraits().warming;
  const isolated = () => directoryTraits().isolated;
  const canMoveToProject = () => !isSubtaskSession() && !props.archived && Boolean(props.directory) && !isolated();
  const machineSource = () => (canMoveToProject() && props.canMoveToMachine !== false
    ? props.machineMove === undefined ? wiring.machineMove() : props.machineMove
    : null);

  const readAvailable = select(useGlobalSessionsStore, (state) => canSessionBeUnread(state.entityById.get(props.session.id) ?? props.session));
  const unread = select(useGlobalSessionsStore, (state) => isSessionUnread(state.entityById.get(props.session.id) ?? props.session));
  const pinLists = select(useSessionDisplayStore, (state) => state.pinLists);
  const canCreatePinList = select(useSessionDisplayStore, (state) => state.pinLists.length < SIDEBAR_PIN_LISTS_MAX && canAddSidebarSection(state.sections));
  const foldersMap = select(useSessionFoldersStore, (state) => state.foldersMap);
  const storedProjects = select(useProjectsStore, (state) => state.projects);
  const machineNodes = select(useNodesStore, (state) => state.nodes);
  const availableWorktrees = select(useSessionUIStore, (state) => state.availableWorktreesByProject);

  const toggleSessionWarm = async () => {
    const current = warming();
    if (!props.directory) return;
    try {
      await current.setWarm(!current.warmed);
    } catch {
      toast.error(t("sessions.warming.toggleFailed"));
    }
  };

  const takeOver = () => {
    const run = props.takeOverSession ?? (() => takeOverSession(props.session.id, props.directory).then(() => undefined));
    void run().catch(() => toast.error(t("sessions.sidebar.session.takeOver.failed")));
  };

  const toggleLead = () => {
    const run = props.setSessionLead ?? ((lead: boolean) => setSessionLead(props.session.id, props.directory, lead).then(() => undefined));
    void run(leadAvatar() === null).catch(() => toast.error(t("sessions.sidebar.session.lead.failed")));
  };

  const copySessionId = () => {
    void Clipboard.writeText(props.session.id)
      .then(() => toast.success(t("sessions.sidebar.session.copyId.success")))
      .catch(() => toast.error(t("sessions.sidebar.session.copyId.error")));
  };

  const savePin = (pinned: boolean, list: string | null): Promise<void> => {
    if (props.setSessionPinList) return props.setSessionPinList(pinned, list);
    return props.directory ? setSessionPinList({ directory: props.directory, sessionId: props.session.id }, pinned, list) : Promise.resolve();
  };
  const pin = (list: string | null) => {
    if (!props.directory) return;
    void savePin(true, list).catch(() => toast.error(t("sessions.sidebar.session.pin.pinFailed")));
  };
  const unpin = () => {
    if (!props.directory) return;
    void savePin(false, null).catch(() => toast.error(t("sessions.sidebar.session.pin.unpinFailed")));
  };

  const openTargets = (): OpenTarget[] => {
    const targets: OpenTarget[] = [];
    if (wiring.canOpenInNewTab()) {
      targets.push({
        key: "new-tab",
        icon: <MenuIcon name="add" />,
        label: t("sessions.sidebar.session.menu.openInNewTabTarget"),
        targetLabel: t("sessions.sidebar.session.menu.openInNewTabTarget"),
        hint: t("sessions.sidebar.session.menuHint.openInNewTab"),
        disabled: false,
        run: wiring.openInNewTab,
      });
    }
    targets.push({
      key: "side-panel",
      icon: <MenuIcon name="chat-4" />,
      label: t("sessions.sidebar.session.menu.openInSidePanel"),
      targetLabel: t("sessions.sidebar.session.menu.openInSidePanelTarget"),
      hint: t("sessions.sidebar.session.menuHint.openInSidePanel"),
      disabled: !props.directory,
      run: () => {
        if (!props.directory) return;
        if (props.openSessionInSidePanel) props.openSessionInSidePanel();
        else openSessionInSidePanel(props.session.id, props.directory, sessionTitle());
      },
    });
    const openMiniChat = props.openMiniChatWindow ?? wiring.openMiniChat;
    if (openMiniChat) {
      targets.push({
        key: "mini-chat",
        icon: <MenuIcon name="picture-in-picture-2" />,
        label: t("sessions.sidebar.session.menu.openMiniChatWindow"),
        targetLabel: t("sessions.sidebar.session.menu.openInMiniChatTarget"),
        hint: t("sessions.sidebar.session.menuHint.openMiniChatWindow"),
        disabled: !props.directory,
        run: () => {
          if (props.directory) openMiniChat();
        },
      });
    }
    const runKey = multiRunKey();
    if (runKey) {
      targets.push({
        key: "run-overview",
        icon: <ArrowsMerge class={`${MENU_ICON_CLASS} text-muted-foreground`} />,
        label: t("sessions.sidebar.session.menu.openRunOverview"),
        targetLabel: t("sessions.sidebar.session.menu.openInRunOverviewTarget"),
        hint: t("sessions.sidebar.session.menuHint.openRunOverview"),
        disabled: false,
        run: () => useUIStore.getState().setRunOverviewKey(runKey),
      });
    }
    return targets;
  };

  const renderOpenTarget = (target: OpenTarget, inSubmenu: boolean) => {
    const { Item } = props.slots;
    return (
      <SessionMenuItemHint hint={target.hint}>
        <Item testID={testID(`open-${target.key}`)} disabled={target.disabled} onSelect={target.run}>
          {target.icon}
          <ItemLabel text={inSubmenu ? target.targetLabel : target.label} />
        </Item>
      </SessionMenuItemHint>
    );
  };

  const exportMarkdownItem = (inSubmenu: boolean) => {
    const { Item } = props.slots;
    return (
      <SessionMenuItemHint hint={t("sessions.sidebar.session.menuHint.exportMarkdown")}>
        <Item testID={testID("export-markdown")} onSelect={props.onExport}>
          <MenuIcon name="download" />
          <ItemLabel text={inSubmenu ? t("sessions.sidebar.session.menu.exportMarkdownFile") : t("sessions.sidebar.session.menu.exportMarkdown")} />
        </Item>
      </SessionMenuItemHint>
    );
  };

  const movePending = useHook(() => useIsSessionWorktreeMovePending(props.session.id));
  const isMovingToWorktree = () => props.isMovingToWorktree ?? movePending();
  const isStreaming = () => props.isStreaming ?? wiring.isStreaming();
  const worktreeTargets = signal<SessionWorktreeMenuTarget[]>([]);
  const worktreeTargetsLoadFailed = signal(false);
  let worktreeSubmenuOpen = false;
  let worktreeLoadSequence = 0;

  const handleWorktreeSubmenuOpenChange = (submenuOpen: boolean) => {
    worktreeSubmenuOpen = submenuOpen;
    worktreeLoadSequence += 1;
    const loadSequence = worktreeLoadSequence;
    const loadWorktrees = props.startWorktreeLoad;
    if (!submenuOpen || !loadWorktrees) {
      worktreeTargetsLoadFailed.set(false);
      return;
    }
    const load = loadWorktrees({
      projectId: props.projectId,
      sourceDirectory: props.directory,
      currentWorktree: props.currentWorktree,
    });
    worktreeTargets.set(load.cachedTargets);
    worktreeTargetsLoadFailed.set(false);
    void load.refreshTargets
      .then((freshTargets) => {
        if (!worktreeSubmenuOpen || worktreeLoadSequence !== loadSequence) return;
        worktreeTargets.set(freshTargets);
        worktreeTargetsLoadFailed.set(false);
      })
      .catch(() => {
        if (!worktreeSubmenuOpen || worktreeLoadSequence !== loadSequence) return;
        worktreeTargetsLoadFailed.set(true);
      });
  };

  const moveTree = (request: { kind: "existing"; destination: WorktreeMetadata } | { kind: "quick" }) => {
    if (!props.directory) return;
    const common = {
      root: props.session,
      descendants: collectSessionMoveDescendants(props.session, props.descendants),
      sourceDirectory: props.directory,
    };
    if (request.kind === "existing") {
      requestSessionTreeMove({
        ...common,
        kind: "existing",
        destination: request.destination,
        messages: buildSessionTreeMoveMessages(translateUi, {
          success: "sessions.sidebar.session.moveToWorktree.existingSuccess",
          failure: "sessions.sidebar.session.moveToWorktree.existingFailed",
        }),
      });
      return;
    }
    requestSessionTreeMove({
      ...common,
      kind: "quick",
      messages: buildSessionTreeMoveMessages(translateUi, {
        success: "sessions.sidebar.session.moveToWorktree.success",
        failure: "sessions.sidebar.session.moveToWorktree.failed",
      }),
    });
  };

  const builtWorktreeMenu: SessionWorktreeMenu = {
    get disabled() {
      return getSessionWorktreeMenuDisabled({
        sessionDirectory: props.directory,
        isStreaming: isStreaming(),
        isMovingToWorktree: isMovingToWorktree(),
      });
    },
    get targets() {
      return worktreeTargets().map((target) => {
        const path = normalizePath(target.metadata.path ?? null) ?? target.metadata.path;
        const label = target.isPrimary
          ? t("sessions.sidebar.session.moveToWorktree.main")
          : (target.metadata.label || target.metadata.branch || target.metadata.name || target.metadata.path);
        const targetDisabled = target.isCurrent || target.metadata.worktreeStatus !== "ready";
        return {
          path,
          label,
          primary: target.isPrimary,
          current: target.isCurrent,
          disabled: targetDisabled,
          move: () => moveTree({ kind: "existing", destination: target.metadata }),
        };
      });
    },
    get loadFailed() {
      return getSessionWorktreeMenuState({ targets: worktreeTargets(), loadFailed: worktreeTargetsLoadFailed() }).refreshState === "error";
    },
    get showNewWorktreeAction() {
      return getSessionWorktreeMenuState({ targets: worktreeTargets(), loadFailed: worktreeTargetsLoadFailed() }).showNewWorktreeAction;
    },
    onOpenChange: handleWorktreeSubmenuOpenChange,
    moveToNew: () => moveTree({ kind: "quick" }),
  };

  const renderMoveMenu = (worktree: SessionWorktreeMenu | null, machine: SessionMachineMove | null) => {
    const { Item, Separator, Sub, SubTrigger, SubContent } = props.slots;
    const isDisabled = () => worktree?.disabled ?? (isStreaming() || isMovingToWorktree());
    const hint = () => isMovingToWorktree()
      ? t("sessions.sidebar.session.moveToWorktree.tooltipMoving")
      : isStreaming() ? t("sessions.sidebar.session.moveToWorktree.tooltipBusy") : null;
    return (
      <Sub onOpenChange={worktree ? worktree.onOpenChange : undefined}>
        <SubTrigger testID={testID("move-to")} class="[&>svg]:me-1" disabled={isDisabled()} hint={hint()}>
          <MenuIcon name="folder-shared" />
          <ItemLabel text={t("sessions.sidebar.session.menu.moveTo")} />
        </SubTrigger>
        <SubContent class="min-w-[220px]">
          {() => (
            <>
              {canMoveToProject() ? (
                <>
                  <SessionMenuItemHint hint={t("sessions.moveSession.hint")}>
                    <Item testID={testID("move-to-project")} onSelect={props.onMoveSession}>
                      <MenuIcon name="folder-received" />
                      <ItemLabel text={t("sessions.sidebar.session.menu.moveToAnotherProject")} />
                    </Item>
                  </SessionMenuItemHint>
                  {worktree ? <Separator /> : null}
                </>
              ) : null}
              {(worktree?.targets ?? []).map((target, index) => (
                <Item
                  testID={testID(`worktree-${index}`)}
                  disabled={target.disabled}
                  accessibilityLabel={target.current ? `${target.label} ${t("sessions.sidebar.session.moveToWorktree.current")}` : target.label}
                  onSelect={() => {
                    if (!target.disabled) target.move();
                  }}
                >
                  <ItemLabel text={target.primary ? t("sessions.sidebar.session.moveToWorktree.main") : target.label} />
                  {target.current ? <Icon name="check" class="ms-2 size-3.5 shrink-0 text-primary" /> : null}
                </Item>
              ))}
              {worktree?.loadFailed ? (
                <Item disabled class="py-0.5 text-muted-foreground">
                  <Text class="text-[12px] leading-[17px]">{t("sessions.sidebar.session.moveToWorktree.loadFailed")}</Text>
                </Item>
              ) : null}
              {worktree && worktree.targets.length > 0 ? <Separator /> : null}
              {worktree?.showNewWorktreeAction ? (
                <Item
                  testID={testID("new-worktree")}
                  disabled={worktree.disabled}
                  onSelect={() => {
                    if (!worktree.disabled) worktree.moveToNew();
                  }}
                >
                  <MenuIcon name="add" />
                  <ItemLabel text={t("sessions.sidebar.session.menu.newWorktree")} />
                </Item>
              ) : null}
              {machine ? (
                <SessionMachineMoveItems
                  Item={Item}
                  directory={machine.directory}
                  source={machine.source}
                  projectLabel={machine.projectLabel}
                  sessionId={props.session.id}
                  title={sessionTitle()}
                  machines={wiring.machines()}
                  holding={wiring.holding()}
                  openMachineWorkDialog={openMachineWorkDialog}
                  testID={testID("machines")}
                />
              ) : null}
            </>
          )}
        </SubContent>
      </Sub>
    );
  };

  // React's renderFolderMenu: the folders of the place the session is filed in (the work's own
  // scope, the project root with its checkouts on other machines, or the chats root and the
  // session's directory), plus the folder it is filed in now wherever that is.
  const buildFolderMenu = (placement: SessionMenuFolders, sessionDirectory: string): SessionFolderMenu | null => {
    const filed = foldersMap();
    const folders = snapshot(useSessionFoldersStore);
    const sessionId = props.session.id;
    const workScope = getWorkFolderScope(placement.ownerKey);
    const scopes: string[] = [];
    const pushScope = (candidate: string | null | undefined) => {
      const normalized = normalizePath(candidate ?? null);
      if (normalized && !scopes.includes(normalized)) scopes.push(normalized);
    };
    const project = placement.projectId ? storedProjects().find((entry) => entry.id === placement.projectId) : undefined;
    const projectRoot = normalizePath(project?.path ?? null);
    if (workScope) pushScope(workScope);
    else if (projectRoot) {
      pushScope(projectRoot);
      machineCheckoutScopesOf(machineNodes(), storedProjects().map((entry) => entry.path), projectRoot).forEach(pushScope);
    } else {
      pushScope(getChatsRootFromDirectory(sessionDirectory));
      pushScope(sessionDirectory);
    }
    const offeredScopes = [...scopes];
    pushScope(projectRoot);
    pushScope(sessionDirectory);
    if (projectRoot) {
      // React reads the store's worktrees; NSH's sidebar lists them from the native Git list.
      (availableWorktrees().get(projectRoot) ?? []).forEach((worktree) => pushScope(worktree.path));
      (nativeSidebarLists().worktreesByProject.get(projectRoot) ?? []).forEach((worktree) => pushScope(worktree.path));
    }
    const allEntries = scopes.flatMap((scope) => (filed[scope] ?? []).map((folder) => ({ scope, folder })));
    const currentEntry = allEntries.find(({ scope, folder }) => folders.getSessionFolderId(scope, sessionId) === folder.id) ?? null;
    const folderEntries = allEntries.filter((entry) => offeredScopes.includes(entry.scope) || entry === currentEntry);
    if (workScope && folderEntries.length === 0) return null;
    const defaultScope = offeredScopes[0] ?? sessionDirectory;
    const store = () => snapshot(useSessionFoldersStore);
    const fileInNewFolder = (folderId: string) => {
      for (const scope of scopes) {
        if (scope !== defaultScope) store().removeSessionFromFolder(scope, sessionId);
      }
      store().addSessionToFolder(defaultScope, folderId, sessionId);
    };
    return {
      entries: folderEntries.map(({ scope, folder }) => {
        const current = currentEntry?.folder.id === folder.id;
        return {
          key: folder.id,
          name: folder.name,
          current,
          select: () => {
            if (current) {
              store().removeSessionFromFolder(scope, sessionId);
              return;
            }
            for (const candidate of scopes) {
              if (candidate !== scope) store().removeSessionFromFolder(candidate, sessionId);
            }
            store().addSessionToFolder(scope, folder.id, sessionId);
          },
        };
      }),
      canCreate: !workScope,
      create: () => {
        if (!placement.createInline) {
          requestNewFolder({
            projectLabel: project?.label?.trim() || (project ? formatDirectoryName(project.path, null) : null),
            create: (name) => fileInNewFolder(store().createFolder(defaultScope, name).id),
          });
          return;
        }
        const created = placement.createInline(defaultScope);
        if (created) fileInNewFolder(created.id);
      },
      removeCurrent: currentEntry ? () => store().removeSessionFromFolder(currentEntry.scope, sessionId) : null,
    };
  };

  const renderFolderMenu = (menu: SessionFolderMenu) => {
    const { Item, Separator, Sub, SubTrigger, SubContent } = props.slots;
    return (
      <Sub>
        <SubTrigger testID={testID("move-to-folder")} class="[&>svg]:me-1" hint={t("sessions.sidebar.session.menuHint.moveToFolder")}>
          <MenuIcon name="folder" />
          <ItemLabel text={t("sessions.sidebar.folders.moveToFolder")} />
        </SubTrigger>
        <SubContent class="min-w-[180px]">
          {menu.entries.length === 0 ? (
            <Item disabled class="text-muted-foreground">
              <ItemLabel text={t("sessions.sidebar.folders.none")} />
            </Item>
          ) : (
            menu.entries.map((entry, index) => (
              <Item testID={testID(`folder-${index}`)} onSelect={entry.select}>
                <ItemLabel text={entry.name} class="text-start" />
                {entry.current ? <Icon name="check" class="ms-2 size-3.5 shrink-0 text-primary" /> : null}
              </Item>
            ))
          )}
          {menu.canCreate ? (
            <>
              <Separator />
              <Item testID={testID("new-folder")} onSelect={menu.create}>
                <MenuIcon name="add" />
                <ItemLabel text={t("sessions.sidebar.folders.newFolderEllipsis")} />
              </Item>
            </>
          ) : null}
          {menu.removeCurrent ? (
            <Item testID={testID("remove-from-folder")} class="text-destructive focus:text-destructive" onSelect={menu.removeCurrent}>
              <MenuIcon name="close" destructive />
              <ItemLabel text={t("sessions.sidebar.folders.removeFromFolder")} />
            </Item>
          ) : null}
        </SubContent>
      </Sub>
    );
  };

  return () => {
    const { Item, Separator, Sub, SubTrigger, SubContent } = props.slots;
    const targets = openTargets();
    const work = props.work;
    const avatar = leadAvatar();
    const isLead = avatar !== null;
    const worktree = props.worktreeMenu !== undefined
      ? (props.worktreeMenu && !isSubtaskSession() && !props.archived ? props.worktreeMenu : null)
      : (props.startWorktreeLoad && canShowSessionWorktreeMenu({
        isSubtaskSession: isSubtaskSession(),
        archivedBucket: props.archived,
        isVSCode: false,
        sessionDirectory: props.directory,
      }) ? builtWorktreeMenu : null);
    const machine = machineSource();
    const guestActions = props.guestActions ?? wiring.guestActions();
    const folderMenu = props.directory && !props.archived && props.folders ? props.folderMenu ?? buildFolderMenu(props.folders, props.directory) : null;
    return (
      <MenuAvailability reason={props.machineActionUnavailable ?? wiring.unavailable()}>
        {targets.length > 1 ? (
          <Sub>
            <SubTrigger testID={testID("open-in")} class="[&>svg]:me-1">
              <MenuIcon name="external-link" />
              <ItemLabel text={t("sessions.sidebar.session.menu.openIn")} />
            </SubTrigger>
            <SubContent class="min-w-[180px]">
              {targets.map((target) => renderOpenTarget(target, true))}
            </SubContent>
          </Sub>
        ) : targets.map((target) => renderOpenTarget(target, false))}
        {targets.length > 0 ? <Separator /> : null}

        <SessionMenuItemHint hint={t("sessions.sidebar.session.menuHint.rename")}>
          <Item testID={testID("rename")} accessibilityLabel={t("sessions.sidebar.session.menu.rename")} onSelect={props.onRename}>
            <MenuIcon name="pencil-ai" />
            <ItemLabel text={t("sessions.sidebar.session.menu.rename")} />
            {isCurrentSession() && renameShortcut() ? <Text class="ms-auto ps-3 text-[12.5px] leading-[18px] text-muted-foreground">{renameShortcut()}</Text> : null}
          </Item>
        </SessionMenuItemHint>
        {props.aiRenameAction
          ? <SessionAiRenameMenuItem sessionID={props.session.id} directory={props.directory} open={props.open} Item={Item} aiRenameAction={props.aiRenameAction} />
          : <StoredAiRenameMenuItem sessionID={props.session.id} directory={props.directory} open={props.open} Item={Item} />}
        <Separator />

        {work === "blocked-by-pin" ? <TrackBlockedByPinItem Item={Item} touch={props.touch === true} /> : work ? (
          <SessionMenuItemHint hint={work.inWork ? t("sessions.sidebar.session.menuHint.markDone") : t("sessions.sidebar.session.menuHint.track")}>
            <Item testID={testID("work")} onSelect={work.toggle}>
              <MenuIcon name={work.inWork ? "check" : "eye"} />
              <ItemLabel text={work.inWork ? t("sessions.sidebar.session.work.markDone") : t("sessions.sidebar.session.work.track")} />
            </Item>
          </SessionMenuItemHint>
        ) : null}
        {!props.archived && isOperatorChildSession(props.session) ? (
          <SessionMenuItemHint hint={t("sessions.sidebar.session.menuHint.takeOver")}>
            <Item testID={testID("take-over")} onSelect={takeOver}>
              <MenuIcon name="user" />
              <ItemLabel text={t("sessions.sidebar.session.menu.takeOver")} />
            </Item>
          </SessionMenuItemHint>
        ) : null}
        {canLead() ? (
          <SessionMenuItemHint hint={isLead ? t("sessions.sidebar.session.menuHint.stopLead") : t("sessions.sidebar.session.menuHint.makeLead")}>
            <Item testID={testID("lead")} onSelect={toggleLead}>
              <MenuIcon name="lead" />
              <ItemLabel text={isLead ? t("sessions.sidebar.session.menu.stopLead") : t("sessions.sidebar.session.menu.makeLead")} />
            </Item>
          </SessionMenuItemHint>
        ) : null}
        {canLead() && avatar ? <LeadAppearanceMenuItem session={props.session} avatar={avatar} Item={Item} /> : null}
        {props.open && canLead() && !isLead ? <HandToLeadSubmenu testID={testID("hand-to-lead")} session={props.session} projectId={props.projectId} slots={props.slots} /> : null}
        <PinToMenu
          slots={props.slots}
          current={props.pinned ? (props.pinList === undefined ? getSessionPinList(props.session) : props.pinList) ?? DEFAULT_PIN_LIST : null}
          onPin={pin}
          onUnpin={unpin}
          pinLists={pinLists()}
          canCreateList={canCreatePinList()}
          requestNewPinList={requestNewPinList}
          triggerClassName="[&>svg]:me-1"
          itemClassName="[&>svg]:me-1"
        />
        {folderMenu ? renderFolderMenu(folderMenu) : null}
        <SessionReadMenuItem
          sessionId={props.session.id}
          Item={Item}
          className="[&>svg]:me-1"
          iconClassName="me-1 size-3.5"
          showShortcut={props.touch !== true}
          available={readAvailable()}
          unread={unread()}
          toggleSessionRead={(_sessionId, isUnread) => toggleSessionMenuRead(props.session, isUnread, props.directory)}
        />
        {canKeepWarm() ? (
          <SessionMenuItemHint hint={warming().warmed ? t("sessions.sidebar.session.menuHint.stopWarm") : t("sessions.sidebar.session.menuHint.keepWarm")}>
            <Item testID={testID("warm")} onSelect={() => void toggleSessionWarm()}>
              <MenuIcon name={warming().warmed ? "fire-fill" : "fire"} />
              <ItemLabel text={warming().warmed ? t("sessions.sidebar.session.menu.stopWarm") : t("sessions.sidebar.session.menu.keepWarm")} />
            </Item>
          </SessionMenuItemHint>
        ) : null}
        {worktree || machine ? renderMoveMenu(worktree, machine) : canMoveToProject() ? (
          <SessionMenuItemHint hint={isStreaming() ? t("sessions.sidebar.session.moveToWorktree.tooltipBusy") : t("sessions.moveSession.hint")}>
            <View class="w-full">
              <Item testID={testID("move-session")} disabled={isStreaming() || isMovingToWorktree()} onSelect={props.onMoveSession}>
                <MenuIcon name="folder-received" />
                <ItemLabel text={t("sessions.moveSession.menu")} />
              </Item>
            </View>
          </SessionMenuItemHint>
        ) : null}
        <Separator />

        {guestActions.length > 0 ? (
          <Sub>
            <SubTrigger testID={testID("export")} class="[&>svg]:me-1">
              <MenuIcon name="download" />
              <ItemLabel text={t("sessions.sidebar.session.menu.export")} />
            </SubTrigger>
            <SubContent class="min-w-[180px]">
              {exportMarkdownItem(true)}
              {guestActions.map((entry) => (
                <Item testID={testID(`guest-${entry.key}`)} onSelect={entry.run}>
                  <GuestIcon icon={entry.icon} iconSrc={entry.iconSrc} class="me-1 size-4" />
                  <ItemLabel text={entry.label} />
                </Item>
              ))}
            </SubContent>
          </Sub>
        ) : exportMarkdownItem(false)}
        <SessionMenuItemHint hint={t("sessions.sidebar.session.menuHint.copyId")}>
          <Item testID={testID("copy-id")} onSelect={copySessionId}>
            <MenuIcon name="file-copy" />
            <ItemLabel text={t("sessions.sidebar.session.menu.copyId")} />
          </Item>
        </SessionMenuItemHint>
        <SessionMenuItemHint hint={t("sessions.sidebar.session.menuHint.copySessionLink")}>
          <Item testID={testID("copy-link")} onSelect={() => { void copySessionLink(props.session.id); }}>
            <MenuIcon name="link" />
            <ItemLabel text={t("sessions.sidebar.session.menu.copySessionLink")} />
          </Item>
        </SessionMenuItemHint>
        <Separator />

        {!props.archived ? (
          <SessionMenuItemHint hint={t("sessions.sidebar.session.menuHint.archive")}>
            <Item testID={testID("archive")} accessibilityLabel={t("sessions.sidebar.bulkActions.archive")} onSelect={props.onArchive}>
              <MenuIcon name="inbox-archive" />
              <ItemLabel text={t("sessions.sidebar.bulkActions.archive")} />
              {isCurrentSession() && archiveShortcut() ? <Text class="ms-auto ps-3 text-[12.5px] leading-[18px] text-muted-foreground">{archiveShortcut()}</Text> : null}
            </Item>
          </SessionMenuItemHint>
        ) : null}
        {props.archived && props.onRestore ? (
          <SessionMenuItemHint hint={t("sessions.sidebar.session.menuHint.restore")}>
            <Item testID={testID("restore")} onSelect={props.onRestore}>
              <MenuIcon name="inbox-unarchive" />
              <ItemLabel text={t("sessions.sidebar.bulkActions.restore")} />
            </Item>
          </SessionMenuItemHint>
        ) : null}
        <SessionMenuItemHint hint={t("sessions.sidebar.session.menuHint.delete")}>
          <Item testID={testID("delete")} class="text-destructive focus:text-destructive [&>svg]:me-1" onSelect={props.onDelete}>
            <MenuIcon name="delete-bin" destructive />
            <ItemLabel text={t("sessions.sidebar.bulkActions.delete")} />
          </Item>
        </SessionMenuItemHint>
      </MenuAvailability>
    );
  };
}
