import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { MobileTreeGeometry } from "@/apps/mobileSidebar/mobileSidebarGeometry";
import { ACTIVITY_TITLE_KEY, isBuiltinActivityKey } from "@/components/session/sidebar/sessionSidebarActivityLabels";
import type { SessionSidebarRow } from "@/components/session/sidebar/sessionSidebarRowModel";
import type { CollapsedActivityState } from "@/components/session/sidebar/sessions/collapsedActivityState";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { CollapsedActivityIndicator } from "./collapsed-activity-indicator";
import { ContextMenuItem } from "./context-menu";
import { FileTreeChevron } from "./file-tree-row-parts";
import { Icon } from "./icon";
import { MobileProjectIcon } from "./mobile-project-icon";
import { MobileRowMenu } from "./mobile-row-menu";
import { MobileSwipeAction } from "./mobile-row-parts";
import { MobileSwipeActionsRow, ROW_ACTION_SLOT_WIDTH } from "./mobile-session-swipe";
import { rowTooltip } from "./row-tooltip";
import { Spinner } from "./spinner";
import { toast } from "./toast";

type Row<K extends SessionSidebarRow["kind"]> = Extract<SessionSidebarRow, { kind: K }>;

export type MobileSidebarRows = {
  revealedKey: () => string | null;
  armedKey: () => string | null;
  setRevealed: (key: string, revealed: boolean) => void;
  arm: (key: string) => void;
};

export type MobileSidebarProjectActions = {
  openProjectEdit: (projectId: string) => void;
  openNewWorktree: (projectId: string) => void;
};

const ownRevealed = signal<string | null>(null);
const ownArmed = signal<string | null>(null);

const OWN_ROWS: MobileSidebarRows = {
  revealedKey: ownRevealed,
  armedKey: ownArmed,
  setRevealed: (key, revealed) => {
    if (revealed) {
      ownRevealed.set(key);
      ownArmed.set(null);
    } else if (ownRevealed() === key) {
      ownRevealed.set(null);
      ownArmed.set(null);
    }
  },
  arm: (key) => ownArmed.set(key),
};

const ROW_FOCUS = "focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

const SECTION_HEADER_CLASS = `min-h-10 max-[1025px]:pointer-coarse:min-h-9 min-w-0 flex-1 flex-row items-center gap-1.5 ps-2 pe-3 py-1.5 transition-colors ${ROW_FOCUS}`;

const LABEL = "text-[16px] leading-[23px]";

const MICRO = "text-[16px] leading-[23px]";

const putAwayRevealed = (rows: MobileSidebarRows): boolean => {
  const key = rows.revealedKey();
  if (!key) return false;
  rows.setRevealed(key, false);
  return true;
};

function MobileCaption(props: {
  label: string;
  collapsed: boolean;
  statusIndicator?: JSX.Element | null;
  onToggle: () => void;
  rows: MobileSidebarRows;
  testID?: string;
}) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.collapsed ? t("sessions.sidebar.group.expandAria", { label: props.label }) : t("sessions.sidebar.group.collapseAria", { label: props.label })}
      accessibilityState={{ expanded: !props.collapsed }}
      onPress={() => {
        if (!putAwayRevealed(props.rows)) props.onToggle();
      }}
      class={`${SECTION_HEADER_CLASS} w-full gap-1`}
    >
      <Text class={`min-w-0 truncate font-medium text-muted-foreground ${LABEL}`}>{props.label}</Text>
      <Icon name={props.collapsed ? "arrow-right-s" : "arrow-down-s"} class="size-4 shrink-0 text-muted-foreground" />
      {props.statusIndicator ? <View class="ms-0.5 shrink-0 flex-row items-center">{props.statusIndicator}</View> : null}
    </View>
  );
}

const collapsedIndicator = (row: { collapsed: boolean; collapsedNodes?: Row<"caption">["collapsedNodes"] }, activity: CollapsedActivityState = null) =>
  row.collapsed && row.collapsedNodes && row.collapsedNodes.length > 0 && activity
    ? <CollapsedActivityIndicator state={activity} />
    : null;

export function MobileZoneHeader(props: { row: Row<"activity-header">; onToggle: () => void; rows?: MobileSidebarRows; collapsedActivity?: CollapsedActivityState; testID?: string }) {
  const label = () => props.row.label ?? (isBuiltinActivityKey(props.row.activityKey) ? t(ACTIVITY_TITLE_KEY[props.row.activityKey]) : "");
  return () => (
    <MobileCaption
      testID={props.testID}
      label={label()}
      collapsed={props.row.collapsed}
      statusIndicator={collapsedIndicator(props.row, props.collapsedActivity)}
      onToggle={props.onToggle}
      rows={props.rows ?? OWN_ROWS}
    />
  );
}

export function MobileProjectsCaption(props: { row: Row<"caption">; onToggle: () => void; rows?: MobileSidebarRows; collapsedActivity?: CollapsedActivityState; testID?: string }) {
  return () => (
    <MobileCaption
      testID={props.testID}
      label={props.row.label ?? t("sessions.sidebar.activity.projectsTitle")}
      collapsed={props.row.collapsed}
      statusIndicator={collapsedIndicator(props.row, props.collapsedActivity)}
      onToggle={props.onToggle}
      rows={props.rows ?? OWN_ROWS}
    />
  );
}

