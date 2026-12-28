import { computed, signal, Text, View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import type { SessionGroupSectionProps as ReactGroupProps } from "@/components/session/sidebar/projects/SessionGroupSection";
import type { useGroupRefs } from "@/components/session/sidebar/projects/useGroupRefs";
import type { CollapsedActivityState } from "@/components/session/sidebar/sessions/collapsedActivityState";
import { SESSION_TREE_BASE_PADDING_PX } from "@/components/session/sidebar/sessions/sessionTreeGeometry";
import type { SessionNode } from "@/components/session/sidebar/types";
import type { Session } from "@/lib/opencode/model";
import type { SessionFolder } from "@/stores/useSessionFoldersStore";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { CollapsedSessionActivityIndicator } from "./collapsed-activity-indicator";
import { FolderDeleteConfirmDialog } from "./confirm-dialogs";
import { DirectoryActionIndicator } from "./directory-action-indicator";
import { FileTreeChevron } from "./file-tree-row-parts";
import { createShownFocus } from "./focus";
import { createHintReach } from "./hint-reach";
import { Icon } from "./icon";
import type { IconName } from "./icons";
import { DroppableFolderWrapper, SessionFolderDndScope } from "./session-folder-dnd";
import { SessionFolderItem } from "./session-folder-item";
import { SessionTreeItem } from "./session-tree-item";
import { SIDEBAR_REF_TOOLTIP_CLOSE_DELAY_MS, SidebarRefLinks } from "./sidebar-ref-links";
import { Spinner } from "./spinner";
import { StateIcon } from "./state-icon";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

type FolderProjection = {
  folder: SessionFolder;
  scopeKey: string;
  scopeDirectory: string | null;
  nodes: readonly SessionNode[];
  archivedSessions?: readonly Session[];
  collapsedActivityState?: CollapsedActivityState;
};

type Bootstrap =
  | { kind: "loading" }
  | { kind: "trust"; resume: () => void }
  | { kind: "failed"; message: string; retry: (priority: "expanded" | "visible", reason: "project-expanded" | "worktree-expanded") => void; grantAccess?: () => Promise<boolean> };

type TreeProps = Parameters<typeof SessionTreeItem>[0];
type ReferenceState = ReturnType<typeof useGroupRefs>;
type NativeRefLink = Omit<ReferenceState["prLinks"][number], "icon"> & { icon: IconName };
type GroupRefs = Omit<ReferenceState, "prLinks" | "issueItems" | "primaryIssue"> & {
  prLinks: readonly NativeRefLink[];
  issueItems: readonly NativeRefLink[];
  primaryIssue: NativeRefLink | null;
};
type DeleteFolder = {
  scopeKey: string;
  folderId: string;
  folderName: string;
  subFolderCount: number;
  sessionCount: number;
};

export type SessionGroupSectionProps = ReactGroupProps & {
  folderProjection?: readonly FolderProjection[];
  orderedSessions?: readonly SessionNode[];
  collapsedFolderIds?: ReadonlySet<string>;
  folderOwnerKey?: string | null;
  fallbackFolderScopeKey?: string | null;
  bootstrap?: Bootstrap;
  refs?: GroupRefs;
  boardDirectory?: string | null;
  branchSubtitle?: string | null;
  collapsedActivity?: CollapsedActivityState;
  moreActivity?: CollapsedActivityState;
  renderExtrasFor?: (node: SessionNode) => TreeProps["renderExtras"];
  directoryIndicator?: Omit<Parameters<typeof DirectoryActionIndicator>[0], "directory">;
  toggleFolderCollapse?: (id: string) => void;
  renameFolder?: (scopeKey: string, id: string, name: string) => void;
  deleteFolder?: (scopeKey: string, id: string) => void;
  moveSessionToFolder?: (sessionId: string, scopeKey: string, folderId: string) => void;
  showDeletionDialog?: boolean;
  requestDeleteSessions?: (sessions: readonly Session[]) => void;
  openTrackerItem?: (url: string, directory: string | null) => void;
  testID?: string;
};

const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const EMPTY_FOLDERS: readonly FolderProjection[] = [];

export function SessionGroupSection(props: SessionGroupSectionProps) {
  const group = () => props.group;
  const collapsed = () => props.collapsedGroups.has(props.groupKey);
  const archived = () => group().isArchivedBucket === true;
  const directory = () => group().directory;
  const owner = () => props.folderOwnerKey ?? null;
  const folders = () => props.folderProjection ?? EMPTY_FOLDERS;
  const folderCollapsed = (id: string) => props.collapsedFolderIds?.has(id) ?? false;
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const confirm = signal<DeleteFolder | null>(null);
  const grantingAccess = signal(false);
  const hovered = signal(false);
  const focusWithin = createShownFocus();
  const actionsVisible = () => props.alwaysShowActions || hovered() || focusWithin.shown();
  const iconSwapped = () => !props.isEmpty && !props.alwaysShowActions && actionsVisible();
  const toggle = () => props.onToggleCollapsedGroup(props.groupKey);

  const ungrouped = computed(() => {
    const inFolders = new Set(folders().flatMap(({ folder }) => folder.sessionIds));
    const ordered = props.orderedSessions ?? [...group().sessions].sort((left, right) =>
      (props.sessionOrderIndex.get(left.session.id) ?? Number.MAX_SAFE_INTEGER) - (props.sessionOrderIndex.get(right.session.id) ?? Number.MAX_SAFE_INTEGER));
    return ordered.filter((node) => !inFolders.has(node.session.id));
  });
  const max = () => props.sessionBatchSize ?? (props.hideDirectoryControls ? 10 : 7);
  const visible = computed(() => archived() ? ungrouped() : ungrouped().slice(0, Math.max(max(), props.visibleSessionCount ?? max())));
  const remaining = () => ungrouped().length - visible().length;
  const canShowFewer = () => !archived() && remaining() === 0 && ungrouped().length > max();
  const allSessions = computed(() => {
    const sessions = new Map<string, Session>();
    const visit = (node: SessionNode) => {
      if (sessions.has(node.session.id)) return;
      sessions.set(node.session.id, node.session);
      node.children.forEach(visit);
    };
    group().sessions.forEach(visit);
    for (const entry of folders()) entry.nodes.forEach(visit);
    return [...sessions.values()];
  });
  const visibleFolders = computed(() => {
    const indexed = new Map(folders().map((entry) => [entry.folder.id, entry]));
    const children = new Map<string, FolderProjection[]>();
    const roots: FolderProjection[] = [];
    for (const entry of folders()) {
      const parent = entry.folder.parentId;
      if (!parent || !indexed.has(parent)) {
        roots.push(entry);
        continue;
      }
      const nested = children.get(parent) ?? [];
      nested.push(entry);
      children.set(parent, nested);
    }
    const ordered: FolderProjection[] = [];
    const seen = new Set<string>();
    const visit = (entry: FolderProjection) => {
      const id = entry.folder.id;
      if (seen.has(id)) return;
      seen.add(id);
      ordered.push(entry);
      if (!folderCollapsed(id)) children.get(id)?.forEach(visit);
    };
    roots.forEach(visit);
    return ordered;
  });

  const startDraft = (directoryOverride: string | null, context: { folderId?: string; fromHeader?: boolean } = {}) => {
    if (props.projectId && props.projectId !== props.activeProjectId) props.setActiveProjectIdOnly(props.projectId);
    if (props.mobileVariant) props.setSessionSwitcherOpen(false);
    const options = { selectedProjectId: props.projectId, directoryOverride };
    props.openNewSessionDraft(context.fromHeader ? options : context.folderId
      ? { ...options, targetFolderId: context.folderId, target: group().draftTarget }
      : { ...options, target: group().draftTarget });
  };

  const retry = (failure: Extract<Bootstrap, { kind: "failed" }>) =>
    failure.retry(collapsed() ? "visible" : "expanded", group().isMain ? "project-expanded" : "worktree-expanded");

  const grant = async (failure: Extract<Bootstrap, { kind: "failed" }>) => {
    if (!failure.grantAccess || grantingAccess()) return;
    grantingAccess.set(true);
    try {
      if (await failure.grantAccess() && failure === props.bootstrap) retry(failure);
    } finally {
      grantingAccess.set(false);
    }
  };

  const failureNotice = (): JSX.Element => {
    const bootstrap = props.bootstrap;
    if (!bootstrap || bootstrap.kind === "loading") return null;
    return <View class="flex-row items-center flex-wrap gap-1.5" testID={part("failure")}>
      <Text class={MICRO}>{bootstrap.kind === "trust" ? t("sessions.sidebar.group.empty.trustPaused") : bootstrap.message}</Text>
      {bootstrap.kind === "trust" ? (
        <Button testID={part("trust")} variant="link" size="xs" class={`h-auto p-0 ${MICRO}`} onPress={bootstrap.resume} label={t("sessions.sidebar.group.empty.reviewTrust")} />
      ) : (
        <>
          {bootstrap.grantAccess ? <Button testID={part("grant")} variant="link" size="xs" class={`h-auto p-0 ${MICRO}`} disabled={grantingAccess()} onPress={() => void grant(bootstrap)} label={t("sessions.sidebar.group.empty.grantAccess")} /> : null}
          <Button testID={part("retry")} variant="link" size="xs" class={`h-auto p-0 ${MICRO}`} onPress={() => retry(bootstrap)} label={t("sessions.sidebar.group.empty.retry")} />
        </>
      )}
    </View>;
  };

  const renderSession = (node: () => SessionNode, groupDirectory: () => string | null) => (
    <View testID={part(`session-${node().session.id}`)}>
      <SessionTreeItem
        node={node()}
        pinnedSessionIds={props.pinnedSessionIds}
        expandedParents={props.expandedParents}
        editingId={props.editingId}
        editingRowKey={props.editingRowKey}
        editTitle={props.editTitle}
        openSidebarMenuKey={props.openSidebarMenuKey}
        mobileVariant={props.mobileVariant}
        alwaysShowActions={props.alwaysShowActions}
        groupDirectory={groupDirectory()}
        projectId={props.projectId}
        folderOwnerKey={owner()}
        selectionScopeKey={owner()}
        archivedBucket={archived()}
        renderExtras={props.renderExtrasFor?.(node())}
        setEditingId={props.setEditingId}
        setEditingRowKey={props.setEditingRowKey}
        setEditTitle={props.setEditTitle}
        toggleParent={props.toggleParent}
        setOpenSidebarMenuKey={props.setOpenSidebarMenuKey}
        allowReselect={props.allowReselect}
        onSessionSelected={props.onSessionSelected}
        startFolderRename={props.startFolderRename}
        startSessionWorktreeMenuLoad={props.startSessionWorktreeMenuLoad}
      />
    </View>
  );

  const removeFolder = (entry: FolderProjection) => {
    if (archived()) {
      props.requestDeleteSessions?.(entry.archivedSessions ?? []);
      return;
    }
    const { folder, scopeKey } = entry;
    if (props.showDeletionDialog !== false) {
      confirm.set({
        scopeKey, folderId: folder.id, folderName: folder.name, sessionCount: entry.nodes.length,
        subFolderCount: folders().filter((candidate) => candidate.folder.parentId === folder.id).length,
      });
    } else props.deleteFolder?.(scopeKey, folder.id);
  };

  const renderFolder = (entry: () => FolderProjection) => {
    const id = entry().folder.id;
    const scopeKey = () => entry().scopeKey;
    const groupDirectory = () => entry().scopeDirectory ?? directory();
    const renaming = () => props.folderRename?.folderId === id && props.folderRename.scopeKey === scopeKey();
    const save = () => {
      const value = props.folderRename?.draft.trim();
      if (renaming() && value) props.renameFolder?.(scopeKey(), id, value);
      props.clearFolderRename();
    };
    return (
      <DroppableFolderWrapper folderId={id} scopeKey={scopeKey()} ownerKey={owner()}>
        {(ref: (node: ViewRef | null) => void, isDropTarget: boolean) => (
          <View ref={ref}>
            <SessionFolderItem
              folder={entry().folder}
              sessions={entry().nodes}
              isCollapsed={folderCollapsed(id)}
              collapsedActivityState={folderCollapsed(id) ? entry().collapsedActivityState : null}
              onToggle={() => props.toggleFolderCollapse?.(id)}
              onRename={(name: string) => props.renameFolder?.(scopeKey(), id, name)}
              onDelete={() => removeFolder(entry())}
              groupDirectory={groupDirectory()}
              projectId={props.projectId}
              mobileVariant={props.mobileVariant}
              alwaysShowActions={props.alwaysShowActions}
              isRenaming={renaming()}
              renameDraft={renaming() ? props.folderRename?.draft : undefined}
              onRenameDraftChange={props.setFolderRenameDraft}
              onRenameSave={save}
              onRenameCancel={props.clearFolderRename}
              isDropTarget={isDropTarget}
              depth={0}
              onNewSession={() => startDraft(groupDirectory(), { folderId: id })}
              archivedBucket={archived()}
              testID={part(`folder-${id}`)}
            >
              <Each of={entry().nodes} key={(node: SessionNode) => node.session.id}>
                {(node: () => SessionNode) => renderSession(node, groupDirectory)}
              </Each>
            </SessionFolderItem>
          </View>
        )}
      </DroppableFolderWrapper>
    );
  };

  const showFailure = () => props.bootstrap !== undefined && props.bootstrap.kind !== "loading";
  const emptyBody = () => {
    const groupDirectory = directory();
    if (!archived() && !props.bootstrap && groupDirectory && !group().emptyMessage) {
      return <Button testID={part("start")} variant="link" size="xs" class="mt-[0.09375rem] w-full justify-start ps-[26px] font-normal text-muted-foreground" label={t("sessions.sidebar.group.empty.startSession")} onPress={() => startDraft(groupDirectory)} />;
    }
    return <View class="py-1 ps-[26px] text-muted-foreground">
      {archived() ? <Text class={MICRO}>{t("sessions.sidebar.group.empty.noArchivedSessions")}</Text> : props.bootstrap?.kind === "loading" ? (
        <View testID={part("loading")} class="flex-row items-center gap-1.5">
          <Spinner class="size-3" />
          <Text class={MICRO}>{t("sessions.sidebar.group.empty.loadingSessions")}</Text>
        </View>
      ) : showFailure() ? failureNotice() : <Text class={MICRO}>{group().emptyMessage ?? t("sessions.sidebar.group.empty.noSessionsInWorkspace")}</Text>}
    </View>;
  };

  const body = () => (
    <View testID={part("body")} class="pb-2">
      <SessionFolderDndScope
        scopeKey={group().folderScopes?.[0]?.scopeKey ?? group().folderScopeKey ?? props.fallbackFolderScopeKey ?? null}
        ownerKey={owner()}
        hasFolders={folders().length > 0}
        onSessionDroppedOnFolder={(sessionId: string, target: { folderId: string; scopeKey: string }) => {
          if (folders().some(({ folder, scopeKey }) => folder.id === target.folderId && scopeKey === target.scopeKey)) {
            props.moveSessionToFolder?.(sessionId, target.scopeKey, target.folderId);
          }
        }}
      >
        <Each of={visibleFolders()} key={(entry: FolderProjection) => entry.folder.id}>
          {(entry: () => FolderProjection) => renderFolder(entry)}
        </Each>
        <Each of={visible()} key={(node: SessionNode) => node.session.id}>
          {(node: () => SessionNode) => renderSession(node, directory)}
        </Each>
        {ungrouped().length === 0 && folders().length === 0 ? emptyBody() : null}
        {ungrouped().length > 0 && showFailure() ? <View class="py-1 ps-[26px] text-status-error">{failureNotice()}</View> : null}
        {remaining() > 0 || canShowFewer() ? (
          <View
            testID={part(remaining() > 0 ? "more" : "fewer")}
            role="button"
            focusable
            class={`mt-0.5 flex-row items-center gap-1.5 rounded-md ps-[26px] pe-1.5 py-0.5 ${MICRO} text-muted-foreground hover:text-foreground`}
            onPress={() => remaining() > 0 ? props.showMoreGroupSessions(props.groupKey, visible().length, props.sessionBatchSize ?? 7) : props.resetGroupSessionLimit(props.groupKey)}
          >
            <Text>{t(remaining() > 0 ? "sessions.sidebar.group.showMore" : "sessions.sidebar.group.showFewer")}</Text>
            {remaining() > 0 ? <CollapsedSessionActivityIndicator nodes={ungrouped().slice(visible().length)} state={props.moreActivity} /> : null}
          </View>
        ) : null}
      </SessionFolderDndScope>
    </View>
  );

  const refButton = () => {
    const refs = props.refs;
    if (group().isMain || archived() || !refs || (!refs.prSummary && !refs.primaryIssue)) return null;
    const url = refs.prSummary?.url ?? (!refs.prSummary ? refs.primaryIssue?.url : null);
    const issue = !refs.prSummary ? refs.primaryIssue : null;
    const label = refs.prSummary ? refs.prLabel : refs.issueItems.map(({ text }) => text).join(", ");
    const more = issue ? Math.max(0, refs.issueItems.length - 1) : 0;
    return <View class="ms-auto flex-row shrink-0 items-center gap-1" style={{ opacity: !props.alwaysShowActions && actionsVisible() ? 0 : 1 }}>
      <TooltipPressable testID={part("reference")} role="button" focusable={!props.alwaysShowActions || undefined} disabled={!url} accessibilityLabel={label} class="flex-row items-center gap-1 rounded-md text-muted-foreground hover:text-foreground" onPress={() => { if (url) props.openTrackerItem?.(url, props.boardDirectory ?? directory()); }}>
        {issue ? <StateIcon name={issue.icon} color={issue.color} class="size-3" /> : null}
        <Text class="text-[11.52px] leading-none font-medium">{issue?.label ?? refs.prReference}</Text>
      </TooltipPressable>
      {more ? <Text class="text-[11.52px] leading-none text-muted-foreground">{`+${more}`}</Text> : null}
    </View>;
  };

  const reach = createHintReach({ closeDelay: SIDEBAR_REF_TOOLTIP_CLOSE_DELAY_MS });
  const header = () => {
    const chevron = <View class="size-3.5 shrink-0 items-center justify-center">{!props.isEmpty ? <FileTreeChevron expanded={!collapsed()} /> : null}</View>;
    const subtitle = () => !group().isMain ? (props.branchSubtitle === undefined ? group().branch !== group().label ? group().branch : null : props.branchSubtitle) : null;
    const label = (
      <TooltipPressable class="min-w-0 flex-1 overflow-hidden" testID={part("toggle")} role={props.isEmpty ? undefined : "button"} focusable={!props.isEmpty} accessibilityLabel={props.isEmpty ? undefined : t(collapsed() ? "sessions.sidebar.group.expandAria" : "sessions.sidebar.group.collapseAria", { label: group().label })} accessibilityState={props.isEmpty ? undefined : { expanded: !collapsed() }} onPress={props.isEmpty ? undefined : toggle}>
        <View class={`min-w-0 flex-row items-center gap-0.5 ${props.alwaysShowActions ? "pe-7" : "pe-2"}`}>
          {group().isMain && !archived() ? chevron : <View class="me-1 size-3.5 shrink-0 items-center justify-center text-muted-foreground">
            {iconSwapped() ? chevron : <StateIcon name={archived() ? "archive" : "worktree"} color={props.refs?.prColor} class="size-3" />}
          </View>}
          <Text class={`min-w-0 shrink truncate text-foreground/92 ${LABEL} ${!group().isMain && !archived() ? "font-medium oc-group-label" : "font-normal"}`}>{group().label}</Text>
          {collapsed() ? <CollapsedSessionActivityIndicator nodes={group().sessions} state={props.collapsedActivity} /> : null}
          {refButton()}
        </View>
        {subtitle() ? (
          <View class="min-w-0 flex-row items-center gap-1.5">
            <Icon name={archived() ? "archive" : "git-branch"} class="size-3.5 shrink-0 text-muted-foreground" />
            <Text class="min-w-0 shrink truncate text-[11px] font-medium text-muted-foreground">{subtitle()}</Text>
          </View>
        ) : null}
      </TooltipPressable>
    );
    const refs = props.refs;
    const links = refs?.prLinks.length ? refs.prLinks : refs?.prSummary ? [] : refs?.issueItems ?? [];
    const groupHeader = (
      <View class="min-w-0 flex-1 flex-row items-start gap-1" style={{ paddingStart: SESSION_TREE_BASE_PADDING_PX }}>
        {label}
        {!archived() && directory() ? <DirectoryActionIndicator {...props.directoryIndicator} directory={directory() ?? ""} class="self-center" /> : null}
      </View>
    );
    return (
      <View testID={part("header")} class="group relative min-w-0 flex-row items-start justify-between gap-1 rounded-md py-1" onMouseEnter={() => hovered.set(true)} onMouseLeave={() => hovered.set(false)} onFocusIn={() => focusWithin.set(true)} onFocusOut={() => focusWithin.set(false)}>
        {links.length ? <Tooltip reach={reach} side="right" sideOffset={8} class="max-w-xs" triggerClass="min-w-0 flex-1" content={<SidebarRefLinks items={links} directory={props.boardDirectory ?? directory()} openTrackerItem={props.openTrackerItem} />}>{groupHeader}</Tooltip> : groupHeader}
        {archived() && allSessions().length > 0 ? (
          <Button testID={part("delete-archived")} variant="ghost" size="icon" class={`absolute inset-e-0.5 top-1/2 z-10 size-6 -translate-y-1/2 ${actionsVisible() ? "" : "opacity-0"}`} accessibilityLabel={t("sessions.sidebar.group.actions.deleteArchivedInGroupAria", { label: group().label })} onPress={() => props.requestDeleteSessions?.(allSessions())}>
            <Icon name="delete-bin" class="size-3.5" />
          </Button>
        ) : null}
        {directory() ? (
          <Button testID={part("new")} variant="ghost" size="icon" class={`absolute inset-e-0.5 top-1/2 z-10 size-6 -translate-y-1/2 ${actionsVisible() ? "" : "opacity-0"}`} accessibilityLabel={t("sessions.sidebar.group.actions.newDraftInGroupAria", { label: group().label })} onPress={() => startDraft(directory(), { fromHeader: true })}>
            <Icon name="add" class="size-4" />
          </Button>
        ) : null}
      </View>
    );
  };

  return () => props.hideGroupLabel && props.renderBody === false ? null : (
    <>
      <View testID={props.testID} class="oc-group">
        {props.hideGroupLabel ? null : header()}
        {(props.hideGroupLabel || !collapsed()) && (props.renderBody ?? true) ? body() : null}
      </View>
      <FolderDeleteConfirmDialog value={confirm()} setValue={confirm.set} onConfirm={() => {
        const value = confirm();
        if (!value) return;
        props.deleteFolder?.(value.scopeKey, value.folderId);
        confirm.set(null);
      }} />
    </>
  );
}
