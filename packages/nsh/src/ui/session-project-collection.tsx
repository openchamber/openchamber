import { cleanup, computed, effect, signal, untracked, View } from "nsh";
import type { JSX, MouseEvent } from "nsh";
import type { ComponentProps } from "react";

import type { SessionProjectCollection as ReactCollection } from "@/components/session/sidebar/list/SessionProjectCollection";
import type { SessionProjectListProps as ReactListProps } from "@/components/session/sidebar/projects/SessionProjectScroller";
import { finishBulkDoneWork, markSessionsDone } from "@/components/session/sidebar/works/workActions";
import type { ContentSearchStatus } from "@/hooks/useConversationSearch";

import { menuOpen } from "./dropdown-menu/menu-window-dismiss";
import { SessionBulkActions } from "./session-bulk-actions";
import type { SessionFoldersView } from "./session-bulk-actions";
import { SessionProjectScroller } from "./session-project-scroller";
import type { SessionProjectScrollerActions } from "./session-project-scroller";

type ReactProps = ComponentProps<typeof ReactCollection>;
export type SessionProjectCollectionModel = Omit<ReactListProps["model"], "emptyState" | "searchEmptyState">;
export type SessionProjectCollectionScroller = {
  model: SessionProjectCollectionModel & { emptyState: JSX.Element; searchEmptyState: JSX.Element };
  view: ReactListProps["view"];
  actions: Omit<ReactListProps["actions"], "renderProjectStatusIndicator"> & {
    onVisibleSessionRow?: () => void;
    onBlockDragChange?: (kind: "project" | "section" | null) => void;
    renderProjectStatusIndicator?: (...args: Parameters<NonNullable<ReactListProps["actions"]["renderProjectStatusIndicator"]>>) => JSX.Element;
  };
};
type ViewProps = Omit<ReactProps["view"], "emptyState" | "searchEmptyState" | "renderList"> & {
  emptyState: JSX.Element;
  searchEmptyState: JSX.Element;
  renderList?: (props: SessionProjectCollectionScroller) => JSX.Element;
};
type Actions = Omit<ReactProps["actions"], "renderProjectStatusIndicator"> &
  Pick<SessionProjectCollectionScroller["actions"], "renderProjectStatusIndicator">;

export type SessionProjectCollectionProps = {
  topology: ReactProps["topology"];
  view: ViewProps;
  actions: Actions;
  model: SessionProjectCollectionModel;
  scrollerActions: Pick<SessionProjectCollectionScroller["actions"], "group" | "setSingleProjectId">
    & Partial<Pick<SessionProjectScrollerActions, "onVisibleSessionRow" | "onBlockDragChange" | "toggleActivity" | "toggleCaption" | "changeVisibleCount" | "openProjectPicker" | "defaultChatProjectId"
      | "toggleFolder" | "createFolder" | "renameFolder" | "deleteFolder" | "removeFolderFromSections" | "dropSessionIntoFolder" | "confirmFolderDeletion"
      | "moveSection" | "moveSectionProject" | "retryStatus">>;
  searchStatus?: ContentSearchStatus;
  searchTotalCount?: number | null;
  connectVisibleCollection?: () => (() => void) | void;
  holdProjectOrder?: (ids: readonly string[] | null) => void;
  sessionFolders?: SessionFoldersView;
  testID?: string;
};

const idle: ContentSearchStatus = { kind: "idle" };
const MENU_CLOSED_MS = 100;