function HeaderIconButton(props: { icon: "add" | "git-branch"; label: string; onPress: () => void; testID?: string }) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      tooltip={rowTooltip(<Text>{props.label}</Text>)}
      onPress={props.onPress}
      class="size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Icon name={props.icon} class={props.icon === "add" ? "size-4" : "size-3.5"} />
    </View>
  );
}

export function MobileProjectHeader(props: {
  row: Row<"project-header">;
  label: string;
  isRepo: boolean;
  active: boolean;
  onToggle: () => void;
  onNewSession: () => void;
  onNewLead: () => void;
  onRemove?: () => void;
  rows?: MobileSidebarRows;
  actions?: MobileSidebarProjectActions;
  collapsedActivity?: CollapsedActivityState;
  testID?: string;
  newSessionTestID?: string;
}) {
  const testID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const rows = () => props.rows ?? OWN_ROWS;
  const revealed = () => rows().revealedKey() === props.row.key;
  const armed = () => rows().armedKey() === props.row.key;
  const setRevealed = (next: boolean) => rows().setRevealed(props.row.key, next);
  return () => {
    const project = props.row.section.project;
    const onRemove = props.onRemove;
    return (
      <MobileSwipeActionsRow
        testID={props.testID}
        actionsWidth={onRemove ? 2 * ROW_ACTION_SLOT_WIDTH : 0}
        revealed={onRemove ? revealed() : false}
        onRevealedChange={setRevealed}
        actions={onRemove ? (
          <>
            <MobileSwipeAction
              testID={testID("remove")}
              icon="delete-bin"
              tone="destructive"
              armed={armed()}
              label={armed() ? t("mobile.sessions.confirmRemoveProjectAria", { label: props.label }) : t("mobile.sessions.removeProjectAria", { label: props.label })}
              revealed={revealed()}
              onClick={() => {
                if (!armed()) {
                  rows().arm(props.row.key);
                  return;
                }
                setRevealed(false);
                onRemove();
                toast.success(t("mobile.sessions.toast.projectRemoved", { label: props.label }));
              }}
            />
            <MobileSwipeAction
              testID={testID("edit")}
              icon="edit"
              label={t("mobile.sessions.editProjectAria", { label: props.label })}
              revealed={revealed()}
              onClick={() => {
                setRevealed(false);
                props.actions?.openProjectEdit(project.id);
              }}
            />
          </>
        ) : null}
      >
        <View class="min-h-10 w-full flex-row items-center">
          <View
            testID={testID("toggle")}
            role="button"
            accessibilityLabel={props.row.collapsed ? t("sessions.sidebar.group.expandAria", { label: props.label }) : t("sessions.sidebar.group.collapseAria", { label: props.label })}
            accessibilityState={{ expanded: !props.row.collapsed }}
            onPress={() => {
              if (!putAwayRevealed(rows())) props.onToggle();
            }}
            class={SECTION_HEADER_CLASS}
          >
            <MobileProjectIcon project={project} size="xs" />
            <Text class={`min-w-0 flex-1 truncate ps-1 font-medium text-foreground ${LABEL}`}>{props.label}</Text>
            {collapsedIndicator(props.row, props.collapsedActivity)}
          </View>
          {props.isRepo ? (
            <HeaderIconButton testID={testID("new-worktree")} icon="git-branch" label={t("sessions.sidebar.project.actions.newWorktree")} onPress={() => props.actions?.openNewWorktree(project.id)} />
          ) : null}
          <MobileRowMenu
            menu={(
              <>
                <ContextMenuItem testID={testID("menu-new-session")} icon="add" label={t("sessions.sidebar.project.actions.newSession")} onSelect={props.onNewSession} />
                <ContextMenuItem testID={testID("menu-new-lead")} icon="lead" label={t("sessions.sidebar.project.actions.newLead")} onSelect={props.onNewLead} />
              </>
            )}
          >
            <HeaderIconButton testID={props.newSessionTestID ?? testID("new-session")} icon="add" label={t("mobile.sessions.newSessionInProjectAria", { label: props.label })} onPress={props.onNewSession} />
          </MobileRowMenu>
        </View>
      </MobileSwipeActionsRow>
    );
  };
}

function TreeToggleRow(props: {
  depth: number;
  geometry: MobileTreeGeometry;
  empty: boolean;
  expanded: boolean;
  folderIcon: "folder" | "folder-open";
  label: string;
  accessibilityLabel: string;
  trailing?: JSX.Element | null;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.accessibilityLabel}
      accessibilityState={props.empty ? undefined : { expanded: props.expanded }}
      onPress={props.onPress}
      class={`min-h-10 max-[1025px]:pointer-coarse:min-h-9 w-full flex-row items-center gap-0.5 py-1 pe-3 ${ROW_FOCUS}`}
      style={{ paddingStart: props.geometry.slotLeft(props.depth) }}
    >
      {props.empty ? <View class="size-3.5 shrink-0" /> : <FileTreeChevron expanded={props.expanded} />}
      <Icon name={props.folderIcon} class="mx-px size-3 shrink-0 text-muted-foreground" />
      <Text class={`min-w-0 flex-1 truncate text-start font-medium text-oc-group-label ${LABEL}`}>{props.label}</Text>
      {props.trailing ?? null}
    </View>
  );
}

