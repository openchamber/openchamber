import type { JSX, ViewRef } from "nsh";

import type { SessionSidebarFolderItem as ReactSessionSidebarFolderItem } from "@/components/session/sidebar/folders/SessionSidebarFolderItem";
import { useCollapsedSessionActivityState, type CollapsedActivityState } from "@/components/session/sidebar/sessions/collapsedActivityState";

import { useHook } from "../state/hooks/use-hook";
import { SessionFolderItem } from "./session-folder-item";

type ReactProps = Parameters<typeof ReactSessionSidebarFolderItem>[0];

export type SessionSidebarFolderItemProps = Omit<ReactProps, "children" | "subFolderItems" | "droppableRef"> & {
  children?: JSX.Element;
  subFolderItems?: JSX.Element;
  droppableRef?: (node: ViewRef | null) => void;
  collapsedActivityState?: CollapsedActivityState;
  testID?: string;
};

export function SessionSidebarFolderItem(props: SessionSidebarFolderItemProps) {
  const derived = useHook(() => useCollapsedSessionActivityState({
    nodes: props.activityNodes,
    enabled: props.collapsedActivityState === undefined && props.isCollapsed && !props.archivedBucket,
  }));
  return (
    <SessionFolderItem
      folder={props.folder}
      displayName={props.displayName}
      sessions={props.sessions}
      memberCount={props.memberCount}
      projectLabel={props.projectLabel}
      subFolderItems={props.subFolderItems}
      isCollapsed={props.isCollapsed}
      collapsedActivityState={props.isCollapsed && !props.archivedBucket ? props.collapsedActivityState !== undefined ? props.collapsedActivityState : derived() : null}
      onToggle={props.onToggle}
      onRename={props.onRename}
      onDelete={props.onDelete}
      children={props.children}
      renderBody={props.renderBody}
      groupDirectory={props.groupDirectory}
      projectId={props.projectId}
      mobileVariant={props.mobileVariant}
      alwaysShowActions={props.alwaysShowActions}
      isRenaming={props.isRenaming}
      renameDraft={props.renameDraft}
      onRenameDraftChange={props.onRenameDraftChange}
      onRenameSave={props.onRenameSave}
      onRenameCancel={props.onRenameCancel}
      droppableRef={props.droppableRef}
      isDropTarget={props.isDropTarget}
      onNewSession={props.onNewSession}
      depth={props.depth}
      canExpand={props.canExpand}
      hideActions={props.hideActions}
      archivedBucket={props.archivedBucket}
      testID={props.testID}
    />
  );
}
