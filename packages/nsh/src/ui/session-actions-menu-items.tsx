import { computed, Text, View } from "nsh";

import type { IconName as PackagesIconName } from "@/components/icon/icons";
import { requestNewFolder } from "@/components/session/sidebar/folders/newFolderRequest";
import { requestNewPinList } from "@/components/session/sidebar/sections/sectionActions";
import { getWorkFolderScope } from "@/components/session/sidebar/sessions/sessionFolderIdentity";
import { canShowSessionWorktreeMenu } from "@/components/session/sidebar/sessions/sessionNodeItemUtils";
import type { StartSessionWorktreeMenuLoadArgs, StartSessionWorktreeMenuLoadResult } from "@/components/session/sidebar/sessionWorktreeMenu";
import { openMachineWorkDialog } from "@/components/machine-work/machineWorkDialogState";
import { useSessionAiRenameAction } from "@/components/session/useSessionAiRenameAction";
import { nodeIdOfLocation } from "@/lib/locations/location";
import type { Session } from "@/lib/opencode/model";
import { getSessionPinList } from "@/lib/sessionPins";
import { isOperatorChildSession } from "@/lib/sessionOperatorChild";
import { DEFAULT_PIN_LIST } from "@/lib/sidebarSections";
import { formatDirectoryName } from "@/lib/utils";
import { useSessionFoldersStore } from "@/stores/useSessionFoldersStore";
import type { WorktreeMetadata } from "@/types/worktree";

import { sessionFolderScopes } from "./session-folder-scopes";
import { copySessionLink, toggleSessionMenuRead } from "./session-menu-actions";
import { t } from "../lib/i18n";
import { nativeSidebarLists } from "../ported/components/session/sidebar/nativeSidebarLists";
import { snapshot } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { MenuAvailability } from "./dropdown-menu/menu-availability";
import { GuestIcon } from "./guest-rail-icon";
import { HandToLeadSubmenu, LeadAppearanceMenuItem } from "./hand-to-lead-menu";
import { Icon } from "./icon";
import { PinToMenu } from "./pin-to-menu";
import { SessionAiRenameMenuItem } from "./session-ai-rename-menu-item";
import type { SessionAiRenameMenuItemProps } from "./session-ai-rename-menu-item";
import { SessionMachineMoveItems } from "./session-machine-move-items";
import type { SessionMenuSlots } from "./session-menu-slots";
import { SessionMenuItemHint } from "./session-menu-item-hint";
import { SessionReadMenuItem } from "./session-read-menu-item";
import { TrackBlockedByPinItem } from "./track-blocked-by-pin-item";
import type { SessionWorktreeMenu, SessionWarming } from "./session-actions-menu-model";
import { MenuIcon, ItemLabel } from "./session-actions-menu-model";
import { createSessionActions } from "./session-actions-menu-state";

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

export type SessionMachineMove = { directory: string; source: string | null; projectLabel: string };

export type SessionGuestAction = { key: string; label: string; icon: PackagesIconName; iconSrc?: string; run: () => void };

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

function StoredAiRenameMenuItem(props: Omit<SessionAiRenameMenuItemProps, "aiRenameAction">) {
  const action = useHook(() => useSessionAiRenameAction(props.sessionID, props.directory, props.open));
  return <SessionAiRenameMenuItem sessionID={props.sessionID} directory={props.directory} open={props.open} Item={props.Item} testID={props.testID} aiRenameAction={action()} />;
}