export function MobileGroupHeader(props: { row: Row<"group-header">; geometry: MobileTreeGeometry; onToggle: (groupKey: string) => void; rows?: MobileSidebarRows; testID?: string }) {
  return () => {
    const label = props.row.group.label;
    const expanded = !props.row.collapsed;
    return (
      <TreeToggleRow
        testID={props.testID}
        depth={props.row.depth}
        geometry={props.geometry}
        empty={props.row.empty}
        expanded={expanded}
        folderIcon="folder"
        label={label}
        accessibilityLabel={props.row.empty ? label : expanded ? t("sessions.sidebar.group.collapseAria", { label }) : t("sessions.sidebar.group.expandAria", { label })}
        onPress={() => {
          if (!putAwayRevealed(props.rows ?? OWN_ROWS) && !props.row.empty) props.onToggle(props.row.groupKey);
        }}
      />
    );
  };
}

export function MobileFolderRow(props: {
  row: Row<"folder-header">;
  geometry: MobileTreeGeometry;
  rows?: MobileSidebarRows;
  toggleFolderCollapse?: (folderId: string) => void;
  testID?: string;
}) {
  const project = select(useProjectsStore, (state) => (props.row.mixed ? state.projects.find((entry) => entry.id === props.row.projectId) : undefined));
  return () => {
    const expanded = !props.row.collapsed;
    const current = project();
    return (
      <TreeToggleRow
        testID={props.testID}
        depth={props.row.depth}
        geometry={props.geometry}
        empty={props.row.empty}
        expanded={expanded}
        folderIcon={expanded && !props.row.empty ? "folder-open" : "folder"}
        label={props.row.displayName}
        accessibilityLabel={props.row.empty
          ? props.row.displayName
          : expanded
            ? t("sessions.sidebar.folderItem.collapseAria", { folderName: props.row.displayName })
            : t("sessions.sidebar.folderItem.expandAria", { folderName: props.row.displayName })}
        trailing={current ? <Text class={`min-w-0 shrink-[2] truncate text-muted-foreground ${MICRO}`}>{(current.label?.trim() || current.path).trim()}</Text> : null}
        onPress={() => {
          if (!putAwayRevealed(props.rows ?? OWN_ROWS) && !props.row.empty) props.toggleFolderCollapse?.(props.row.folder.id);
        }}
      />
    );
  };
}

export function MobileStatusRow(props: {
  row: Row<"status">;
  indent: number;
  onRetry: () => void;
  onGrantAccess: () => void;
  resumeOpenCodeFolder?: (directory: string) => void;
  machineName?: string | null;
  testID?: string;
}) {
  const testID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const failure = (fallbackKey: "sessions.sidebar.group.empty.loadFailed" | "sessions.sidebar.group.empty.initializationFailed") =>
    props.machineName != null ? t("sessions.sidebar.group.empty.machineFolderFailed", { machine: props.machineName }) : t(fallbackKey);
  return () => {
    const status = props.row.status;
    const pausedDirectory = status.state === "trust-paused" ? status.directory : null;
    const label = status.state === "trust-paused"
      ? t("sessions.sidebar.group.empty.trustPaused")
      : status.state === "permission-denied"
        ? t("sessions.sidebar.group.empty.permissionDenied")
        : status.state === "load-failed"
          ? failure("sessions.sidebar.group.empty.loadFailed")
          : status.state === "initialization-failed"
            ? failure("sessions.sidebar.group.empty.initializationFailed")
            : t("sessions.sidebar.group.empty.loadingSessions");
    const link = "h-auto p-0";
    return (
      <View testID={props.testID} class={`min-h-9 flex-row flex-wrap items-center gap-2 py-1 pe-3 text-muted-foreground ${MICRO}`} style={{ paddingStart: props.indent }}>
        {status.state === "loading" ? <Spinner class="size-3" /> : null}
        <Text>{label}</Text>
        {status.canGrantAccess ? <Button testID={testID("grant")} variant="link" size="xs" class={link} onPress={props.onGrantAccess} label={t("sessions.sidebar.group.empty.grantAccess")} /> : null}
        {pausedDirectory ? (
          <Button testID={testID("review-trust")} variant="link" size="xs" class={link} onPress={() => props.resumeOpenCodeFolder?.(pausedDirectory)} label={t("sessions.sidebar.group.empty.reviewTrust")} />
        ) : null}
        {status.state !== "loading" && !pausedDirectory ? <Button testID={testID("retry")} variant="link" size="xs" class={link} onPress={props.onRetry} label={t("sessions.sidebar.group.empty.retry")} /> : null}
      </View>
    );
  };
}
