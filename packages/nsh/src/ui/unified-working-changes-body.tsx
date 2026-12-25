import { computed, effect, keymap, signal, Text, untracked, View } from "nsh";
import type { JSX, ScrollEvent, ScrollRef, ViewRef } from "nsh";
import type { ComponentProps, RefObject } from "react";
import type { ChangesGroupConfig } from "@/components/views/git/ChangesPanel";
import type { UnifiedWorkingChangesBody as ReactWorkingChangesBody } from "@/components/views/git/UnifiedWorkingChangesBody";
import { changesTreeFileOrder } from "@/components/views/git/changesTree";
import { entryOf, revertFileQuestion } from "@/components/views/git/workingChangeGroups";
import type { WorkingChangesGroup } from "@/components/views/git/workingChangeGroups";
import { sectionEntryKey, workingEntryKey } from "@/components/views/git/workingEntry";
import type { WorkingEntry } from "@/components/views/git/workingEntry";
import { STAGED_ORIGIN, WORKING_ORIGIN } from "@/components/views/git/workingCommentOrigins";
import type { DiffData } from "@/components/views/diffView/types";
import type { GitStatus } from "@/lib/api/types";
import type { ProjectRepository } from "@/lib/projectRepositories";
import { captureRuntimeInstance } from "@/lib/runtime-switch";

import { focusedField } from "../host/focus";
import { t, translate } from "../lib/i18n";
import { useIntersectionRows } from "../ported/hooks/useIntersectionRows";
import { useReadingAnchor } from "../ported/hooks/useReadingAnchor";
import type { ReadingAnchorScroller } from "../ported/hooks/useReadingAnchor";
import { useHook } from "../state/hooks/use-hook";
import { NumberFormat } from "../lib/i18n/intl";
import { Button } from "./button";
import { ChangesPanel } from "./changes-panel";
import type { ChangesPanelExtraRow } from "./changes-panel";
import { useConfirmDialog } from "./confirm-dialog";
import { isFindRevealFor, toWorkingFileEntry } from "./diff-data";
import { dialogOpen } from "./dialog/open-dialogs";
import { GitDiffFindBar } from "./git-diff-find-bar";
import { GitSidebarColumn } from "./git-sidebar-column";
import { Icon } from "./icon";
import { liveProps, whileShown } from "./live-props";
import { MultiFileDiffEntry } from "./multi-file-diff-entry";
import type { MultiFileDiffEntryProps } from "./multi-file-diff-entry";
import { RepositoryListEnd, RepositoryRow } from "./repository-rows";
import type { RepositoryListing } from "./repository-rows";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Spinner } from "./spinner";
import { Tooltip } from "./tooltip";
import { StageActionButton, WorkingChangeRow } from "./working-change-row";
import type { WorkingRowActions } from "./working-change-row";

type StatusFile = GitStatus["files"][number];
type FileActions = Partial<Pick<MultiFileDiffEntryProps, "registerViewerRef" | "onFindWordRequest" | "onFullContextChange" | "findReveal" | "cachedDiff" | "readLocalDiff" | "applyHunk" | "nestedRepository" | "wholeFileComment">>;
type FocusResult = { nonce: number } & (
  { kind: "found"; entry: WorkingEntry } | { kind: "read"; directory: string } | { kind: "expired" }
);

export type UnifiedWorkingChangesBodyProps = Omit<ComponentProps<typeof ReactWorkingChangesBody>, "commitSlot" | "emptySlot" | "repositories"> & {
  commitSlot: JSX.Element;
  emptySlot: JSX.Element;
  repositories: RepositoryListing | null;
  runtimeKey?: string;
  focusResult?: FocusResult;
  isReviewed?: (entry: WorkingEntry) => boolean;
  onToggleReviewed?: (entry: WorkingEntry, diff: DiffData | null) => void;
  entryActions?: (entry: WorkingEntry) => FileActions;
  linesOwed?: ReadonlySet<string>;
  rowLimit?: number;
  settledWide?: boolean;
  observeRow?: (node: ViewRef, onNear: (near: boolean) => void) => () => void;
  attachReadingAnchor?: (node: ScrollRef) => (() => void) | void;
  find?: Parameters<typeof GitDiffFindBar>[0];
  findRequest?: { entry: WorkingEntry; nonce: number; mounted: boolean };
  bindFileStepping?: (stepping: WorkingFileStepping) => () => void;
  testID?: string;
};