function VisibleCollection(props: SessionProjectCollectionProps) {
  const disconnect = props.connectVisibleCollection?.();
  if (disconnect) cleanup(disconnect);
  let holding = false;
  let inside = false;
  let menuClosed: ReturnType<typeof setTimeout> | undefined;
  const release = () => {
    if (!holding) return;
    holding = false;
    props.holdProjectOrder?.(null);
  };
  const leave = () => {
    inside = false;
    if (!untracked(menuOpen)) release();
  };
  effect(() => {
    clearTimeout(menuClosed);
    if (!menuOpen()) menuClosed = setTimeout(() => { if (!inside) release(); }, MENU_CLOSED_MS);
  });
  cleanup(() => {
    clearTimeout(menuClosed);
    release();
  });
  effect(() => {
    if (!props.view.isVisible || props.view.projectSortOrder !== "recent") release();
  });
  effect(() => props.view.onSearchStatusChange(props.searchStatus ?? idle));
  effect(() => props.view.onSearchMatchCountChange(props.searchTotalCount === undefined ? props.model.rowModel.searchMatchCount : props.searchTotalCount));
  cleanup(() => props.view.onSearchMatchCountChange(0));
  const scrollerModel = computed((): SessionProjectCollectionScroller["model"] => ({
    ...props.model,
    get emptyState() { return props.view.emptyState; },
    get searchEmptyState() { return props.view.searchEmptyState; },
  }));
  const scrollerView: SessionProjectCollectionScroller["view"] = {
    get homeDirectory() { return props.view.homeDirectory; },
    get hasSessionSearchQuery() { return props.view.hasSessionSearchQuery; },
    get hideDirectoryControls() { return props.view.hideDirectoryControls; },
    get mobileVariant() { return props.view.mobileVariant; },
    get alwaysShowActions() { return props.actions.alwaysShowActions; },
    get isVSCode() { return props.topology.isVSCode; },
    get projectSortOrder() { return props.view.projectSortOrder; },
  };
  const scrollerActions = computed((): SessionProjectCollectionScroller["actions"] => ({
    ...props.scrollerActions,
    toggleProject: props.actions.projectViewActions.toggleProject,
    setActiveProjectIdOnly: props.actions.setActiveProjectIdOnly,
    setSessionSwitcherOpen: props.actions.setSessionSwitcherOpen,
    openNewSessionDraft: props.actions.openNewSessionDraft,
    openNewWorktreeDialog: props.actions.openNewWorktreeDialog,
    openWorktreesPage: props.actions.openWorktreesPage,
    openProjectEditDialog: props.actions.openProjectEditDialog,
    removeProject: props.actions.removeProject,
    reorderProjects: props.actions.reorderProjects,
    renderProjectStatusIndicator: props.actions.renderProjectStatusIndicator,
  }));
  const renderList = computed(() => props.view.renderList);
  const scroller = () => {
    const custom = renderList();
    if (custom) {
      return untracked(() => custom({ get model() { return scrollerModel(); }, view: scrollerView, get actions() { return scrollerActions(); } }));
    }
    return <SessionProjectScroller model={scrollerModel()} view={scrollerView} actions={scrollerActions()} />;
  };
  const enter = (event: MouseEvent) => {
    if (event.pointerType === "touch" || event.pointerType === "pen" || !props.view.isVisible || props.view.projectSortOrder !== "recent" || !props.holdProjectOrder) return;
    inside = true;
    if (holding) return;
    holding = true;
    props.holdProjectOrder(props.model.sectionsForRender.map(({ project }) => project.id));
  };
  return <>
    <SessionBulkActions
      getFolderScopesForProject={(projectId) => {
        const section = props.model.sectionsForRender.find((entry) => entry.project.id === projectId);
        return section?.groups.find((group) => !group.isArchivedBucket)?.folderScopes ?? [];
      }}
      isInlineEditing={props.model.state.editingId !== null}
      startFolderRename={props.model.groupProps.startFolderRename}
      folderOwnerKeyBySessionId={props.model.rowModel.folderOwnerKeyBySessionId}
      rowModel={props.model.rowModel}
      sessionFolders={props.sessionFolders}
      markSessionsDone={markSessionsDone}
      finishBulkDoneWork={finishBulkDoneWork}
    />
    <View testID={props.testID} class="min-h-0 flex-1" onMouseEnter={enter} onMouseLeave={leave}>
      {scroller()}
    </View>
  </>;
}

export function SessionProjectCollection(props: SessionProjectCollectionProps) {
  const shown = signal(props.view.isVisible);
  effect(() => { if (props.view.isVisible) shown.set(true); });
  return () => (shown() ? <VisibleCollection {...props} /> : null);
}