export function SessionActionsMenuItems(props: SessionActionsMenuItemsProps) {
  const actions = createSessionActions(props);
  const {
    isStreaming, isMovingToWorktree, testID, canMoveToProject, sessionTitle, wiring, foldersMap, showOtherMachines, storedProjects,
    machineNodes, splitByComputer, availableWorktrees, openTargets, leadAvatar, isSubtaskSession, builtWorktreeMenu, machineSource,
    renderOpenTarget, isCurrentSession, renameShortcut, takeOver, canLead, toggleLead, pin, unpin, pinLists, canCreatePinList,
    readAvailable, unread, canKeepWarm, warming, toggleSessionWarm, exportMarkdownItem, copySessionId, archiveShortcut,
  } = actions;

  const renderMoveMenu = (worktree: () => SessionWorktreeMenu | null, machine: () => SessionMachineMove | null) => {
    const { Item, Separator, Sub, SubTrigger, SubContent } = props.slots;
    const loadFailed = computed(() => worktree()?.loadFailed === true);
    const showsNewWorktree = computed(() => worktree()?.showNewWorktreeAction === true);
    const isDisabled = () => worktree()?.disabled ?? (isStreaming() || isMovingToWorktree());
    const hint = () => isMovingToWorktree()
      ? t("sessions.sidebar.session.moveToWorktree.tooltipMoving")
      : isStreaming() ? t("sessions.sidebar.session.moveToWorktree.tooltipBusy") : null;
    return (
      <Sub onOpenChange={(open) => worktree()?.onOpenChange(open)}>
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
                  {worktree() ? <Separator /> : null}
                </>
              ) : null}
              <Each of={worktree()?.targets ?? []} key={(target) => target.path}>{(target, index) => (
                <Item
                  testID={testID(`worktree-${index()}`)}
                  disabled={target().disabled}
                  accessibilityLabel={target().current ? `${target().label} ${t("sessions.sidebar.session.moveToWorktree.current")}` : target().label}
                  onSelect={() => {
                    if (!target().disabled) target().move();
                  }}
                >
                  <ItemLabel text={target().primary ? t("sessions.sidebar.session.moveToWorktree.main") : target().label} />
                  {target().current ? <Icon name="check" class="ms-2 size-3.5 shrink-0 text-primary" /> : null}
                </Item>
              )}</Each>
              {loadFailed() ? (
                <Item disabled class="py-0.5 text-muted-foreground">
                  <Text class="text-[12px] leading-[17px]">{t("sessions.sidebar.session.moveToWorktree.loadFailed")}</Text>
                </Item>
              ) : null}
              {worktree()?.targets.length ? <Separator /> : null}
              {showsNewWorktree() ? (
                <Item
                  testID={testID("new-worktree")}
                  disabled={worktree()?.disabled}
                  onSelect={() => {
                    if (!worktree()?.disabled) worktree()?.moveToNew();
                  }}
                >
                  <MenuIcon name="add" />
                  <ItemLabel text={t("sessions.sidebar.session.menu.newWorktree")} />
                </Item>
              ) : null}
              <If when={machine()}>{(machine) => (
                <SessionMachineMoveItems
                  Item={Item}
                  directory={machine().directory}
                  source={machine().source}
                  projectLabel={machine().projectLabel}
                  sessionId={props.session.id}
                  title={sessionTitle()}
                  machines={wiring.machines()}
                  holding={wiring.holding()}
                  openMachineWorkDialog={openMachineWorkDialog}
                  testID={testID("machines")}
                />
              )}</If>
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
    const showMachines = showOtherMachines();
    const project = placement.projectId ? storedProjects().find((entry) => entry.id === placement.projectId) : undefined;
    const { scopes, offered: offeredScopes } = sessionFolderScopes({
      workScope, sessionDirectory, nodes: machineNodes(), showMachines, splitByComputer: splitByComputer(),
      projectPath: project?.path,
      projectPaths: storedProjects().map((entry) => entry.path),
      // React reads the store's worktrees; NSH's sidebar lists them from the native Git list.
      worktreesOf: (root) => [...availableWorktrees().get(root) ?? [], ...nativeSidebarLists().worktreesByProject.get(root) ?? []],
    });
    const allEntries = scopes.flatMap((scope) => (filed[scope] ?? []).map((folder) => ({ scope, folder })));
    const currentEntry = allEntries.find(({ scope, folder }) => folders.getSessionFolderId(scope, sessionId) === folder.id) ?? null;
    const folderEntries = allEntries.filter((entry) => offeredScopes.includes(entry.scope)
      || (entry === currentEntry && (showMachines || nodeIdOfLocation(entry.scope) === null)));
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

  const renderFolderMenu = (menu: () => SessionFolderMenu) => {
    const { Item, Separator, Sub, SubTrigger, SubContent } = props.slots;
    const isEmpty = computed(() => menu().entries.length === 0);
    const canCreate = computed(() => menu().canCreate);
    const canRemove = computed(() => menu().removeCurrent !== null);
    return (
      <Sub>
        <SubTrigger testID={testID("move-to-folder")} class="[&>svg]:me-1" hint={t("sessions.sidebar.session.menuHint.moveToFolder")}>
          <MenuIcon name="folder" />
          <ItemLabel text={t("sessions.sidebar.folders.moveToFolder")} />
        </SubTrigger>
        <SubContent class="min-w-[180px]">
          {isEmpty() ? (
            <Item disabled class="text-muted-foreground">
              <ItemLabel text={t("sessions.sidebar.folders.none")} />
            </Item>
          ) : (
            <Each of={menu().entries} key={(entry) => entry.key}>{(entry, index) => (
              <Item testID={testID(`folder-${index()}`)} onSelect={() => entry().select()}>
                <ItemLabel text={entry().name} class="text-start" />
                {entry().current ? <Icon name="check" class="ms-2 size-3.5 shrink-0 text-primary" /> : null}
              </Item>
            )}</Each>
          )}
          {canCreate() ? (
            <>
              <Separator />
              <Item testID={testID("new-folder")} onSelect={() => menu().create()}>
                <MenuIcon name="add" />
                <ItemLabel text={t("sessions.sidebar.folders.newFolderEllipsis")} />
              </Item>
            </>
          ) : null}
          {canRemove() ? (
            <Item testID={testID("remove-from-folder")} class="text-destructive focus:text-destructive" onSelect={() => menu().removeCurrent?.()}>
              <MenuIcon name="close" destructive />
              <ItemLabel text={t("sessions.sidebar.folders.removeFromFolder")} />
            </Item>
          ) : null}
        </SubContent>
      </Sub>
    );
  };

  const { Item, Separator, Sub, SubTrigger, SubContent } = props.slots;
  const severalTargets = computed(() => openTargets().length > 1);
  const workKind = computed(() => props.work && (props.work === "blocked-by-pin" ? "blocked" : "toggle"));
  const inWork = computed(() => props.work !== null && props.work !== "blocked-by-pin" && props.work.inWork);
  const toggleWork = () => {
    if (props.work !== null && props.work !== "blocked-by-pin") props.work.toggle();
  };
  const canTakeOver = computed(() => !props.archived && isOperatorChildSession(props.session));
  const isLead = computed(() => leadAvatar() !== null);
  const canHandToLead = computed(() => props.open && canLead() && !isLead());
  const worktree = computed(() => {
    if (props.worktreeMenu !== undefined) return isSubtaskSession() || props.archived ? null : props.worktreeMenu;
    return props.startWorktreeLoad && canShowSessionWorktreeMenu({
      isSubtaskSession: isSubtaskSession(),
      archivedBucket: props.archived,
      isVSCode: false,
      sessionDirectory: props.directory,
    }) ? builtWorktreeMenu : null;
  });
  const hasMoveMenu = computed(() => worktree() !== null || machineSource() !== null);
  const guestActions = () => props.guestActions ?? wiring.guestActions();
  const hasGuestActions = computed(() => guestActions().length > 0);
  const folderMenu = computed(() => props.directory && !props.archived && props.folders ? props.folderMenu ?? buildFolderMenu(props.folders, props.directory) : null);
  const canArchive = computed(() => !props.archived);
  const canRestore = computed(() => props.archived && props.onRestore !== null);

  return (
    <MenuAvailability reason={props.machineActionUnavailable ?? wiring.unavailable()}>
      {severalTargets() ? (
        <Sub>
          <SubTrigger testID={testID("open-in")} class="[&>svg]:me-1">
            <MenuIcon name="external-link" />
            <ItemLabel text={t("sessions.sidebar.session.menu.openIn")} />
          </SubTrigger>
          <SubContent class="min-w-[180px]">
            <Each of={openTargets()} key={(target) => target.key}>{(target) => renderOpenTarget(target, true)}</Each>
          </SubContent>
        </Sub>
      ) : <Each of={openTargets()} key={(target) => target.key}>{(target) => renderOpenTarget(target, false)}</Each>}
      <Separator />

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

      {workKind() === "blocked" ? <TrackBlockedByPinItem Item={Item} touch={props.touch === true} /> : workKind() ? (
        <SessionMenuItemHint hint={inWork() ? t("sessions.sidebar.session.menuHint.markDone") : t("sessions.sidebar.session.menuHint.track")}>
          <Item testID={testID("work")} onSelect={toggleWork}>
            <MenuIcon name={inWork() ? "check" : "eye"} />
            <ItemLabel text={inWork() ? t("sessions.sidebar.session.work.markDone") : t("sessions.sidebar.session.work.track")} />
          </Item>
        </SessionMenuItemHint>
      ) : null}
      {canTakeOver() ? (
        <SessionMenuItemHint hint={t("sessions.sidebar.session.menuHint.takeOver")}>
          <Item testID={testID("take-over")} onSelect={takeOver}>
            <MenuIcon name="user" />
            <ItemLabel text={t("sessions.sidebar.session.menu.takeOver")} />
          </Item>
        </SessionMenuItemHint>
      ) : null}
      {canLead() ? (
        <SessionMenuItemHint hint={isLead() ? t("sessions.sidebar.session.menuHint.stopLead") : t("sessions.sidebar.session.menuHint.makeLead")}>
          <Item testID={testID("lead")} onSelect={toggleLead}>
            <MenuIcon name="lead" />
            <ItemLabel text={isLead() ? t("sessions.sidebar.session.menu.stopLead") : t("sessions.sidebar.session.menu.makeLead")} />
          </Item>
        </SessionMenuItemHint>
      ) : null}
      <If when={canLead() ? leadAvatar() : null}>{(avatar) => <LeadAppearanceMenuItem session={props.session} avatar={avatar()} Item={Item} />}</If>
      {canHandToLead() ? <HandToLeadSubmenu testID={testID("hand-to-lead")} session={props.session} projectId={props.projectId} slots={props.slots} /> : null}
      <PinToMenu
        testID={testID("pin-to")}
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
      <If when={folderMenu()}>{(menu) => renderFolderMenu(menu)}</If>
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
      {hasMoveMenu() ? renderMoveMenu(worktree, machineSource) : canMoveToProject() ? (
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

      {hasGuestActions() ? (
        <Sub>
          <SubTrigger testID={testID("export")} class="[&>svg]:me-1">
            <MenuIcon name="download" />
            <ItemLabel text={t("sessions.sidebar.session.menu.export")} />
          </SubTrigger>
          <SubContent class="min-w-[180px]">
            {exportMarkdownItem(true)}
            <Each of={guestActions()} key={(entry) => entry.key}>{(entry) => (
              <Item testID={testID(`guest-${entry().key}`)} onSelect={() => entry().run()}>
                <GuestIcon icon={entry().icon} iconSrc={entry().iconSrc} class="me-1 size-4" />
                <ItemLabel text={entry().label} />
              </Item>
            )}</Each>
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

      {canArchive() ? (
        <SessionMenuItemHint hint={t("sessions.sidebar.session.menuHint.archive")}>
          <Item testID={testID("archive")} accessibilityLabel={t("sessions.sidebar.bulkActions.archive")} onSelect={props.onArchive}>
            <MenuIcon name="inbox-archive" />
            <ItemLabel text={t("sessions.sidebar.bulkActions.archive")} />
            {isCurrentSession() && archiveShortcut() ? <Text class="ms-auto ps-3 text-[12.5px] leading-[18px] text-muted-foreground">{archiveShortcut()}</Text> : null}
          </Item>
        </SessionMenuItemHint>
      ) : null}
      {canRestore() ? (
        <SessionMenuItemHint hint={t("sessions.sidebar.session.menuHint.restore")}>
          <Item testID={testID("restore")} onSelect={() => props.onRestore?.()}>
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
}
