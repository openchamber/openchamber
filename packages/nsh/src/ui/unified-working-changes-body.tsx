import { computed, effect, keymap, signal, Text, untracked, View } from "nsh";
import type { JSX, ScrollEvent, ScrollRef, ViewRef } from "nsh";
import type { ComponentProps, RefObject } from "react";
import type { ChangesGroupConfig } from "@/components/views/git/ChangesPanel";
import type { UnifiedWorkingChangesBody as ReactWorkingChangesBody } from "@/components/views/git/UnifiedWorkingChangesBody";
import { entryOf, revertFileQuestion } from "@/components/views/git/workingChangeGroups";
import type { WorkingChangesGroup } from "@/components/views/git/workingChangeGroups";
import { sectionEntryKey, workingEntryKey } from "@/components/views/git/workingEntry";
import type { WorkingEntry } from "@/components/views/git/workingEntry";
import { STAGED_ORIGIN, WORKING_ORIGIN } from "@/components/views/git/workingCommentOrigins";
import type { DiffData } from "@/components/views/diffView/types";
import type { GitStatus } from "@/lib/api/types";
import type { ProjectRepository } from "@/lib/projectRepositories";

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
  changesTree?: Parameters<typeof ChangesPanel>[0]["changesTree"];
  orderTreeFiles?: (files: StatusFile[]) => StatusFile[];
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
const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px]";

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
  const id = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const confirmation = useConfirmDialog({ cancel: t("dialog.common.actions.cancel") }, id("confirm"));
  const isReviewed = (entry: WorkingEntry) => props.isReviewed?.(entry) ?? false;
  const staged = (group: WorkingChangesGroup) => group.statsScope === "staged";
  const visibleGroups = computed(() => props.groups.flatMap((group) => {
    const rows = props.unreviewedOnly ? group.entries.filter((file) => !isReviewed(entryOf(group, file.path))) : group.entries;
    const entries = props.isWide ? props.orderTreeFiles?.(rows) ?? rows : rows;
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
    for (const [repository, files] of paths) await props.onRevertAll(repository, Array.from(files));
  };
  const requestRevertAll = async () => {
    const paths = revertPaths();
    const count = Array.from(paths.values()).reduce((size, entries) => size + entries.size, 0);
    if (!count) return;
    const active = props.repositories?.active;
    const message = active
      ? t(count === 1 ? "gitView.repositories.revertAllInDescriptionSingle" : "gitView.repositories.revertAllInDescriptionPlural", { count, name: active.label })
      : t(count === 1 ? "gitView.changes.revertAllDescriptionSingle" : "gitView.changes.revertAllDescriptionPlural", { count });
    if (await confirmation.confirm({ title: t("gitView.changes.revertAllDialogTitle"), message, action: t("gitView.changes.revertAll"), destructive: true })) {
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
    if (!request || !props.visible) return;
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
  const mark = (entry: WorkingEntry, diff: DiffData | null) => {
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
      root?.focus();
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
  const renderRepository = (row: ProjectRepository, index: number, groups: WorkingChangesGroup[]) => {
    const unstaged = props.groups.find((group) => group.repository === row.directory && !staged(group) && group.entries.length > 0);
    const shown = new Set(groups.flatMap((group) => group.entries.map((entry) => entry.path)));
    return (
      <RepositoryRow
        testID={id(`repo-${index}`)} repository={row} shownCount={shown.size}
        expanded={!collapsedRepositories().has(row.directory)} follows={index > 0}
        onToggle={() => collapsedRepositories.update((before) => toggle(before, row.directory))}
        onActivate={props.repositories?.onActivate ?? noop}
        onStageAll={unstaged ? () => unstaged.onActionAll(unstaged.entries.map((entry) => entry.path)) : undefined}
      />
    );
  };
  const renderGroup = (group: WorkingChangesGroup, nested: boolean) => {
    const closed = collapsedGroups().has(group.id);
    return (
      <View class={`select-none flex-row items-center gap-1.5 ${nested ? "h-7 ps-5 pe-2.5" : "h-8 px-2.5"}`}>
        <StageActionButton symbol={group.actionSymbol} label={group.actionAllLabel} tooltip={group.actionAllLabel} onClick={() => group.onActionAll(group.entries.map((file) => file.path))} />
        <View testID={id(`${group.id}-group`)} role="button" accessibilityLabel={group.title} accessibilityState={{ expanded: !closed }}
          class="min-w-0 flex-row items-center gap-1.5 rounded px-1 py-0.5 hover:bg-interactive-hover focus-visible:bg-interactive-hover"
          onPress={() => collapsedGroups.update((before) => toggle(before, group.id))}>
          <Text class={nested ? `${MICRO} font-medium text-muted-foreground` : "text-[13.5px] leading-[20px] font-semibold text-foreground"}>{group.title}</Text>
          <Text class={`${MICRO} tabular-nums text-muted-foreground`}>{new NumberFormat().format(group.entries.length)}</Text>
          <Icon name={closed ? "arrow-right-s" : "arrow-down-s"} class="size-3.5 text-muted-foreground" />
        </View>
      </View>
    );
  };
  const renderRow = (group: WorkingChangesGroup, file: StatusFile, near: boolean) => {
    const entry = entryOf(group, file.path);
    const key = workingEntryKey(entry);
    const expanded = props.expandedKeys.has(key);
    return (
      <Each of={[key]}>{() => <WorkingChangeRow testID={id(key)} groupId={group.id} staged={staged(group)}
        file={toWorkingFileEntry(file, group.statsScope, props.diffStatsOf(group.repository))}
        directory={group.repository} commentLabel={commentLabel(group, file.path)}
        visible={expanded && props.visible} layout={props.getLayoutForFile(file.path)} wrapLines={props.diffWrapLines}
        hideWhitespace={props.diffHideWhitespace} isExpanded={expanded} awaitsLineCounts={props.linesOwed?.has(group.repository) ?? false}
        isOpeningInEditor={editorOpening(group, file.path)} contentRevision={props.contentRevisionOf(group.repository, file.path)}
        isReviewed={isReviewed(entry)} actionSymbol={group.actionSymbol} actionLabel={group.getActionLabel(file.path)}
        showRevert={group.showRevertActions !== false} isReverting={group.reverting?.paths.has(file.path) ?? false}
        registerSectionRef={(path: string, node: ViewRef | null) => register(sectionEntryKey(group.id, path), node)}
        observeRow={props.observeRow ?? (ownObserver() ? observeRows() : undefined)} initiallyNear={near} actions={rowActions} {...props.entryActions?.(entry)}
      />}</Each>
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
  const renderWideEntry = (group: WorkingChangesGroup, file: StatusFile) => {
    const entry = entryOf(group, file.path);
    const reverting = group.reverting?.paths.has(file.path) ?? false;
    const act = props.repositories?.onAction;
    return (
      <Each of={[workingEntryKey(entry)]}>{() => <MultiFileDiffEntry testID={id("wide-entry")} visible={props.visible} directory={group.repository}
        file={toWorkingFileEntry(file, group.statsScope, props.diffStatsOf(group.repository))}
        layout={props.getLayoutForFile(file.path)} wrapLines={props.diffWrapLines} hideWhitespace={props.diffHideWhitespace}
        isSelected={false} isExpanded isMounted={(props.settledWide ?? props.isWide) && !props.linesOwed?.has(group.repository)} singleFile
        onSelect={noop} onExpandedChange={noop} registerSectionRef={noop} showOpenInEditorAction
        isOpeningInEditor={editorOpening(group, file.path)}
        onOpenInEditor={(path: string, data: DiffData | null) => props.onOpenInEditor(group.repository, path, data, staged(group))}
        staged={staged(group)} commentOrigin={staged(group) ? STAGED_ORIGIN : WORKING_ORIGIN} commentLabel={commentLabel(group, file.path)}
        hunkActionsEnabled onHunkAction={act ? (_path: string, action: Parameters<RepositoryListing["onAction"]>[1]) => act(group.repository, action) : undefined}
        contentRevision={props.contentRevisionOf(group.repository, file.path)} isReviewed={isReviewed(entry)}
        onToggleReviewed={(_path: string, data: DiffData | null) => mark(entry, data)}
        {...props.entryActions?.(entry)}
        trailingAction={(
          <StageActionButton symbol={group.actionSymbol} label={group.getActionLabel(file.path)}
            tooltip={t(group.actionSymbol === "+" ? "contextTooltips.git.stageFile" : "contextTooltips.git.unstageFile")}
            onClick={() => group.onActionFile(file.path)} />
        )}
        extraFileActions={group.showRevertActions !== false ? (
          <Tooltip side="top" content={<Text>{t("gitView.changes.revertFileConfirm")}</Text>}>
            <Button testID={id("wide-revert")} size="icon" variant="ghost" disabled={reverting} class="size-6 shrink-0 rounded text-muted-foreground hover:bg-interactive-hover hover:text-status-error"
              accessibilityLabel={t("gitView.changes.revertFileAria", { path: file.path })} onPress={() => void requestRevertFile(group, file.path)}>
              {reverting ? <Spinner class="size-3.5" /> : <Icon name="arrow-go-back" class="size-3.5" />}
            </Button>
          </Tooltip>
        ) : null}
      />}</Each>
    );
  };
  const allReviewed = () => props.unreviewedOnly && visibleGroups().length === 0;
  const reviewedNote = (listed = false) => (
    <View testID={id("all-reviewed")} class={listed ? "px-6 py-6" : "flex-1 items-center justify-center px-6"}>
      <Text class={`${META} text-center text-muted-foreground`}>{t("diffView.reviewed.allReviewed")}</Text>
    </View>
  );
  const renderWide = () => {
    const listing = props.repositories;
    const selection = resolvedSelection();
    const groups = visibleGroups();
    const activeGroup = selection ? groups.find((group) => group.repository === selection.repository && group.section === selection.section) : undefined;
    const activeFile = activeGroup?.entries.find((file) => file.path === selection?.path);
    const before = new Map<string, ChangesPanelExtraRow[]>();
    let after: ChangesPanelExtraRow[] = [];
    if (listing) {
      blocks().forEach((block, index) => {
        if (block.row) after.push({ key: `repository:${block.repository}`, node: renderRepository(block.row, index, block.groups) });
        const first = block.groups[0];
        if (first) {
          before.set(first.id, after);
          after = [];
        }
      });
      after.push({ key: "repositories-end", node: <RepositoryListEnd listing={listing} testID={id("repositories-end")} /> });
    }
    const sidebarGroups = groups.map((group) => ({
      ...group,
      onViewDiff: (path: string) => props.onSelectEntry(entryOf(group, path)),
      review: { isReviewed: (path: string) => isReviewed(entryOf(group, path)), onToggle: (path: string) => mark(entryOf(group, path), null) },
    }));
    return (
      <View testID={id("wide")} class="min-h-0 flex-1 flex-row overflow-hidden" accessibilityState={{ busy: props.hasPendingIndexMutation }}>
        <GitSidebarColumn>
          <View class="min-h-0 flex-1 overflow-hidden ps-1.5 pt-1">
            <ChangesPanel
              testID={id("sidebar")} groups={sidebarGroups} hiddenGroups={new Set(groups.filter((group) => collapsedRepositories().has(group.repository)).map((group) => group.id))}
              rowsBefore={listing ? before : undefined} rowsAfter={listing ? after : undefined}
              revertIn={listing ? listing.active : undefined} diffStats={props.diffStatsOf(props.activeRepository ?? props.scopeDirectory)}
              revertingPaths={emptySet} isRevertingAll={isRevertingAll()}
              onRevertAll={props.unreviewedOnly ? undefined : () => revertAll()}
              onRevertDirectory={(paths: string[], group: ChangesGroupConfig) => props.onRevertDirectory(group.repository ?? props.scopeDirectory, paths)}
              memoryKey={`changes:${props.runtimeKey ?? ""}:${props.scopeDirectory}`} memoryReady
              selectedKey={selection ? workingEntryKey(selection) : null} alwaysTree nestedInRepositories={Boolean(listing)}
              headerBackgroundClassName="bg-oc-panel-card" scrollSurface="var(--background)" changesTree={props.changesTree}
            />
          </View>
          <View class="shrink-0 border-t border-edge-muted bg-oc-panel-card px-3">{props.commitSlot}</View>
        </GitSidebarColumn>
        <View class="min-w-0 flex-1 flex-col overflow-hidden bg-oc-panel-card">
          {activeGroup && activeFile ? <ScrollableOverlay outerClass="flex-1 min-h-0" disableHorizontal>{renderWideEntry(activeGroup, activeFile)}</ScrollableOverlay> : allReviewed() ? reviewedNote() : null}
        </View>
      </View>
    );
  };
  const renderNarrow = () => {
    const listing = props.repositories;
    const groups = visibleGroups();
    const stagedRepositories = new Set(groups.filter(staged).map((group) => group.repository));
    const noHeader = (group: WorkingChangesGroup) => Boolean(listing) && !staged(group) && !stagedRepositories.has(group.repository);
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
    return (
      <View testID={id("narrow")} class="min-h-0 flex-1 flex-col overflow-hidden" accessibilityState={{ busy: props.hasPendingIndexMutation }}>
        {allReviewed() && !listing ? reviewedNote() : (
          <ScrollableOverlay testID={id("scroll")} ref={scroller.set} outerClass="min-h-0 flex-1" class="pb-3" disableHorizontal onScroll={onScroll}>
            <View onLayout={onContentLayout}>
              <View class="h-1" accessibilityElementsHidden />
              {blocks().map((block, index) => (
                <View>
                  {block.row ? <View class="px-2.5">{renderRepository(block.row, index, block.groups)}</View> : null}
                  {collapsedRepositories().has(block.repository) ? null : block.groups.map((group) => (
                    <View class="mb-1">
                      {noHeader(group) ? null : renderGroup(group, Boolean(block.row))}
                      {hidden(group) ? null : group.entries.slice(0, Math.max(0, limit - shown)).map((file) => {
                        shown += 1;
                        return renderRow(group, file, shown <= 40);
                      })}
                    </View>
                  ))}
                </View>
              ))}
              {listing && allReviewed() ? reviewedNote(true) : null}
              {listing ? <View class="px-2.5"><RepositoryListEnd listing={listing} testID={id("repositories-end")} /></View> : null}
              {renderRevertAll()}
            </View>
          </ScrollableOverlay>
        )}
        <View class="shrink-0 border-t border-edge-muted bg-oc-panel-card px-4">{props.commitSlot}</View>
      </View>
    );
  };
  return () => {
    const listing = props.repositories;
    if (props.groups.every((group) => group.entries.length === 0)) {
      if (!listing) return <View testID={props.testID} class="min-h-0 flex-1 flex-col overflow-hidden px-4 pb-4">{props.emptySlot}</View>;
      return (
        <ScrollableOverlay frameTestID={props.testID} outerClass="min-h-0 flex-1" class="px-4 pb-4" disableHorizontal>
          <View class="mx-auto w-full max-w-md pt-1">
            {blocks().map((block, index) => block.row ? renderRepository(block.row, index, block.groups) : null)}
            {props.emptySlot}
            <RepositoryListEnd listing={listing} testID={id("repositories-end")} />
          </View>
        </ScrollableOverlay>
      );
    }
    return (
      <>
        {confirmation.dialog}
        <View testID={props.testID} ref={(ref) => { root = ref; }} focusable
          class="relative min-h-0 flex-1 flex-col overflow-hidden">
          {props.find ? <GitDiffFindBar {...props.find} visible={props.visible} /> : null}
          {props.isWide ? renderWide() : renderNarrow()}
        </View>
      </>
    );
  };
}