export type WorkingFileStepping = {
  next: () => boolean | void;
  previous: () => boolean | void;
  reviewNext: () => boolean | void;
};

type Block = { repository: string; row: ProjectRepository | null; groups: WorkingChangesGroup[] };
const emptySet: ReadonlySet<string> = new Set();
const noop = () => undefined;
const ROW_OVERSCAN_PX = 400;
const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

function remove(set: ReadonlySet<string>, key: string) {
  if (!set.has(key)) return set;
  const next = new Set(set);
  next.delete(key);
  return next;
}

function toggle(set: ReadonlySet<string>, key: string) {
  return set.has(key) ? remove(set, key) : new Set([...set, key]);
}

export function UnifiedWorkingChangesBody(props: UnifiedWorkingChangesBodyProps) {
  const collapsedGroups = signal<ReadonlySet<string>>(emptySet);
  const collapsedRepositories = signal<ReadonlySet<string>>(emptySet);
  const sections = new Map<string, ViewRef>();
  const scroller = signal<ScrollRef | null>(null);
  let root: ViewRef | null = null;
  let pending: string | null = null;
  let focusedRequest: UnifiedWorkingChangesBodyProps["focusRequest"] = null;
  let wantedRequest: UnifiedWorkingChangesBodyProps["focusRequest"] = null;
  let foundRequest: UnifiedWorkingChangesBodyProps["findRequest"];
  const id = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const confirmation = useConfirmDialog({ cancel: t("dialog.common.actions.cancel") }, id("confirm"));
  const isReviewed = (entry: WorkingEntry) => props.isReviewed?.(entry) ?? false;
  const staged = (group: WorkingChangesGroup) => group.statsScope === "staged";
  const visibleGroups = computed(() => props.groups.flatMap((group) => {
    const rows = props.unreviewedOnly ? group.entries.filter((file) => !isReviewed(entryOf(group, file.path))) : group.entries;
    const entries = props.isWide ? changesTreeFileOrder(rows) : rows;
    return entries.length ? [{ ...group, entries }] : [];
  }));
  const blocks = computed<Block[]>(() => {
    const groups = visibleGroups();
    const byDirectory = new Map<string, Block>();
    for (const group of groups) {
      const block = byDirectory.get(group.repository) ?? { repository: group.repository, row: null, groups: [] };
      block.groups.push(group);
      byDirectory.set(group.repository, block);
    }
    const listing = props.repositories;
    return listing
      ? listing.shown.map((row: ProjectRepository) => ({ repository: row.directory, row, groups: byDirectory.get(row.directory)?.groups ?? [] }))
      : Array.from(byDirectory.values());
  });
  const resolvedSelection = computed(() => {
    const selection = props.selectedEntry;
    const shown = visibleGroups();
    if (selection) {
      const belongs = (group: WorkingChangesGroup) => group.repository === selection.repository && group.entries.some((file) => file.path === selection.path);
      if (shown.some((group) => group.section === selection.section && belongs(group))) return selection;
      if (props.unreviewedOnly && props.groups.some((group) => group.section === selection.section && belongs(group))) return null;
      const moved = shown.find(belongs);
      if (moved) return entryOf(moved, selection.path);
    }
    const first = shown.find((group) => group.repository === props.activeRepository) ?? shown[0];
    return first ? entryOf(first, first.entries[0].path) : null;
  });
  const revertGroups = () => props.repositories
    ? visibleGroups().filter((group) => group.repository === props.repositories?.active?.directory)
    : visibleGroups();
  const isRevertingAll = () => revertGroups().some((group) => group.reverting?.everything);
  const revertPaths = () => {
    const byDirectory = new Map<string, Set<string>>();
    for (const group of revertGroups()) {
      const paths = byDirectory.get(group.repository) ?? new Set<string>();
      for (const file of group.entries) paths.add(file.path);
      byDirectory.set(group.repository, paths);
    }
    return byDirectory;
  };
  const revertAll = async (paths = revertPaths()) => {
    const { onRevertAll } = props;
    const isCurrentVisit = captureRuntimeInstance();
    for (const [repository, files] of paths) {
      if (!isCurrentVisit()) return;
      await onRevertAll(repository, Array.from(files));
    }
  };
  const requestRevertAll = async () => {
    const paths = revertPaths();
    const count = Array.from(paths.values()).reduce((size, entries) => size + entries.size, 0);
    if (!count) return;
    const isCurrentVisit = captureRuntimeInstance();
    const active = props.repositories?.active;
    const message = active
      ? t(count === 1 ? "gitView.repositories.revertAllInDescriptionSingle" : "gitView.repositories.revertAllInDescriptionPlural", { count, name: active.label })
      : t(count === 1 ? "gitView.changes.revertAllDescriptionSingle" : "gitView.changes.revertAllDescriptionPlural", { count });
    if (await confirmation.confirm({ title: t("gitView.changes.revertAllDialogTitle"), message, action: t("gitView.changes.revertAll"), destructive: true }) && isCurrentVisit()) {
      await revertAll(paths);
    }
  };
  const requestRevertFile = async (group: WorkingChangesGroup, path: string) => {
    if (await confirmation.confirm({
      title: t("gitView.changes.revertFileDialogTitle"),
      message: revertFileQuestion(group, path, translate),
      action: t("gitView.changes.revertFileConfirm"), destructive: true,
    })) group.onRevertFile(path);
  };
  const register = (key: string, ref: ViewRef | null) => {
    if (!ref) {
      sections.delete(key);
      return;
    }
    sections.set(key, ref);
    if (pending !== key) return;
    pending = null;
    ref.reveal({ animated: false });
  };
  const scrollListeners = new Set<() => void>();
  const layoutListeners = new Set<() => void>();
  const rowsRoot: RefObject<ViewRef | null> = { current: null };
  const positions = new Map<string, { key: string; top: number; height: number }>();
  let scrollTop = 0;
  let maxScrollTop = Number.POSITIVE_INFINITY;
  const listen = (listeners: Set<() => void>, listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };
  const onScroll = (event: ScrollEvent) => {
    scrollTop = event.offset.y;
    maxScrollTop = Math.max(0, event.contentSize.height - event.size.height);
    for (const listener of [...scrollListeners]) listener();
  };
  const onContentLayout = () => {
    for (const listener of [...layoutListeners]) listener();
  };
  const measureSections = async (node: ScrollRef) => {
    const frame = await node.measure().catch(() => null);
    if (!frame) return;
    const offset = scrollTop;
    const measured = await Promise.all([...sections].map(async ([key, ref]) => {
      const box = await ref.measure().catch(() => null);
      return box ? { key, top: box.pagePosition.y - frame.pagePosition.y + offset, height: box.bounds.size.height } : null;
    }));
    positions.clear();
    for (const entry of measured) if (entry) positions.set(entry.key, entry);
  };
  const subscribeRowLayout = (invalidate: () => void) => {
    const stopScroll = listen(scrollListeners, invalidate);
    const stopLayout = listen(layoutListeners, invalidate);
    return () => {
      stopScroll();
      stopLayout();
    };
  };
  effect(() => { rowsRoot.current = scroller(); });
  const ownObserver = () => !props.observeRow && !props.isWide && scroller() !== null;
  const observeRows = useHook(() => useIntersectionRows(rowsRoot, ownObserver(), ROW_OVERSCAN_PX, subscribeRowLayout));
  const anchorScroller = computed((): ReadingAnchorScroller | null => {
    const node = scroller();
    if (!node || props.isWide || props.attachReadingAnchor) return null;
    return {
      entries: () => [...positions.values()].sort((left, right) => left.top - right.top),
      entry: (key) => positions.get(key) ?? null,
      scrollTop: () => scrollTop,
      scrollTo: (top) => {
        const next = Math.min(Math.max(0, top), maxScrollTop);
        node.scrollTo({ y: next, animated: false });
        scrollTop = next;
        return next;
      },
      onScroll: (capture) => listen(scrollListeners, capture),
      onContentLayout: (restore) => listen(layoutListeners, () => { void measureSections(node).then(restore); }),
    };
  });
  useHook(() => useReadingAnchor(anchorScroller()));
  const reveal = (entry: WorkingEntry, select: boolean, revealHeader = true) => {
    const group = props.groups.find((item) => item.repository === entry.repository && item.section === entry.section);
    if (!group) return;
    collapsedGroups.update((before) => remove(before, group.id));
    collapsedRepositories.update((before) => remove(before, entry.repository));
    const key = workingEntryKey(entry);
    props.onToggleExpandedKey(key, true);
    if (select) {
      if (props.unreviewedOnly && isReviewed(entry)) props.onChangeUnreviewedOnly?.(false);
      props.onSelectEntry(entry);
      if (props.isWide || !revealHeader) return;
      pending = key;
      const section = sections.get(key);
      if (section) {
        pending = null;
        section.reveal({ animated: false });
      }
    } else {
      props.onRevealEntry(entry);
    }
  };
  effect(() => {
    const request = props.focusRequest;
    const result = props.focusResult;
    if (!request || !result || result.nonce !== request.nonce || focusedRequest === request) return;
    untracked(() => {
      if (result.kind === "read") {
        if (wantedRequest !== request) props.onWantRepository(result.directory);
        wantedRequest = request;
        return;
      }
      focusedRequest = request;
      if (result.kind === "found") reveal(result.entry, true);
      else props.onFocusRequestExpired();
    });
  });
  effect(() => {
    const request = props.findRequest;
    if (!request || !props.visible || foundRequest === request) return;
    foundRequest = request;
    untracked(() => {
      const { repository, section, path } = request.entry;
      const group = props.groups.find((candidate) => candidate.repository === repository && candidate.section === section);
      const file = group?.entries.find((candidate) => isFindRevealFor(candidate.path, path));
      if (group && file) reveal(entryOf(group, file.path), true, !request.mounted);
    });
  });
  effect(() => {
    const node = scroller();
    const attach = props.attachReadingAnchor;
    if (!props.isWide && node && attach) return attach(node) ?? undefined;
  });
  const stepEntries = () => visibleGroups().flatMap((group) => group.entries.map((file) => entryOf(group, file.path)));
  const step = (delta: number) => {
    const entries = stepEntries();
    const current = props.isWide ? resolvedSelection() : props.selectedEntry;
    const index = current ? entries.findIndex((entry) => workingEntryKey(entry) === workingEntryKey(current)) : -1;
    const next = entries[index === -1 ? (delta > 0 ? 0 : entries.length - 1) : index + delta];
    if (next) reveal(next, true);
  };
  const mark = (entry: WorkingEntry, diff: DiffData | null, fromTree = false) => {
    const toggleReviewed = props.onToggleReviewed;
    if (!toggleReviewed) return;
    const wasReviewed = isReviewed(entry);
    const entries = stepEntries();
    const index = entries.findIndex((candidate) => workingEntryKey(candidate) === workingEntryKey(entry));
    toggleReviewed(entry, diff);
    if (wasReviewed) return;
    props.onToggleExpandedKey(workingEntryKey(entry), false);
    const next = entries.find((candidate, position) => position > index && !isReviewed(candidate));
    if (index >= 0 && next) {
      if (!fromTree) root?.focus();
      reveal(next, true);
    }
  };
  const reviewCurrent = () => {
    const entry = props.isWide ? resolvedSelection() : props.selectedEntry;
    if (!entry || isReviewed(entry)) return false;
    mark(entry, null);
  };
  effect(() => {
    if (!props.visible) return;
    const bind = props.bindFileStepping;
    const unlessEditing = (run: () => boolean | void) => () => (focusedField() || dialogOpen() ? false : run());
    if (bind) return bind({ next: unlessEditing(() => step(1)), previous: unlessEditing(() => step(-1)), reviewNext: unlessEditing(reviewCurrent) });
    return keymap.bind({
      "alt+down": () => { if (!dialogOpen()) step(1); },
      "alt+up": () => { if (!dialogOpen()) step(-1); },
      "alt+shift+down": () => { if (!dialogOpen()) reviewCurrent(); },
    }, { when: "notEditing" });
  });
  const groupOf = (id: string) => props.groups.find((group) => group.id === id);
  const rowActions: WorkingRowActions = {
    setExpanded: (groupId: string, path: string, expanded: boolean) => {
      const group = groupOf(groupId);
      if (!group) return;
      const entry = entryOf(group, path);
      props.onToggleExpandedKey(workingEntryKey(entry), expanded);
      if (expanded) props.onSelectEntry(entry);
    },
    openInEditor: (groupId: string, path: string, diff: DiffData | null) => {
      const group = groupOf(groupId);
      if (group) props.onOpenInEditor(group.repository, path, diff, staged(group));
    },
    toggleReviewed: (groupId: string, path: string, diff: DiffData | null) => {
      const group = groupOf(groupId);
      if (group) mark(entryOf(group, path), diff);
    },
    applyFileAction: (groupId: string, path: string) => groupOf(groupId)?.onActionFile(path),
    revertFile: (groupId: string, path: string) => {
      const group = groupOf(groupId);
      if (group) void requestRevertFile(group, path);
    },
    hunkAction: (groupId: string, action: Parameters<RepositoryListing["onAction"]>[1]) => {
      const group = groupOf(groupId);
      if (group) props.repositories?.onAction(group.repository, action);
    },
  };
  const commentLabel = (group: WorkingChangesGroup, path: string) => group.repository.startsWith(`${props.projectRoot}/`)
    ? `${group.repository.slice(props.projectRoot.length + 1)}/${path}`
    : undefined;
  const editorOpening = (group: WorkingChangesGroup, path: string) => props.openingEditor?.repository === group.repository && props.openingEditor.path === path;
  const renderRepository = (row: () => ProjectRepository, index: () => number, groups: () => WorkingChangesGroup[]) => {
    const unstaged = computed(() => props.groups.find((group) => group.repository === row().directory && !staged(group) && group.entries.length > 0));
    const shownCount = () => new Set(groups().flatMap((group) => group.entries.map((entry) => entry.path))).size;
    return (
      <RepositoryRow
        testID={id(`repo-${index()}`)} repository={row()} shownCount={shownCount()}
        expanded={!collapsedRepositories().has(row().directory)} follows={index() > 0}
        onToggle={() => collapsedRepositories.update((before) => toggle(before, row().directory))}
        onActivate={(directory: string) => props.repositories?.onActivate(directory)}
        onStageAll={unstaged() ? () => {
          const group = unstaged();
          group?.onActionAll(group.entries.map((entry) => entry.path));
        } : undefined}
      />
    );
  };
  const renderGroup = (group: () => WorkingChangesGroup, nested: () => boolean) => {
    const groupId = untracked(group).id;
    const closed = () => collapsedGroups().has(groupId);
    return (
      <View class={`select-none flex-row items-center gap-1.5 ${nested() ? "h-7 ps-5 pe-2.5" : "h-8 px-2.5"}`}>
        <StageActionButton symbol={group().actionSymbol} label={group().actionAllLabel} tooltip={group().actionAllLabel} onClick={() => group().onActionAll(group().entries.map((file) => file.path))} />
        <View testID={id(`${groupId}-group`)} role="button" accessibilityLabel={group().title} accessibilityState={{ expanded: !closed() }}
          class="min-w-0 flex-row items-center gap-1.5 rounded px-1 py-0.5 hover:bg-interactive-hover focus-visible:bg-interactive-hover"
          onPress={() => collapsedGroups.update((before) => toggle(before, groupId))}>
          <Text class={nested() ? `${MICRO} font-medium text-muted-foreground` : "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold text-foreground"}>{group().title}</Text>
          <Text class={`${MICRO} tabular-nums text-muted-foreground`}>{new NumberFormat().format(group().entries.length)}</Text>
          <Icon name={closed() ? "arrow-right-s" : "arrow-down-s"} class="size-3.5 text-muted-foreground" />
        </View>
      </View>
    );
  };
  const shownFile = (group: () => WorkingChangesGroup, file: () => StatusFile) => computed(
    () => toWorkingFileEntry(file(), group().statsScope, props.diffStatsOf(group().repository)),
    { equals: (before, next) => JSON.stringify(before) === JSON.stringify(next) },
  );
  const renderRow = (group: () => WorkingChangesGroup, file: () => StatusFile, near: boolean) => {
    const entry = untracked(() => entryOf(group(), file().path));
    const { id: groupId, repository } = untracked(group);
    const { path } = entry;
    const key = workingEntryKey(entry);
    const expanded = () => props.expandedKeys.has(key);
    const fileEntry = shownFile(group, file);
    return (
      <WorkingChangeRow testID={id(key)} groupId={groupId} staged={staged(group())}
        file={fileEntry()}
        directory={repository} commentLabel={commentLabel(group(), path)}
        visible={expanded() && props.visible} layout={props.getLayoutForFile(path)} wrapLines={props.diffWrapLines}
        hideWhitespace={props.diffHideWhitespace} isExpanded={expanded()} awaitsLineCounts={props.linesOwed?.has(repository) ?? false}
        isOpeningInEditor={editorOpening(group(), path)} contentRevision={props.contentRevisionOf(repository, path)}
        isReviewed={isReviewed(entry)} actionSymbol={group().actionSymbol} actionLabel={group().getActionLabel(path)}
        showRevert={group().showRevertActions !== false} isReverting={group().reverting?.paths.has(path) ?? false}
        registerSectionRef={(_path: string, node: ViewRef | null) => register(sectionEntryKey(groupId, path), node)}
        observeRow={props.observeRow ?? (ownObserver() ? observeRows() : undefined)} initiallyNear={near} actions={rowActions}
        {...liveProps<FileActions>(() => props.entryActions?.(entry) ?? {})}
      />
    );
  };
  const renderRevertAll = () => {
    if (props.unreviewedOnly || !revertGroups().some((group) => group.showRevertActions !== false && group.entries.length)) return null;
    const active = props.repositories?.active;
    const busy = isRevertingAll();
    return (
      <View class="items-end px-3 pt-2 pb-1">
        <Button testID={id("revert-all")} variant="ghost" size="xs" disabled={busy} onPress={() => void requestRevertAll()} class="max-w-full gap-1.5 px-1.5 text-status-error hover:bg-status-error-background hover:text-status-error">
          {busy ? <Spinner class="size-3.5" /> : <Icon name="arrow-go-back" class="size-3.5" />}
          <Text class="min-w-0 truncate">{active ? t("gitView.repositories.revertAllIn", { name: active.label }) : t("gitView.changes.revertAll")}</Text>
        </Button>
      </View>
    );
  };
  const renderWideEntry = (group: () => WorkingChangesGroup, file: () => StatusFile) => {
    const entry = untracked(() => entryOf(group(), file().path));
    const { repository } = untracked(group);
    const { path } = entry;
    const reverting = () => group().reverting?.paths.has(path) ?? false;
    const fileEntry = shownFile(group, file);
    const revert = () => (
      <Tooltip side="top" content={<Text>{t("gitView.changes.revertFileConfirm")}</Text>}>
        <Button testID={id("wide-revert")} size="icon" variant="ghost" disabled={reverting()} class="size-6 shrink-0 rounded text-muted-foreground hover:bg-interactive-hover hover:text-status-error"
          accessibilityLabel={t("gitView.changes.revertFileAria", { path })} onPress={() => void requestRevertFile(group(), path)}>
          {reverting() ? <Spinner class="size-3.5" /> : <Icon name="arrow-go-back" class="size-3.5" />}
        </Button>
      </Tooltip>
    );
    return (
      <MultiFileDiffEntry testID={id("wide-entry")} visible={props.visible} directory={repository}
        file={fileEntry()}
        layout={props.getLayoutForFile(path)} wrapLines={props.diffWrapLines} hideWhitespace={props.diffHideWhitespace}
        isSelected={false} isExpanded isMounted={(props.settledWide ?? props.isWide) && !props.linesOwed?.has(repository)} singleFile
        onSelect={noop} onExpandedChange={noop} registerSectionRef={noop} showOpenInEditorAction
        isOpeningInEditor={editorOpening(group(), path)}
        onOpenInEditor={(_path: string, data: DiffData | null) => props.onOpenInEditor(repository, path, data, staged(group()))}
        staged={staged(group())} commentOrigin={staged(group()) ? STAGED_ORIGIN : WORKING_ORIGIN} commentLabel={commentLabel(group(), path)}
        hunkActionsEnabled onHunkAction={props.repositories ? (_path: string, action: Parameters<RepositoryListing["onAction"]>[1]) => props.repositories?.onAction(repository, action) : undefined}
        contentRevision={props.contentRevisionOf(repository, path)} isReviewed={isReviewed(entry)}
        onToggleReviewed={(_path: string, data: DiffData | null) => mark(entry, data)}
        {...liveProps<FileActions>(() => props.entryActions?.(entry) ?? {})}
        trailingAction={(
          <StageActionButton symbol={group().actionSymbol} label={group().getActionLabel(path)}
            tooltip={t(group().actionSymbol === "+" ? "contextTooltips.git.stageFile" : "contextTooltips.git.unstageFile")}
            onClick={() => group().onActionFile(path)} />
        )}
        extraFileActions={group().showRevertActions !== false ? revert() : null}
      />
    );
  };
  const allReviewed = computed(() => props.unreviewedOnly && visibleGroups().length === 0);
  const hasListing = computed(() => Boolean(props.repositories));
  const reviewedNote = (listed = false) => (
    <View testID={id("all-reviewed")} class={listed ? "px-6 py-6" : "flex-1 items-center justify-center px-6"}>
      <Text class={`${META} text-center text-muted-foreground`}>{t("diffView.reviewed.allReviewed")}</Text>
    </View>
  );
  const wideGroups = computed<ChangesGroupConfig[]>(() => visibleGroups().map((group) => ({
    ...group,
    onViewDiff: (path: string) => props.onSelectEntry(entryOf(group, path)),
    review: { isReviewed: (path: string) => isReviewed(entryOf(group, path)), onToggle: (path: string) => mark(entryOf(group, path), null, true) },
  })));
  const wideRepositoryRows = computed(() => {
    const listing = props.repositories;
    if (!listing) return undefined;
    const before = new Map<string, ChangesPanelExtraRow[]>();
    let after: ChangesPanelExtraRow[] = [];
    blocks().forEach((block, index) => {
      const { row } = block;
      if (row) after.push({ key: `repository:${block.repository}`, node: renderRepository(() => row, () => index, () => block.groups) });
      const first = block.groups[0];
      if (first) {
        before.set(first.id, after);
        after = [];
      }
    });
    after.push({ key: "repositories-end", node: <RepositoryListEnd listing={listing} testID={id("repositories-end")} /> });
    return { before, after };
  });
  const wideShown = computed(() => {
    const selection = resolvedSelection();
    const group = selection ? visibleGroups().find((item) => item.repository === selection.repository && item.section === selection.section) : undefined;
    const file = group?.entries.find((item) => item.path === selection?.path);
    return group && file ? { group, file } : null;
  });
  const wideKey = computed(() => {
    const shown = wideShown();
    return shown ? workingEntryKey(entryOf(shown.group, shown.file.path)) : null;
  });
  const wideEntry = () => {
    const shown = wideKey() === null ? null : untracked(wideShown);
    if (!shown) return allReviewed() ? reviewedNote() : null;
    const current = whileShown(shown, wideShown);
    return <ScrollableOverlay outerClass="flex-1 min-h-0" disableHorizontal>{renderWideEntry(() => current().group, () => current().file)}</ScrollableOverlay>;
  };
  const renderWide = () => (
    <View testID={id("wide")} class="min-h-0 flex-1 flex-row overflow-hidden" accessibilityState={{ busy: props.hasPendingIndexMutation }}>
      <GitSidebarColumn>
        <View class="min-h-0 flex-1 overflow-hidden ps-1.5 pt-1">
          <ChangesPanel
            testID={id("sidebar")} groups={wideGroups()} hiddenGroups={new Set(visibleGroups().filter((group) => collapsedRepositories().has(group.repository)).map((group) => group.id))}
            rowsBefore={wideRepositoryRows()?.before} rowsAfter={wideRepositoryRows()?.after}
            revertIn={props.repositories?.active} diffStats={props.diffStatsOf(props.activeRepository ?? props.scopeDirectory)}
            revertingPaths={emptySet} isRevertingAll={isRevertingAll()}
            onRevertAll={props.unreviewedOnly ? undefined : () => revertAll()}
            onRevertDirectory={(paths: string[], group: ChangesGroupConfig) => props.onRevertDirectory(group.repository ?? props.scopeDirectory, paths)}
            memoryKey={`changes:${props.runtimeKey ?? ""}:${props.scopeDirectory}`} memoryReady
            selectedKey={wideKey()} alwaysTree nestedInRepositories={hasListing()}
            headerBackgroundClassName="bg-background" scrollSurface="var(--background)"
          />
        </View>
        <View class="shrink-0 border-t border-edge-muted bg-background px-3">{props.commitSlot}</View>
      </GitSidebarColumn>
      <View class="min-w-0 flex-1 flex-col overflow-hidden bg-background">{wideEntry}</View>
    </View>
  );
  const narrowBlocks = computed(() => {
    const groups = visibleGroups();
    const listing = hasListing();
    const stagedRepositories = new Set(groups.filter(staged).map((group) => group.repository));
    const noHeader = (group: WorkingChangesGroup) => listing && !staged(group) && !stagedRepositories.has(group.repository);
    const hidden = (group: WorkingChangesGroup) => collapsedRepositories().has(group.repository) || (!noHeader(group) && collapsedGroups().has(group.id));
    let rowCount = 0;
    let minimum = 0;
    for (const group of groups) {
      if (hidden(group)) continue;
      for (const file of group.entries) {
        rowCount += 1;
        if (props.expandedKeys.has(workingEntryKey(entryOf(group, file.path)))) minimum = rowCount;
      }
    }
    const limit = Math.max(props.rowLimit ?? rowCount, minimum);
    let shown = 0;
    return blocks().map((block) => ({
      ...block,
      shownGroups: collapsedRepositories().has(block.repository) ? [] : block.groups.map((group) => ({
        group,
        hasHeader: !noHeader(group),
        files: hidden(group) ? [] : group.entries.slice(0, Math.max(0, limit - shown)).map((file) => {
          shown += 1;
          return { file, near: shown <= 40 };
        }),
      })),
    }));
  });
  const keepScroller = (node: ScrollRef) => {
    if (node !== untracked(scroller)) scrollTop = 0;
    scroller.set(node);
  };
  const renderNarrow = () => (
    <View testID={id("narrow")} class="min-h-0 flex-1 flex-col overflow-hidden" accessibilityState={{ busy: props.hasPendingIndexMutation }}>
      <If when={!allReviewed() || hasListing()} else={reviewedNote()}>
        <ScrollableOverlay testID={id("scroll")} ref={keepScroller} outerClass="min-h-0 flex-1" class="pb-3" disableHorizontal onScroll={onScroll}>
          <View onLayout={onContentLayout}>
            <View class="h-1" accessibilityElementsHidden />
            <Each of={narrowBlocks()} key={(block) => block.repository}>
              {(block, index) => (
                <View>
                  <If when={block().row}>
                    {(row) => <View class="px-2.5">{renderRepository(row, index, () => block().groups)}</View>}
                  </If>
                  <Each of={block().shownGroups} key={(item) => item.group.id}>
                    {(item) => (
                      <View class="mb-1">
                        <If when={item().hasHeader}>{renderGroup(() => item().group, () => block().row !== null)}</If>
                        <Each of={item().files} key={(row) => row.file.path}>
                          {(row) => renderRow(() => item().group, () => row().file, untracked(row).near)}
                        </Each>
                      </View>
                    )}
                  </Each>
                </View>
              )}
            </Each>
            <If when={hasListing() && allReviewed()}>{reviewedNote(true)}</If>
            <If when={props.repositories}>
              {(listing) => <View class="px-2.5"><RepositoryListEnd listing={listing()} testID={id("repositories-end")} /></View>}
            </If>
            {renderRevertAll}
          </View>
        </ScrollableOverlay>
      </If>
      <View class="shrink-0 border-t border-edge-muted bg-background px-4">{props.commitSlot}</View>
    </View>
  );
  const hasFind = computed(() => props.find !== undefined);
  const findBar = () => {
    const find = hasFind() ? untracked(() => props.find) : undefined;
    return find ? <GitDiffFindBar {...liveProps(whileShown(find, () => props.find))} visible={props.visible} /> : null;
  };
  const hasChanges = computed(() => props.groups.some((group) => group.entries.length > 0));
  const isWide = computed(() => props.isWide);
  return () => {
    if (!hasChanges()) {
      if (!hasListing()) return <View testID={props.testID} class="min-h-0 flex-1 flex-col overflow-hidden px-4 pb-4">{props.emptySlot}</View>;
      return (
        <ScrollableOverlay frameTestID={props.testID} outerClass="min-h-0 flex-1" class="px-4 pb-4" disableHorizontal>
          <View class="mx-auto w-full max-w-md pt-1">
            <Each of={blocks()} key={(block) => block.repository}>
              {(block, index) => <If when={block().row}>{(row) => renderRepository(row, index, () => block().groups)}</If>}
            </Each>
            {props.emptySlot}
            <If when={props.repositories}>{(listing) => <RepositoryListEnd listing={listing()} testID={id("repositories-end")} />}</If>
          </View>
        </ScrollableOverlay>
      );
    }
    return (
      <>
        {confirmation.dialog}
        <View testID={props.testID} ref={(ref) => { root = ref; }} focusable
          class="relative min-h-0 flex-1 flex-col overflow-hidden">
          {findBar}
          {isWide() ? renderWide() : renderNarrow()}
        </View>
      </>
    );
  };
}
