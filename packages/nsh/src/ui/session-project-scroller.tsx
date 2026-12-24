import { cleanup, computed, effect, Overlay, signal, Text, untracked, View } from "nsh";
import type { JSX, ScrollRef, ViewRef } from "nsh";
import { trace, tracing } from "../testbuild/trace";

import { sectionIdOfRow } from "@/components/session/sidebar/projects/sectionDrag";
import type { SessionProjectListProps as ReactProps } from "@/components/session/sidebar/projects/SessionProjectScroller";
import { ACTIVITY_TITLE_KEY, isBuiltinActivityKey } from "@/components/session/sidebar/sessionSidebarActivityLabels";
import type { SessionSidebarRow, SessionSidebarRowModel } from "@/components/session/sidebar/sessionSidebarRowModel";
import { sectionSpacingAfter } from "@/components/session/sidebar/sessionSidebarVirtualization";
import { SESSION_TREE_BASE_PADDING_PX } from "@/components/session/sidebar/sessions/sessionTreeGeometry";
import { FILE_TREE_INDENT_PX } from "@/components/views/files/fileTreeRow";
import { traitsOf } from "@/lib/locations/traits";
import { isChatCoveredByPage, useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { memo, select } from "../state/bind";
import { Button } from "./button";
import { CollapsedSessionActivityIndicator } from "./collapsed-activity-indicator";
import { useConfirmDialog } from "./confirm-dialog";
import { FolderDeleteConfirmDialog } from "./confirm-dialogs";
import { OutgoingZoneHeader, useCrossfadeZoneHeaders } from "./crossfade-zone-headers";
import { liveRow } from "./live-row";
import type { RowOf } from "./live-row";
import { RemoteSessionRowHost } from "./remote-session-row-host";
import { RowDragPreview } from "./row-drag-preview";
import { RunSidebarRowHost } from "./work-row-hosts";
import { ScrollableOverlay } from "./scrollable-overlay";
import { scrollToMachineCheckout, type SidebarScrollRequest } from "./machine-checkout-scroll";
import { SessionDraftRow } from "./session-draft-row";
import { sessionDraftRowActions } from "./session-draft-row-actions";
import { DroppableFolderWrapper, SessionFolderDndScope, SessionFolderOwnersProvider } from "./session-folder-dnd";
import { SessionGroupSection } from "./session-group-section";
import { SessionSidebarFolderItem } from "./session-sidebar-folder-item";
import { SessionSidebarActivityHeader, SessionSidebarCaption, SessionSidebarComputerHeading, SessionSidebarDateHeading } from "./session-sidebar-header-presentation";
import { SessionSidebarRows } from "./session-sidebar-rows";
import { SessionTreeItem } from "./session-tree-item";
import { SidebarConversationRow, SidebarSearchArchivedCaption, SidebarSearchMore, SidebarSearchShowMore } from "./sidebar-conversation-row";
import type { SidebarConversationRowProps } from "./sidebar-conversation-row";
import { SidebarPageRow } from "./sidebar-page-row";
import { SortableProjectItem, type ProjectPickerOption } from "./sortable-items";
import { SortableSidebarSection } from "./sortable-sidebar-section";
import type { SidebarBlockDragSource, SidebarBlockSortable } from "./sortable-sidebar-section";
import { Spinner } from "./spinner";
import { toast } from "./toast";
import { WorktreeWorkRow, type WorktreeWorkRowProps } from "./worktree-work-row";

type Row<K extends SessionSidebarRow["kind"]> = RowOf<K>;
type Project = Row<"project-header">["section"]["project"];
type Group = Row<"group-header">["group"];
type DeleteFolder = { scopeKey: string; folderId: string; folderName: string; subFolderCount: number; sessionCount: number };
type ArchiveTarget = { id: string; descendantIds: readonly string[] };
type DragItem = { key: string; id: string; kind: "project" | "section" | "session"; sortGroup?: string };
type Rect = { x: number; y: number; width: number; height: number };
type BlockDrag = { source: SidebarBlockDragSource; start: Rect | null; offset: number; overKey: string };
type Search = Omit<NonNullable<ReactProps["model"]["search"]>, "renderResult">;
export type SessionProjectScrollerModel = Omit<ReactProps["model"], "emptyState" | "searchEmptyState" | "search"> & {
  search?: Search;
  emptyState?: JSX.Element;
  searchEmptyState?: JSX.Element;
  pendingRemoval?: boolean;
  savedSectionIds?: ReadonlySet<string>;
  editingSection?: boolean;
  pages?: ReadonlyMap<string, Parameters<typeof SidebarPageRow>[0]["page"]>;
  orderedPickerProjects?: readonly Project[];
  projectLabel?: (project: Project, home: string | null) => string;
  projectDescription?: (path: string, home: string | null) => string;
  failureText?: (directory: string | null) => string | null;
  isWorktreeWork?: (group: Group) => boolean;
  worktreeWorkRow?: (props: WorktreeWorkRowProps) => JSX.Element;
  isPinnedZoneRow?: (key: string) => boolean;
  sessionExtras?: (row: Row<"session">) => Parameters<typeof SessionTreeItem>[0]["renderExtras"];
  searchRow?: (result: Row<"search-result">["result"], mobile?: boolean) => Pick<SidebarConversationRowProps, "openSession" | "messageMatches" | "formatAge" | "excerptSegments">;
};
export type SessionProjectScrollerView = ReactProps["view"];
export type SessionProjectScrollerActions = Omit<ReactProps["actions"], "renderProjectStatusIndicator"> & {
  onVisibleSessionRow?: () => void;
  renderProjectStatusIndicator?: (projectId: string, groups: Group[]) => JSX.Element;
  defaultChatProjectId?: string;
  openProjectOnBoard?: (id: string) => void;
  openSpacesPage?: (id: string) => void;
  revealProjectFolder?: (path: string) => Promise<void>;
  fileManager?: Parameters<typeof SortableProjectItem>[0]["fileManager"];
  toggleFolder?: (id: string) => void;
  createFolder?: (scope: string, name: string) => { id: string; name: string };
  renameFolder?: (scope: string, id: string, name: string) => void;
  deleteFolder?: (scope: string, id: string) => void;
  removeFolderFromSections?: (id: string) => void;
  deleteArchivedSessions?: (sessions: Row<"folder-header">["deleteSessions"]) => void;
  confirmFolderDeletion?: boolean;
  retryStatus?: (row: Row<"status">) => void;
  grantAccess?: (row: Row<"status">) => void;
  reviewTrust?: (directory: string) => void;
  toggleActivity?: (row: Row<"activity-header">) => void;
  toggleCaption?: (row: Row<"caption">) => void;
  openProjectPicker?: () => void;
  changeVisibleCount?: (row: Row<"show-control">, control: "more" | "fewer") => void;
  archiveTargets?: (groups: Group[]) => Promise<readonly ArchiveTarget[] | null>;
  archiveSessions?: (ids: string[]) => Promise<{ failedIds: readonly string[] }>;
  archiveOutcome?: (targets: readonly ArchiveTarget[], failedIds: readonly string[]) => { archived: number; failed: number };
  moveSection?: (id: string, target: string) => void;
  moveSectionProject?: (section: string, from: string, to: string) => void;
  dropSessionIntoFolder?: (request: { source: DragItem; target: SessionSidebarRowModel["folderDropTargets"][number]; rowModel: SessionSidebarRowModel }) => void;
  onBlockDragChange?: (kind: "project" | "section" | null) => void;
};
export type SessionProjectListProps = { model: SessionProjectScrollerModel; view: SessionProjectScrollerView; actions: SessionProjectScrollerActions; testID?: string };

const PROJECTS = "projects";

const samePickerOptions = (previous: ProjectPickerOption[] | undefined, next: ProjectPickerOption[] | undefined) =>
  previous === next || (previous !== undefined && next !== undefined && previous.length === next.length && previous.every((option, index) => {
    const other = next[index];
    return other !== undefined && option.id === other.id && option.projectLabel === other.projectLabel && option.projectDescription === other.projectDescription
      && option.projectIcon === other.projectIcon && option.projectColor === other.projectColor
      && option.projectIconImage === other.projectIconImage && option.projectIconBackground === other.projectIconBackground;
  }));
const MICRO = "text-[12px] leading-[17px]";
const rowInset = (depth = 0, flat = false, detailed = false) => flat ? 10 : SESSION_TREE_BASE_PADDING_PX + depth * FILE_TREE_INDENT_PX + (detailed ? 4 : 20);

export function SessionProjectScroller(props: SessionProjectListProps) {
  const openDraftId = select(useSessionUIStore, (state) => (
    !state.currentSessionId && state.newSessionDraft.open ? state.newSessionDraft.workDraftId ?? null : null
  ));
  const chatCovered = select(useUIStore, isChatCoveredByPage);
  const folderDelete = signal<DeleteFolder | null>(null);
  const firstVisible = signal(0);
  const focus = signal<string | null>(null);
  const scrollRef = signal<ScrollRef | null>(null);
  const scrollRequest = signal<SidebarScrollRequest | null>(null);
  scrollToMachineCheckout(() => props.model.rowModel, scrollRef, scrollRequest.set);
  const confirm = useConfirmDialog({ cancel: t("settings.common.actions.cancel") }, props.testID ? `${props.testID}-archive` : undefined);
  const rowModel = () => props.model.rowModel;
  const sortGroups = computed(() => {
    const groups = new Map<string, string>();
    let caption = PROJECTS;
    for (const row of rowModel().rows) {
      if (row.kind === "caption" && !row.computer) caption = row.caption;
      if (row.kind === "project-header") groups.set(row.section.project.id, caption);
    }
    return groups;
  });
  const pinnedRows = computed(() => {
    const result = new Set<number>();
    const model = rowModel();
    const menu = props.model.state.openSidebarMenuKey;
    const keys = [focus(), props.model.groupProps.editingRowKey, menu?.replace(/^session-(menu|context):/, "")];
    for (const key of keys) {
      const index = key ? model.rowIndexByKey.get(key) : undefined;
      if (index !== undefined) result.add(index);
    }
    const headers = model.stickyHeaders;
    let current = -1;
    for (let index = 0; index < headers.length && headers[index].rowIndex <= firstVisible(); index += 1) current = index;
    for (let index = Math.max(0, current - 1); current >= 0 && index <= Math.min(current + 1, headers.length - 1); index += 1) {
      result.add(headers[index].rowIndex);
    }
    return result;
  });
  const folderOwners = computed(() => rowModel().folderDropTargets.filter(({ enabled }) => enabled).map(({ ownerKey }) => ownerKey));
  const sortable = () => !props.view.hasSessionSearchQuery && props.model.state.editingId === null && !props.model.singleProjectMode;
  const heldRowRef: NonNullable<Parameters<typeof SessionSidebarRows>[0]["heldRowRef"]> = { current: null };
  const blockDrag = signal<BlockDrag | null>(null);
  const headers = computed(() => {
    const model = rowModel();
    return model.stickyHeaders.map(({ rowIndex }) => ({ key: model.rows[rowIndex].key, index: rowIndex }));
  });
  const zoneHeaders = useCrossfadeZoneHeaders(headers, firstVisible, () => blockDrag() !== null);
  const blocks = new Map<string, SidebarBlockDragSource>();
  const rects = new Map<string, Rect>();
  let measureVersion = 0;
  const measure = async (node: ViewRef | null | undefined): Promise<Rect | null> => {
    const measured = await node?.measure();
    return measured ? { ...measured.pagePosition, ...measured.bounds.size } : null;
  };
  const measureBlocks = async (sortGroup: string) => {
    const version = ++measureVersion;
    const measured = await Promise.all([...blocks.values()].filter((block) => block.sortGroup === sortGroup)
      .map(async (block) => [block.rowKey, await measure(block.element())] as const));
    if (version !== measureVersion) return;
    rects.clear();
    for (const [key, rect] of measured) if (rect) rects.set(key, rect);
  };
  const holdRow = async (rowKey: string, top: number | undefined) => {
    const scroller = await measure(scrollRef());
    const rowTop = top ?? (await measure(blocks.get(rowKey)?.element()))?.y;
    heldRowRef.current = scroller && rowTop !== undefined ? { key: rowKey, offset: rowTop - scroller.y } : null;
  };
  const rowIndex = (key: string) => rowModel().rowIndexByKey.get(key) ?? -1;
  const siblings = (sortGroup: string) => [...blocks.values()]
    .filter((block) => block.sortGroup === sortGroup && rects.has(block.rowKey))
    .sort((left, right) => rowIndex(left.rowKey) - rowIndex(right.rowKey));
  effect(() => {
    rowModel();
    const drag = untracked(blockDrag);
    if (drag) void measureBlocks(drag.source.sortGroup);
  });
  const sortableBlock = (rowKey: string): SidebarBlockSortable => ({
    get isDragging() { return blockDrag()?.source.rowKey === rowKey; },
    get isSorting() { return blockDrag() !== null; },
    get translate() {
      const drag = blockDrag();
      if (!drag) return undefined;
      if (drag.source.rowKey === rowKey) return { x: 0, y: drag.offset };
      const at = rowIndex(rowKey);
      const from = rowIndex(drag.source.rowKey);
      const over = rowIndex(drag.overKey);
      const height = drag.start?.height ?? 0;
      return { x: 0, y: at > from && at <= over ? -height : at < from && at >= over ? height : 0 };
    },
    register: (source) => {
      blocks.set(source.rowKey, source);
      return () => { if (blocks.get(source.rowKey) === source) blocks.delete(source.rowKey); };
    },
    start: (source) => {
      if (blockDrag()) return false;
      blockDrag.set({ source, start: null, offset: 0, overKey: source.rowKey });
      void Promise.all([measure(source.element()), holdRow(source.rowKey, undefined)]).then(([rect]) => {
        const current = blockDrag();
        if (current?.source !== source) return;
        blockDrag.set({ ...current, start: rect });
        props.actions.onBlockDragChange?.(source.type);
        void measureBlocks(source.sortGroup);
      });
      return true;
    },
    move: (source, offsetY) => {
      const current = blockDrag();
      if (current?.source !== source) return;
      const center = current.start ? current.start.y + offsetY + current.start.height / 2 : null;
      const over = center === null ? undefined : siblings(source.sortGroup).find(({ rowKey }) => {
        const rect = rects.get(rowKey);
        return rect !== undefined && center >= rect.y && center < rect.y + rect.height;
      });
      blockDrag.set({ ...current, offset: offsetY, overKey: over?.rowKey ?? current.overKey });
    },
    step: (source, direction) => {
      const current = blockDrag();
      if (current?.source !== source) return;
      const ordered = siblings(source.sortGroup);
      const index = ordered.findIndex(({ rowKey }) => rowKey === current.overKey);
      const next = ordered[Math.max(0, Math.min(ordered.length - 1, index + direction))];
      if (!next) return;
      const target = rects.get(next.rowKey);
      blockDrag.set({ ...current, overKey: next.rowKey, offset: target && current.start ? target.y - current.start.y : current.offset });
    },
    finish: (source, commit) => {
      const current = blockDrag();
      if (current?.source !== source) return;
      blockDrag.set(null);
      measureVersion += 1;
      const moved = commit && current.overKey !== source.rowKey;
      void holdRow(source.rowKey, current.start ? current.start.y + (moved ? current.offset : 0) : undefined)
        .then(() => props.actions.onBlockDragChange?.(null));
      if (moved) dropBlock(source, current.overKey);
    },
  });
  const dropBlock = (source: SidebarBlockDragSource, overKey: string) => {
    if (!sortable()) return;
    const model = rowModel();
    const index = model.rowIndexByKey.get(overKey);
    const target = index === undefined ? undefined : model.rows[index];
    if (!target) return;
    if (source.type === "section") {
      const id = sectionIdOfRow(target);
      if (source.sectionId && id && !props.model.editingSection && props.model.savedSectionIds?.has(id)) props.actions.moveSection?.(source.sectionId, id);
      return;
    }
    if (target.kind !== "project-header") return;
    const targetId = target.section.project.id;
    const group = sortGroups().get(targetId) ?? PROJECTS;
    if (source.sortGroup !== group) return;
    if (group !== PROJECTS) {
      props.actions.moveSectionProject?.(group.slice("section:".length), source.id, targetId);
      return;
    }
    const sections = props.model.sectionsForRender;
    const from = sections.findIndex(({ project }) => project.id === source.id);
    const to = sections.findIndex(({ project }) => project.id === targetId);
    if (from >= 0 && to >= 0 && props.view.projectSortOrder === "manual") props.actions.reorderProjects(from, to);
  };
  const sessionRowOf = (sessionId: string, ownerKey: string | null) => rowModel().rows.find((row): row is Row<"session"> =>
    row.kind === "session" && row.node.session.id === sessionId && (ownerKey === null || row.ownerKey === ownerKey));
  const dropSession = (sessionId: string, claimed: { folderId: string; scopeKey: string }, ownerKey: string) => {
    const model = rowModel();
    const row = sessionRowOf(sessionId, ownerKey);
    if (!row || row.archived || !row.ownerKey) return;
    const target = model.folderDropTargets.find((entry) => entry.enabled && entry.scopeKey === claimed.scopeKey && entry.folderId === claimed.folderId);
    const authority = model.folderAuthorityByOwner.get(row.ownerKey);
    if (target && row.ownerKey === target.ownerKey && authority?.complete && authority.scopeKeys.includes(target.scopeKey)
      && !authority.incompleteScopeKeys?.includes(target.scopeKey)) {
      props.actions.dropSessionIntoFolder?.({ source: { key: row.key, id: sessionId, kind: "session" }, target, rowModel: model });
    }
  };
  cleanup(() => props.actions.onBlockDragChange?.(null));
  const labelOf = (project: Project) => props.model.projectLabel?.(project, props.view.homeDirectory) ?? (project.label?.trim() || project.normalizedPath);
  const descriptionOf = (path: string) => props.model.projectDescription?.(path, props.view.homeDirectory) ?? path;
  const selectProject = (id: string | null, close = true) => {
    if (id) props.actions.setActiveProjectIdOnly(id);
    if (close && props.view.mobileVariant) props.actions.setSessionSwitcherOpen(false);
  };
  const deleteFolder = ({ scopeKey, folderId }: Pick<DeleteFolder, "scopeKey" | "folderId">) => {
    props.actions.deleteFolder?.(scopeKey, folderId);
    props.actions.removeFolderFromSections?.(folderId);
  };
  const archiveAll = async (project: string, groups: Group[]) => {
    const actions = props.actions;
    if (!actions.archiveTargets || !actions.archiveSessions || !actions.archiveOutcome) return;
    const targets = await actions.archiveTargets(groups);
    if (targets === null) { toast.error(t("sessions.sidebar.session.archive.error")); return; }
    if (!targets.length) { toast.info(t("sessions.sidebar.project.archiveAll.nothing")); return; }
    if (!await confirm.confirm({ title: t("sessions.sidebar.project.archiveAll.title", { project }),
      message: t(targets.length === 1 ? "sessions.sidebar.project.archiveAll.descriptionSingle" : "sessions.sidebar.project.archiveAll.descriptionPlural", { count: targets.length }),
      action: t("sessions.sidebar.bulkActions.archive") })) return;
    const { failedIds } = await actions.archiveSessions(targets.flatMap(({ id, descendantIds }) => [id, ...descendantIds]));
    const { archived, failed } = actions.archiveOutcome(targets, failedIds);
    if (archived > 0) toast.success(t(archived === 1 ? "sessions.sidebar.bulkActions.archivedSingle" : "sessions.sidebar.bulkActions.archivedPlural", { count: archived }));
    if (failed > 0) toast.error(t(failed === 1 ? "sessions.sidebar.bulkActions.failedArchiveSingle" : "sessions.sidebar.bulkActions.failedArchivePlural", { count: failed }));
  };
  const id = (suffix: string) => props.testID ? `${props.testID}-${suffix}` : undefined;
  const renderSession = (row: () => Row<"session">, groupProps: SessionProjectListProps["model"]["groupProps"]): JSX.Element => (
    <View onFocusIn={() => focus.set(row().key)} onFocusOut={() => { if (focus() === row().key) focus.set(null); }}>
      <SessionTreeItem {...groupProps} node={row().node} depth={row().depth} ownsWork={row().ownsWork} groupDirectory={row().groupDirectory}
        projectId={row().projectId} ownerProjectId={row().ownerProjectId} folderOwnerKey={row().ownerKey} selectionScopeKey={row().selectionScopeKey}
        archivedBucket={row().archived} renderContext={row().renderContext} detailed={row().detailed} repeat={row().repeat} rowKey={row().key} dragKey={row().key}
        secondaryMeta={row().secondaryMeta} underMachine={row().underMachine} renderChildren={false} editingId={props.model.state.editingId} openSidebarMenuKey={props.model.state.openSidebarMenuKey}
        setOpenSidebarMenuKey={props.model.state.setOpenSidebarMenuKey} renderExtras={props.model.sessionExtras?.(row())}
      />
    </View>
  );

  // Let each mounted session read the current group props without subscribing
  // its outer row to unrelated writes to the collection model.
  const liveGroupProps = () => {
    const live = untracked(() => ({ ...props.model.groupProps }));
    for (const name of Object.keys(live)) {
      Object.defineProperty(live, name, { configurable: true, enumerable: true, get: () => Reflect.get(props.model.groupProps, name) });
    }
    return live;
  };
  const indicator = (nodes: Row<"caption">["collapsedNodes"]) => nodes?.length ? <CollapsedSessionActivityIndicator nodes={nodes} /> : null;
  const renderListRow = (item: () => SessionSidebarRow) => {
    const key = computed(() => item().key);
    return () => {
      key();
      const initial = untracked(item);
      if (initial.kind === "session") {
        const session = () => {
          const row = item();
          return row.kind === "session" && row.key === initial.key ? row : initial;
        };
        return renderSession(session, liveGroupProps());
      }
      if (initial.kind === "page") {
        const page = computed(() => props.model.pages?.get(initial.pageId));
        return () => {
          const descriptor = page();
          return descriptor ? <SidebarPageRow page={descriptor} /> : null;
        };
      }
      if (initial.kind === "project-header") return projectHeader(liveRow(item, "project-header", initial));
      if (initial.kind === "group-header") return groupHeader(liveRow(item, "group-header", initial));
      if (initial.kind === "folder-header") return folderHeader(liveRow(item, "folder-header", initial));
      if (initial.kind === "draft") return draftRow(liveRow(item, "draft", initial));
      if (initial.kind === "activity-header") return activityHeader(liveRow(item, "activity-header", initial));
      if (initial.kind === "caption") return captionRow(liveRow(item, "caption", initial));
      if (initial.kind === "search-result") return searchResult(liveRow(item, "search-result", initial));
      if (initial.kind === "search-show-more") return searchShowMore(liveRow(item, "search-show-more", initial));
      if (initial.kind === "search-more") return searchMore(liveRow(item, "search-more", initial));
      if (initial.kind === "remote-session") return remoteSession(liveRow(item, "remote-session", initial));
      if (initial.kind === "run") return runRow(liveRow(item, "run", initial));
      if (initial.kind === "show-control") return showControl(liveRow(item, "show-control", initial));
      if (initial.kind === "status") return statusRow(liveRow(item, "status", initial));
      return () => renderRow(item());
    };
  };
  const draftRow = (row: () => Row<"draft">): JSX.Element => {
    const actions = () => sessionDraftRowActions(row().draft, () => undefined);
    return <SessionDraftRow draft={row().draft} depth={row().depth} detailed={row().detailed} mixed={row().mixed} alwaysShowActions={props.view.alwaysShowActions}
      mobileVariant={props.view.mobileVariant} setSessionSwitcherOpen={props.actions.setSessionSwitcherOpen}
      selected={openDraftId() === row().draft.id && !chatCovered()} onOpen={() => actions().open()} onDiscard={() => actions().discard()} />;
  };
  const projectHeader = (row: () => Row<"project-header">, preview = false): JSX.Element => {
    const { key } = untracked(row);
    const project = computed(() => row().section.project);
    const projectId = computed(() => project().id);
    const path = computed(() => project().normalizedPath);
    const label = computed(() => labelOf(project()));
    const collapsed = computed(() => row().collapsed);
    const sortGroup = computed(() => sortGroups().get(projectId()) ?? PROJECTS);
    const registered = computed(() => !traitsOf(path()).foreignDisk);
    const isRepo = computed(() => Boolean(props.model.projectRepoStatus.get(projectId())));
    const pickerOptions = memo(() => props.model.singleProjectMode
      ? (props.model.orderedPickerProjects ?? props.model.projectSections.map((section) => section.project)).map((item) => ({
        id: item.id, projectLabel: labelOf(item), projectDescription: descriptionOf(item.normalizedPath), projectIcon: item.icon,
        projectColor: item.color, projectIconImage: item.iconImage, projectIconBackground: item.iconBackground,
      }))
      : undefined, samePickerOptions);
    const drag = preview ? undefined : sortableBlock(key);
    const newSession = (lead: boolean) => {
      selectProject(projectId());
      const target: NonNullable<Parameters<typeof props.actions.openNewSessionDraft>[0]> = {
        selectedProjectId: projectId(),
        directoryOverride: path(),
      };
      if (lead) target.lead = true;
      props.actions.openNewSessionDraft(target);
    };
    const newLead = () => newSession(true);
    const newWorktree = () => {
      selectProject(projectId(), false);
      props.actions.openNewWorktreeDialog({ id: projectId(), path: path() });
    };
    const newFolder = () => {
      if (!props.actions.createFolder) return;
      if (collapsed()) props.actions.toggleProject(projectId());
      const folder = props.actions.createFolder(path(), t("sessions.sidebar.folders.newFolderTitle"));
      props.model.groupProps.startFolderRename(path(), folder);
    };
    const openFolder = () => {
      void props.actions.revealProjectFolder?.(path()).catch(() => toast.error(t("sidebarFilesTree.toast.revealFailed")));
    };
    const manageWorktrees = () => props.actions.openWorktreesPage(projectId());
    const manageSpaces = () => props.actions.openSpacesPage?.(projectId());
    const openSourceBoard = () => props.actions.openProjectOnBoard?.(projectId());
    const edit = () => props.actions.openProjectEditDialog(projectId());
    const close = () => props.actions.removeProject(projectId());
    return <SortableProjectItem id={projectId()} sortGroup={sortGroup()} sortable={drag}
      disabled={!sortable() || row().underMachine || (sortGroup() === PROJECTS && (!registered() || props.view.projectSortOrder !== "manual"))}
      projectLabel={label()} projectDescription={descriptionOf(path())} projectDirectory={path()} underMachine={row().underMachine}
      projectIcon={project().icon} projectColor={project().color} projectIconImage={project().iconImage} projectIconBackground={project().iconBackground}
      isCollapsed={collapsed()} isRepo={isRepo()} hideDirectoryControls={props.view.hideDirectoryControls}
      mobileVariant={props.view.mobileVariant} alwaysShowActions={props.view.alwaysShowActions}
      statusIndicator={collapsed() ? (props.actions.renderProjectStatusIndicator?.(projectId(), row().section.groups) ?? indicator(row().collapsedNodes)) : null}
      openSidebarMenuKey={props.model.state.openSidebarMenuKey} setOpenSidebarMenuKey={props.model.state.setOpenSidebarMenuKey}
      projectPickerOptions={pickerOptions()}
      onProjectSelect={props.model.singleProjectMode ? props.actions.setSingleProjectId : undefined}
      onToggle={() => { if (!props.model.singleProjectMode) props.actions.toggleProject(projectId()); }}
      onNewSession={() => newSession(false)} onNewLead={props.view.isVSCode ? undefined : newLead}
      onNewWorktreeSession={newWorktree}
      onManageWorktrees={registered() ? manageWorktrees : undefined}
      onManageSpaces={registered() && !props.view.isVSCode && props.actions.openSpacesPage ? manageSpaces : undefined}
      onOpenSourceBoard={registered() && props.actions.openProjectOnBoard ? openSourceBoard : undefined}
      onNewFolder={newFolder} fileManager={props.actions.fileManager}
      onOpenFolder={registered() && path() && props.actions.revealProjectFolder ? openFolder : undefined}
      onRenameStart={registered() ? edit : undefined} onArchiveAll={() => void archiveAll(label(), row().section.groups)}
      onClose={registered() ? close : undefined} showCreateButtons
    />;
  };
  const groupHeader = (row: () => Row<"group-header">): JSX.Element => {
    const isWork = computed(() => props.model.isWorktreeWork?.(row().group) === true);
    const workRow = computed(() => props.model.worktreeWorkRow ?? WorktreeWorkRow);
    const groupProps = liveGroupProps();
    return () => {
      if (!isWork()) return <SessionGroupSection {...groupProps} {...props.actions.group} group={row().group} groupKey={row().groupKey} projectId={row().projectId}
        isEmpty={row().empty} visibleSessionCount={props.model.state.visibleSessionCountByGroup.get(row().groupKey)} editingId={props.model.state.editingId}
        openSidebarMenuKey={props.model.state.openSidebarMenuKey} setOpenSidebarMenuKey={props.model.state.setOpenSidebarMenuKey} renderBody={false}
      />;
      const WorkRow = workRow();
      return <WorkRow testID={id(untracked(row).key)}
        group={row().group} groupKey={row().groupKey} projectId={row().projectId} depth={row().depth} detailed={row().detailed} mixed={row().mixed}
        inPinnedZone={props.model.isPinnedZoneRow?.(row().key) ?? false} collapsed={row().collapsed} empty={row().empty} underMachine={row().underMachine} alwaysShowActions={props.view.alwaysShowActions}
        mobileVariant={props.view.mobileVariant} onToggle={props.actions.group.onToggleCollapsedGroup} setSessionSwitcherOpen={props.actions.setSessionSwitcherOpen}
      />;
    };
  };
  const folderHeader = (row: () => Row<"folder-header">): JSX.Element => {
    const rename = () => props.model.groupProps.folderRename;
    const renaming = computed(() => rename()?.folderId === row().folder.id && rename()?.scopeKey === row().scopeKey);
    const project = computed(() => row().mixed ? props.model.projectSections.find((section) => section.project.id === row().projectId)?.project : undefined);
    const projectLabel = () => {
      const owner = project();
      return owner ? labelOf(owner) : undefined;
    };
    const directory = () => row().scopeDirectory ?? row().group.directory;
    const remove = () => {
      const { archived, deleteSessions, scopeKey, folder, subFolderCount, memberCount } = row();
      if (archived) props.actions.deleteArchivedSessions?.(deleteSessions);
      else if (!props.actions.confirmFolderDeletion) deleteFolder({ scopeKey, folderId: folder.id });
      else folderDelete.set({ scopeKey, folderId: folder.id, folderName: folder.name, subFolderCount, sessionCount: memberCount });
    };
    const saveRename = () => {
      const name = rename()?.draft.trim();
      if (name) props.actions.renameFolder?.(row().scopeKey, row().folder.id, name);
      props.model.groupProps.clearFolderRename();
    };
    const newSession = () => {
      const { projectId, folder, group } = row();
      selectProject(projectId);
      props.actions.openNewSessionDraft({ selectedProjectId: projectId, directoryOverride: directory(), targetFolderId: folder.id, target: group.draftTarget });
    };
    return <DroppableFolderWrapper folderId={row().folder.id} scopeKey={row().scopeKey} ownerKey={row().ownerKey} disabled={!row().dropEnabled}>
      {(droppableRef: (node: ViewRef | null) => void, dropTarget: boolean) => <SessionSidebarFolderItem
        activityNodes={row().activityNodes} folder={row().folder} displayName={row().displayName} sessions={row().nodes} memberCount={row().memberCount} depth={row().depth}
        projectLabel={projectLabel()} canExpand={!row().empty} isCollapsed={row().collapsed} onToggle={() => props.actions.toggleFolder?.(row().folder.id)}
        onRename={(name: string) => props.actions.renameFolder?.(row().scopeKey, row().folder.id, name)} onDelete={remove}
        renderBody={false} groupDirectory={directory()} projectId={row().projectId} mobileVariant={props.view.mobileVariant}
        alwaysShowActions={props.view.alwaysShowActions} isRenaming={renaming()} renameDraft={renaming() ? rename()?.draft : undefined}
        onRenameDraftChange={props.model.groupProps.setFolderRenameDraft} onRenameSave={saveRename}
        onRenameCancel={props.model.groupProps.clearFolderRename} droppableRef={droppableRef} isDropTarget={dropTarget}
        onNewSession={newSession} archivedBucket={row().archived}
      />}
    </DroppableFolderWrapper>;
  };
  const sticky = (child: JSX.Element) => <View class={props.view.mobileVariant ? "bg-background" : "bg-oc-shell"}>{child}</View>;
  const sortableSection = (row: () => SessionSidebarRow, label: () => string, header: () => JSX.Element, preview: boolean): JSX.Element => {
    const savedId = computed(() => {
      const sectionId = sectionIdOfRow(row());
      return sectionId !== null && props.model.savedSectionIds?.has(sectionId) ? sectionId : null;
    });
    const { key } = untracked(row);
    return () => {
      const sectionId = savedId();
      if (sectionId === null) return header();
      return <SortableSidebarSection sectionId={sectionId} rowKey={key} disabled={!sortable() || props.model.editingSection === true}
        label={t("sessions.sidebar.sections.handle", { name: label() })} sortable={preview ? undefined : sortableBlock(key)}
      >{header()}</SortableSidebarSection>;
    };
  };
  const activityHeader = (row: () => Row<"activity-header">, preview = false): JSX.Element => {
    const label = () => {
      const { label: named, activityKey } = row();
      return named ?? (isBuiltinActivityKey(activityKey) ? t(ACTIVITY_TITLE_KEY[activityKey]) : "");
    };
    const newChat = () => {
      if (props.view.mobileVariant) props.actions.setSessionSwitcherOpen(false);
      props.actions.openNewSessionDraft({ selectedProjectId: props.actions.defaultChatProjectId, directoryOverride: null });
    };
    return sortableSection(row, label, () => sticky(
      <SessionSidebarActivityHeader activityKey={row().activityKey} label={row().label} preview={row().preview === true}
        loading={row().loading === true} collapsed={row().collapsed} alwaysShowActions={props.view.alwaysShowActions}
        statusIndicator={row().collapsed ? indicator(row().collapsedNodes) : null} onToggle={() => props.actions.toggleActivity?.(row())} onNewChat={newChat}
      />,
    ), preview);
  };
  const captionRow = (row: () => Row<"caption">, preview = false): JSX.Element => {
    const { key, computer } = untracked(row);
    if (computer) return <SessionSidebarComputerHeading testID={id(key)} nodeId={computer.nodeId} label={row().label}
      collapsed={row().collapsed} alwaysShowActions={props.view.alwaysShowActions} statusIndicator={row().collapsed ? indicator(row().collapsedNodes) : null}
      onToggle={() => props.actions.toggleCaption?.(row())} />;
    return sortableSection(row, () => row().label ?? t("sessions.sidebar.activity.projectsTitle"), () => (
      <SessionSidebarCaption label={row().label} preview={row().preview === true}
        collapsed={row().collapsed} alwaysShowActions={props.view.alwaysShowActions} addsProjects={row().caption === "projects"}
        statusIndicator={row().collapsed ? indicator(row().collapsedNodes) : null} onToggle={() => props.actions.toggleCaption?.(row())}
        requestDirectoryDialog={props.actions.openProjectPicker} />
    ), preview);
  };
  const searchResult = (row: () => Row<"search-result">): JSX.Element => {
    const extras = computed(() => props.model.searchRow?.(row().result));
    return <SidebarConversationRow openSession={extras()?.openSession} messageMatches={extras()?.messageMatches} formatAge={extras()?.formatAge}
      excerptSegments={extras()?.excerptSegments} result={row().result} context={row().context} search={props.model.search} />;
  };
  const searchShowMore = (row: () => Row<"search-show-more">): JSX.Element =>
    <SidebarSearchShowMore section={row().section} hidden={row().hidden} onShow={(section) => props.model.search?.showMore(section)} />;
  const searchMore = (row: () => Row<"search-more">): JSX.Element =>
    <SidebarSearchMore onLoadMore={() => props.model.search?.loadMore(row().section)} />;
  const remoteSession = (row: () => Row<"remote-session">): JSX.Element =>
    <RemoteSessionRowHost row={row()} renderSession={(session) => renderSession(session, liveGroupProps())} onOpened={() => { if (props.view.mobileVariant) props.actions.setSessionSwitcherOpen(false); }} />;
  const runRow = (row: () => Row<"run">): JSX.Element =>
    <RunSidebarRowHost run={row().run} depth={row().depth} laneNodes={row().laneNodes} blockingSessionIds={row().blockingSessionIds}
      detailed={row().detailed} mixed={row().renderContext === "timeline-mixed" || row().renderContext === "mixed-compact"} projectId={row().projectId}
      projectLabel={row().projectLabel} expansionKey={row().expansionKey} expanded={row().expanded} alwaysShowActions={props.view.alwaysShowActions}
      toggleParent={props.model.groupProps.toggleParent} />;
  const showControl = (row: () => Row<"show-control">): JSX.Element => {
    const { key } = untracked(row);
    const control = (kind: "more" | "fewer") => {
      const label = () => t(kind === "more" ? "sessions.sidebar.group.showMore" : "sessions.sidebar.group.showFewer");
      return <View role="button" focusable testID={id(`${key}-${kind}`)} accessibilityLabel={label()}
        onFocus={tracing("sidebar") ? () => trace("sidebar", "focus", `${key}-${kind}`) : undefined}
        class="group flex-row items-center gap-1.5 rounded-md py-0.5 text-[12px] leading-[15px] text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        onPress={() => props.actions.changeVisibleCount?.(row(), kind)}>
        <Text class="group-hover:underline">{label()}</Text>
        {kind === "more" ? <CollapsedSessionActivityIndicator nodes={row().hiddenNodes} /> : null}
      </View>;
    };
    return <View testID={id(key)} class="mt-0.5 flex-row items-center gap-1.5 pe-1.5" style={{ paddingStart: rowInset(row().depth, row().flat, row().detailed) }}>
      <If when={Boolean(row().more)}>{control("more")}</If>
      <If when={Boolean(row().more && row().fewer)}><Text accessible={false} class={`${MICRO} text-muted-foreground/50`}>·</Text></If>
      <If when={Boolean(row().fewer)}>{control("fewer")}</If>
    </View>;
  };
  const statusRow = (row: () => Row<"status">): JSX.Element => {
    const { key } = untracked(row);
    const state = () => row().status.state;
    const label = () => {
      const status = state();
      const failed = status === "load-failed" || status === "initialization-failed";
      return (failed ? props.model.failureText?.(row().status.directory) : null) || t(status === "trust-paused" ? "sessions.sidebar.group.empty.trustPaused"
        : status === "permission-denied" ? "sessions.sidebar.group.empty.permissionDenied" : status === "load-failed" ? "sessions.sidebar.group.empty.loadFailed"
          : status === "initialization-failed" ? "sessions.sidebar.group.empty.initializationFailed" : "sessions.sidebar.group.empty.loadingSessions");
    };
    const reviewTrust = () => {
      const { directory } = row().status;
      if (directory) props.actions.reviewTrust?.(directory);
    };
    return <View testID={id(key)} class={`py-1 ${MICRO} text-muted-foreground`} style={{ paddingStart: rowInset(row().depth, row().flat, row().detailed) }}>
      <View class="flex-row flex-wrap items-center gap-1.5">
        <If when={state() === "loading"}><Spinner class="size-3" /></If><Text>{label()}</Text>
        <If when={Boolean(row().status.canGrantAccess)}><Button testID={id(`${key}-grant`)} size="xs" variant="link" class="h-auto px-0" onPress={() => props.actions.grantAccess?.(row())} label={t("sessions.sidebar.group.empty.grantAccess")} /></If>
        <If when={state() === "trust-paused" && Boolean(row().status.directory)}><Button testID={id(`${key}-trust`)} size="xs" variant="link" class="h-auto px-0" onPress={reviewTrust} label={t("sessions.sidebar.group.empty.reviewTrust")} /></If>
        <If when={state() !== "loading" && state() !== "trust-paused"}><Button testID={id(`${key}-retry`)} size="xs" variant="link" class="h-auto px-0" onPress={() => props.actions.retryStatus?.(row())} label={t("sessions.sidebar.group.empty.retry")} /></If>
      </View>
    </View>;
  };
  const renderRow = (row: SessionSidebarRow, preview = false): JSX.Element => {
    const { model } = props;
    const rowId = id(row.key);
    switch (row.kind) {
      case "page": {
        const page = model.pages?.get(row.pageId);
        return page ? <SidebarPageRow page={page} /> : null;
      }
      case "activity-header": return activityHeader(() => row, preview);
      case "project-header": return projectHeader(() => row, preview);
      case "group-header": return groupHeader(() => row);
      case "folder-header": return folderHeader(() => row);
      case "session": return renderSession(() => row, model.groupProps);
      case "search-result": return searchResult(() => row);
      case "search-archived-caption": return sticky(<SidebarSearchArchivedCaption />);
      case "search-show-more": return searchShowMore(() => row);
      case "search-more": return searchMore(() => row);
      case "remote-session": return remoteSession(() => row);
      case "draft": return draftRow(() => row);
      case "run": return runRow(() => row);
      case "date-header": return <SessionSidebarDateHeading day={row.day} inset={rowInset(0, false, row.detailed)} className="pt-1.5 pb-0.5" />;
      case "caption": return captionRow(() => row, preview);
      case "show-control": return showControl(() => row);
      case "status": return statusRow(() => row);
      case "empty": {
        if (row.emptyKind === "sidebar") return model.emptyState ?? null;
        if (row.emptyKind === "search") return model.searchEmptyState ?? null;
        const text = t(row.emptyKind === "section" ? "sessions.sidebar.sections.empty" : row.emptyKind === "section-loading" ? "sessions.sidebar.group.empty.loadingSessions"
          : row.emptyKind === "section-failed" ? "sessions.sidebar.group.empty.loadFailed" : "sessions.sidebar.group.empty.noArchivedSessions");
        return <Text testID={rowId} class={`py-1 text-start ${MICRO} text-muted-foreground`} style={{ paddingStart: rowInset(row.depth) }}>{text}</Text>;
      }
    }
  };
  const renderOutgoingHeader = (row: SessionSidebarRow) => {
    if (row.key !== zoneHeaders.activeKey()) return null;
    const key = zoneHeaders.outgoing();
    if (key === null) return null;
    const previous = untracked(() => {
      const model = rowModel();
      const index = model.rowIndexByKey.get(key);
      return index === undefined ? null : model.rows[index];
    });
    return previous
      ? <OutgoingZoneHeader headerKey={key} onFinish={zoneHeaders.finishFade}>{renderRow(previous, true)}</OutgoingZoneHeader>
      : null;
  };
  if (tracing("sidebar")) {
    effect(() => {
      const model = rowModel();
      trace("sidebar", "scroller-rows", { rows: model.rows.length, sticky: model.stickyHeaders.length });
    });
  }
  const dragPreview = () => {
    const drag = blockDrag();
    if (!drag?.start) return null;
    const model = rowModel();
    const row = model.rows[model.rowIndexByKey.get(drag.source.rowKey) ?? -1];
    return row ? (
      <Overlay style={{ top: drag.start.y + drag.offset, left: drag.start.x, width: drag.start.width, height: drag.start.height, pointerEvents: "none" }}>
        <RowDragPreview copy={renderRow(row, true)} />
      </Overlay>
    ) : null;
  };
  const confirmFolderDelete = () => {
    const request = folderDelete();
    if (!request) return;
    deleteFolder(request);
    folderDelete.set(null);
  };
  // Keep the scroller and its keyed list mounted while the row model changes.
  return (
    <View testID={props.testID} class="relative min-h-0 flex-1" accessibilityState={{ busy: props.model.pendingRemoval === true }}
      onLayout={tracing("sidebar") ? ({ bounds }) => trace("sidebar", "scroller-layout", bounds) : undefined}>
      <ScrollableOverlay testID={id("scroll")} ref={scrollRef.set} useScrollShadow hideTopScrollShadow scrollShadowSize={40}
        onScroll={tracing("sidebar") ? (event) => trace("sidebar", "scroll", event) : undefined}
        scrollShadowSurfaceClass={props.view.mobileVariant ? "from-background" : "from-oc-shell"} outerClass="min-h-0 flex-1" class="pb-1 ps-2.5 pe-2"
      >
        <SessionFolderOwnersProvider ownerKeys={folderOwners()}>
          <SessionFolderDndScope scopeKey={PROJECTS} hasFolders={rowModel().folderDropTargets.length > 0} onSessionDroppedOnFolder={dropSession}
            renderDragPreview={({ sessionId, ownerKey }) => {
              const row = sessionRowOf(sessionId, ownerKey);
              return row ? <RowDragPreview copy={renderRow(row, true)} /> : null;
            }}
          >
            <SessionSidebarRows testID={tracing("sidebar") ? "sidebar-rows" : undefined} model={rowModel()} scrollElement={scrollRef()} pinnedRowIndexes={pinnedRows()} renderRow={renderListRow}
              stickyHeaderIndices={zoneHeaders.stickyHeaderIndices()} renderHeaderFade={renderOutgoingHeader}
              onFirstVisibleIndexChange={firstVisible.set} onVisibleSessionRow={props.actions.onVisibleSessionRow} heldRowRef={heldRowRef} scrollRequest={scrollRequest()} sectionSpacingAfter={sectionSpacingAfter} projectDivider={!props.view.isVSCode} />
          </SessionFolderDndScope>
        </SessionFolderOwnersProvider>
      </ScrollableOverlay>
      {dragPreview()}
      <FolderDeleteConfirmDialog value={folderDelete()} setValue={folderDelete.set} onConfirm={confirmFolderDelete} />
      {confirm.dialog}
    </View>
  );
}
