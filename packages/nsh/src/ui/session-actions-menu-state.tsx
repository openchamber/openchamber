import { Clipboard, computed, signal } from "nsh";

import { openSessionInSidePanel } from "@/components/session/sessionSidePanel";
import { canAddSidebarSection } from "@/components/session/sidebar/sections/sectionActions";
import { getSessionWorktreeMenuDisabled } from "@/components/session/sidebar/sessions/sessionNodeItemUtils";
import { collectSessionMoveDescendants } from "@/components/session/sidebar/sessions/sessionSubtreeActions";
import { getSessionWorktreeMenuState, type SessionWorktreeMenuTarget } from "@/components/session/sidebar/sessionWorktreeMenu";
import { useNodesStore } from "@/lib/locations/nodes-store";
import { traitsOf } from "@/lib/locations/traits";
import { getMultiRunIdentity } from "@/lib/multirun/identity";
import { useMultiRunMemberIds } from "@/lib/multirun/useMultiRuns";
import { normalizePath } from "@/lib/pathNormalization";
import { getLeadAvatar } from "@/lib/sessionLead";
import { isOperatorChildSession } from "@/lib/sessionOperatorChild";
import { formatShortcutOnPlatform } from "@/lib/shortcuts/combo";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import { SIDEBAR_PIN_LISTS_MAX } from "@/lib/sidebarSections";
import { buildSessionTreeMoveMessages, requestSessionTreeMove, useIsSessionWorktreeMovePending } from "@/lib/worktrees/sessionWorktreeMove";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { isSplitByComputer, useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useSessionFoldersStore } from "@/stores/useSessionFoldersStore";
import { useSessionWarmingStore } from "@/stores/useSessionWarmingStore";
import { useUIStore } from "@/stores/useUIStore";
import { setSessionLead } from "@/sync/session-lead";
import { setSessionPinList } from "@/sync/session-pins";
import { takeOverSession } from "@/sync/session-take-over";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { canSessionBeUnread, isSessionUnread } from "@/sync/session-unread";
import type { WorktreeMetadata } from "@/types/worktree";

import { t } from "../lib/i18n";
import { translateUi } from "../lib/i18n/ui-translate";
import { select, snapshot } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { ArrowsMerge } from "./arrows-merge";
import type { SessionActionsMenuItemsProps } from "./session-actions-menu-items";
import {
  ItemLabel,
  MENU_ICON_CLASS,
  MenuIcon,
  SHORTCUT_PLATFORM,
  type OpenTarget,
  type SessionWarming,
  type SessionWorktreeMenu,
} from "./session-actions-menu-model";
import { SessionMenuItemHint } from "./session-menu-item-hint";
import { useSessionMenuWiring } from "./session-menu-wiring";
import { toast } from "./toast";

export function createSessionActions(props: SessionActionsMenuItemsProps) {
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
  const canLead = computed(() => !props.archived && !isSubtaskSession() && !isOperatorChildSession(props.session));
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
  const canKeepWarm = computed(() => warming().enabled && !props.archived && !isSubtaskSession()
    && Boolean(props.directory) && directoryTraits().warming);
  const isolated = () => directoryTraits().isolated;
  const canMoveToProject = computed(() => !isSubtaskSession() && !props.archived && Boolean(props.directory) && !isolated());
  const machineSource = () => (canMoveToProject() && props.canMoveToMachine !== false
    ? props.machineMove === undefined ? wiring.machineMove() : props.machineMove
    : null);

  const readAvailable = select(useGlobalSessionsStore, (state) => canSessionBeUnread(state.entityById.get(props.session.id) ?? props.session));
  const unread = select(useGlobalSessionsStore, (state) => isSessionUnread(state.entityById.get(props.session.id) ?? props.session));
  const pinLists = select(useSessionDisplayStore, (state) => state.pinLists);
  const canCreatePinList = select(useSessionDisplayStore, (state) => state.pinLists.length < SIDEBAR_PIN_LISTS_MAX && canAddSidebarSection(state.sections));
  const foldersMap = select(useSessionFoldersStore, (state) => state.foldersMap);
  const storedProjects = select(useProjectsStore, (state) => state.projects);
  const showOtherMachines = select(useSessionDisplayStore, (state) => state.showOtherMachines);
  const splitByComputer = select(useSessionDisplayStore, isSplitByComputer);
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
      .then((result) => {
        if (result !== "failed") toast.success(t("sessions.sidebar.session.copyId.success"));
        else toast.error(t("sessions.sidebar.session.copyId.error"));
      })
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
        icon: () => <MenuIcon name="add" />,
        label: t("sessions.sidebar.session.menu.openInNewTabTarget"),
        targetLabel: t("sessions.sidebar.session.menu.openInNewTabTarget"),
        hint: t("sessions.sidebar.session.menuHint.openInNewTab"),
        disabled: false,
        run: wiring.openInNewTab,
      });
    }
    targets.push({
      key: "side-panel",
      icon: () => <MenuIcon name="chat-4" />,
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
        icon: () => <MenuIcon name="picture-in-picture-2" />,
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
        icon: () => <ArrowsMerge class={`${MENU_ICON_CLASS} text-muted-foreground`} />,
        label: t("sessions.sidebar.session.menu.openRunOverview"),
        targetLabel: t("sessions.sidebar.session.menu.openInRunOverviewTarget"),
        hint: t("sessions.sidebar.session.menuHint.openRunOverview"),
        disabled: false,
        run: () => useUIStore.getState().setRunOverviewKey(runKey),
      });
    }
    return targets;
  };

  const renderOpenTarget = (target: () => OpenTarget, inSubmenu: boolean) => {
    const { Item } = props.slots;
    return (
      <SessionMenuItemHint hint={target().hint}>
        <Item testID={testID(`open-${target().key}`)} disabled={target().disabled} onSelect={() => target().run()}>
          {target().icon()}
          <ItemLabel text={inSubmenu ? target().targetLabel : target().label} />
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

  return {
    isStreaming, isMovingToWorktree, testID, canMoveToProject, sessionTitle, wiring, foldersMap, showOtherMachines, storedProjects,
    machineNodes, splitByComputer, availableWorktrees, openTargets, leadAvatar, isSubtaskSession, builtWorktreeMenu, machineSource,
    renderOpenTarget, isCurrentSession, renameShortcut, takeOver, canLead, toggleLead, pin, unpin, pinLists, canCreatePinList,
    readAvailable, unread, canKeepWarm, warming, toggleSessionWarm, exportMarkdownItem, copySessionId, archiveShortcut,
  };
}

export type SessionMenuActions = ReturnType<typeof createSessionActions>;
