import { computed, effect, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { buildChangesTree, flattenChangesTree, TREE_INDENT_PX } from "@/components/views/git/changesTree";
import type { ChangesTreeDirectoryNode } from "@/components/views/git/changesTree";
import { revertFileQuestion } from "@/components/views/git/workingChangeGroups";
import type { GitStatus } from "@/lib/api/types";
import { useUIStore } from "@/stores/useUIStore";

import { t, translate } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { ChangeRow } from "./change-row";
import { ChangesGroupHeader } from "./changes-group-header";
import { ChangesTreeDirectoryRow, ChangesTreeFileRow } from "./changes-tree-rows";
import { cx } from "./class-names";
import { useConfirmDialog } from "./confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { FileTreePaneLine } from "./file-tree-row-parts";
import { createFileTreeSideways } from "./file-tree-sideways";
import { whileShown } from "./live-props";
import { rowTooltip } from "./row-tooltip";
import { ScrollableOverlay } from "./scrollable-overlay";
import type { FadeSurfaceClass } from "./scroll-shadow";
import { TooltipContent, TooltipView } from "./tooltip";

type ChangedFile = GitStatus["files"][number];

export interface ChangesGroupConfig {
  id: string;
  title: string;
  entries: GitStatus["files"];
  statsScope: "staged" | "working";
  actionSymbol: "+" | "-";
  actionAllLabel: string;
  getActionLabel: (path: string) => string;
  onActionFile: (path: string) => void;
  onActionAll: (paths: string[]) => void;
  onViewDiff: (path: string) => void;
  onRevertFile: (path: string) => void;
  showRevertActions?: boolean;
  accent?: boolean;
  repository?: string;
  reverting?: { paths: ReadonlySet<string>; everything: boolean };
  diffStats?: GitStatus["diffStats"];
  repositoryName?: string;
  review?: { isReviewed: (path: string) => boolean; onToggle: (path: string) => void };
}

export type ChangesPanelExtraRow = { key: string; node: JSX.Element };

export type ChangesPanelProps = {
  groups: ChangesGroupConfig[];
  hiddenGroups?: ReadonlySet<string>;
  rowsBefore?: ReadonlyMap<string, readonly ChangesPanelExtraRow[]>;
  rowsAfter?: readonly ChangesPanelExtraRow[];
  revertIn?: { directory: string; label: string } | null;
  diffStats: GitStatus["diffStats"];
  revertingPaths: ReadonlySet<string>;
  isRevertingAll?: boolean;
  headerBackgroundClassName?: string;
  scrollSurface?: FadeSurfaceClass;
  onVisiblePathsChange?: (paths: string[]) => void;
  onRevertAll?: (paths: string[]) => Promise<void> | void;
  onRevertDirectory?: (paths: string[], group: ChangesGroupConfig) => Promise<void> | void;
  memoryKey?: string | null;
  memoryReady?: boolean;
  selectedKey?: string | null;
  alwaysTree?: boolean;
  nestedInRepositories?: boolean;
  isMobile?: boolean;
  testID?: string;
};

const VISIBLE_PREFETCH_LIMIT = 30;
const ROW_PADDING_CLASSNAME = "ps-0 pe-2";

type PanelRow =
  | { type: "header"; key: string; groupIndex: number; first: boolean }
  | { type: "extra"; key: string; node: JSX.Element }
  | { type: "file"; key: string; groupIndex: number; file: ChangedFile; depth: number }
  | { type: "directory"; key: string; groupIndex: number; directory: ChangesTreeDirectoryNode; label: string; depth: number }
  | { type: "revert-all"; key: string };

type FileRow = Extract<PanelRow, { type: "file" }>;
type DirectoryRow = Extract<PanelRow, { type: "directory" }>;

const rowOfType = <T extends PanelRow["type"]>(row: PanelRow, type: T) => {
  const matches = (candidate: PanelRow): candidate is Extract<PanelRow, { type: T }> => candidate.type === type;
  return matches(row) ? row : null;
};

type PendingDirectoryRevert = { group: ChangesGroupConfig; path: string; paths: string[]; count: number };

const directoryKey = (groupId: string, path: string): string => `${groupId} ${path}`;

const toggled = (set: ReadonlySet<string>, key: string) => {
  const next = new Set(set);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
};

export function ChangesPanel(props: ChangesPanelProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const gitChangesViewMode = select(useUIStore, (state) => state.gitChangesViewMode);
  const isTreeView = () => props.alwaysTree === true || gitChangesViewMode() === "tree";
  const alwaysTree = () => props.alwaysTree === true;
  const nested = () => props.nestedInRepositories === true;
  const sideways = createFileTreeSideways();
  const inPane = (line: JSX.Element) => (untracked(alwaysTree) ? <FileTreePaneLine>{line}</FileTreePaneLine> : line);

  const visibleGroups = computed(() => props.groups.filter((group) => group.entries.length > 0));
  const collapsedGroups = signal<ReadonlySet<string>>(new Set());
  const collapsedDirectories = signal<ReadonlySet<string>>(new Set());
  const revertAllOpen = signal(false);
  const pendingDirectoryRevert = signal<PendingDirectoryRevert | null>(null);
  const { confirm, dialog } = useConfirmDialog({ cancel: t("dialog.common.actions.cancel") }, props.testID ? `${props.testID}-confirm` : undefined);

  effect(() => {
    const selectedKey = props.selectedKey ?? null;
    const groups = props.groups;
    untracked(() => {
      const selectedGroup = selectedKey ? groups.find((group) => selectedKey.startsWith(`${group.id}:`)) : undefined;
      if (!selectedKey || !selectedGroup) return;
      const groupId = selectedGroup.id;
      const path = selectedKey.slice(groupId.length + 1);
      if (collapsedGroups().has(groupId)) {
        const next = new Set(collapsedGroups());
        next.delete(groupId);
        collapsedGroups.set(next);
      }
      const hiding = [...collapsedDirectories()].filter((key) => key.startsWith(`${groupId} `) && path.startsWith(`${key.slice(groupId.length + 1)}/`));
      if (hiding.length > 0) {
        const next = new Set(collapsedDirectories());
        hiding.forEach((key) => next.delete(key));
        collapsedDirectories.set(next);
      }
    });
  });

  const requestRevertFile = async (group: ChangesGroupConfig, path: string) => {
    const confirmed = await confirm({
      title: t("gitView.changes.revertFileDialogTitle"),
      message: revertFileQuestion(group, path, translate),
      action: t("gitView.changes.revertFileConfirm"),
      destructive: true,
    });
    if (confirmed) group.onRevertFile(path);
  };

  const revertGroups = computed(() => (
    props.revertIn === undefined ? visibleGroups() : visibleGroups().filter((group) => group.repository === props.revertIn?.directory)
  ));

  const trees = computed(() => isTreeView() ? visibleGroups().map((group) => buildChangesTree(group.entries)) : []);

  const rows = computed<PanelRow[]>(() => {
    const result: PanelRow[] = [];
    const depthOffset = nested() ? 1 : 0;
    const groups = visibleGroups();
    const repositoriesWithStaged = nested()
      ? new Set(groups.filter((group) => group.statsScope === "staged" && group.repository).map((group) => group.repository))
      : null;
    const pushExtra = (extra: ChangesPanelExtraRow) => result.push({ type: "extra", key: `extra:${extra.key}`, node: extra.node });

    groups.forEach((group, groupIndex) => {
      props.rowsBefore?.get(group.id)?.forEach(pushExtra);
      if (props.hiddenGroups?.has(group.id)) return;
      const hideHeader = Boolean(nested() && group.statsScope === "working" && group.repository && !repositoriesWithStaged?.has(group.repository));
      if (!hideHeader) {
        result.push({ type: "header", key: `header:${group.id}`, groupIndex, first: result.length === 0 || result[result.length - 1]?.type === "extra" });
        if (collapsedGroups().has(group.id)) return;
      }
      const groupTree = trees()[groupIndex];
      if (groupTree) {
        flattenChangesTree(groupTree, (path) => !collapsedDirectories().has(directoryKey(group.id, path))).forEach((row) => {
          if (row.kind === "file") {
            result.push({ type: "file", key: `${group.id}:${row.key}`, groupIndex, file: row.file, depth: row.depth + depthOffset });
          } else {
            result.push({ type: "directory", key: `${group.id}:${row.key}`, groupIndex, directory: row.directory, label: row.label, depth: row.depth + depthOffset });
          }
        });
        return;
      }
      group.entries.forEach((file) => {
        result.push({ type: "file", key: `${group.id}:file:${file.path}`, groupIndex, file, depth: depthOffset });
      });
    });

    props.rowsAfter?.forEach(pushExtra);
    if (props.onRevertAll && revertGroups().length > 0) result.push({ type: "revert-all", key: "revert-all" });
    return result;
  });

  effect(() => {
    const notify = props.onVisiblePathsChange;
    if (!notify) return;
    const paths: string[] = [];
    for (const row of rows()) {
      if (row.type !== "file") continue;
      paths.push(row.file.path);
      if (paths.length >= VISIBLE_PREFETCH_LIMIT) break;
    }
    untracked(() => notify(paths));
  });

  const allChangePaths = computed(() => {
    const seen = new Set<string>();
    revertGroups().forEach((group) => group.entries.forEach((entry) => seen.add(entry.path)));
    return Array.from(seen);
  });

  const revertingOf = (group: ChangesGroupConfig) => group.reverting ?? { paths: props.revertingPaths, everything: props.isRevertingAll === true };

  const isPendingDirectoryReverting = () => {
    const pending = pendingDirectoryRevert();
    if (!pending) return false;
    const reverting = revertingOf(pending.group);
    return reverting.everything || pending.paths.some((path) => reverting.paths.has(path));
  };

  const handleConfirmRevertAll = async () => {
    const paths = allChangePaths();
    if (!props.onRevertAll || props.isRevertingAll || paths.length === 0) return;
    await props.onRevertAll(paths);
    revertAllOpen.set(false);
  };

  const handleConfirmRevertDirectory = async () => {
    const pending = pendingDirectoryRevert();
    if (!props.onRevertDirectory || !pending || isPendingDirectoryReverting()) return;
    await props.onRevertDirectory(pending.paths, pending.group);
    if (untracked(pendingDirectoryRevert) === pending) pendingDirectoryRevert.set(null);
  };

  const askRevertDirectory = (group: ChangesGroupConfig, directory: ChangesTreeDirectoryNode, paths: string[]) => {
    pendingDirectoryRevert.set({ group, path: directory.path, paths, count: paths.length });
  };

  const groupOf = (read: () => { groupIndex: number }) => {
    const initial = untracked(() => visibleGroups()[read().groupIndex]);
    return initial ? whileShown(initial, () => visibleGroups()[read().groupIndex]) : null;
  };

  const renderHeader = (group: () => ChangesGroupConfig, isFirst: () => boolean) => (
    <ChangesGroupHeader
      title={group().title}
      count={group().entries.length}
      actionSymbol={group().actionSymbol}
      actionAllLabel={group().actionAllLabel}
      collapsed={collapsedGroups().has(group().id)}
      isFirst={isFirst()}
      alwaysTree={alwaysTree()}
      nestedInRepositories={nested()}
      isMobile={props.isMobile}
      headerBackgroundClassName={props.headerBackgroundClassName ?? "bg-oc-shell"}
      rowPaddingClassName={ROW_PADDING_CLASSNAME}
      onActionAll={() => group().onActionAll(group().entries.map((entry) => entry.path))}
      onToggleCollapsed={() => collapsedGroups.set(toggled(collapsedGroups(), group().id))}
    />
  );

  const renderDirectory = (group: () => ChangesGroupConfig, row: () => DirectoryRow) => {
    const directory = () => row().directory;
    const isExpanded = () => !collapsedDirectories().has(directoryKey(group().id, directory().path));
    const directoryPaths = computed(() => directory().files.map((file) => file.path));
    const isDirectoryReverting = computed(() => {
      const reverting = revertingOf(group());
      return reverting.everything || directoryPaths().some((path) => reverting.paths.has(path));
    });
    const toggle = () => collapsedDirectories.set(toggled(collapsedDirectories(), directoryKey(group().id, directory().path)));
    const canRevert = computed(() => group().showRevertActions !== false && Boolean(props.onRevertDirectory));
    const askRevert = () => askRevertDirectory(group(), directory(), directoryPaths());
    if (untracked(alwaysTree)) {
      return (
        <ChangesTreeDirectoryRow
          path={directory().path}
          label={row().label}
          depth={row().depth}
          fileCount={directory().files.length}
          expanded={isExpanded()}
          onToggle={toggle}
          actions={{
            stageLabel: t(group().actionSymbol === "+" ? "gitView.changes.stageDirectoryAria" : "gitView.changes.unstageDirectoryAria", { path: directory().path }),
            stageTooltip: t(group().actionSymbol === "+" ? "contextTooltips.git.stageFolder" : "contextTooltips.git.unstageFolder"),
            stageIcon: group().actionSymbol === "+" ? "add" : "subtract",
            onStage: () => group().onActionAll(directoryPaths()),
            revert: canRevert() ? {
              label: t("gitView.changes.revertDirectoryAria", { path: directory().path }),
              tooltip: t("gitView.changes.revertDirectoryTooltip"),
              onRevert: askRevert,
              reverting: isDirectoryReverting(),
            } : null,
          }}
        />
      );
    }
    return (
      <View
        testID={id(`row-${untracked(row).key}`)}
        class={cx("group flex-row items-center gap-2 text-muted-foreground hover:text-foreground", props.isMobile ? "min-h-11" : "py-1.5", ROW_PADDING_CLASSNAME)}
        style={{ paddingStart: row().depth * TREE_INDENT_PX }}
        onLongPress={props.isMobile && canRevert() && !isDirectoryReverting() ? askRevert : undefined}
      >
        <View
          role="button"
          accessibilityLabel={isExpanded()
            ? t("gitView.changes.collapseDirectoryAria", { path: directory().path })
            : t("gitView.changes.expandDirectoryAria", { path: directory().path })}
          accessibilityState={{ expanded: isExpanded() }}
          class={cx("min-w-0 flex-1 flex-row items-center gap-1.5 rounded text-start focus-visible:ring-2 focus-visible:ring-ring", props.isMobile && "min-h-9")}
          onPress={toggle}
        >
          <View class="w-4 shrink-0 items-center justify-center">
            <Icon name="arrow-right-s" class={cx("size-3.5 transition-transform", isExpanded() && "rotate-90 rtl:-rotate-90")} />
          </View>
          <Text
            class="min-w-0 shrink truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]"
            tooltip={<TooltipContent><Text>{directory().path}</Text></TooltipContent>}
          >
            {row().label}
          </Text>
          {isExpanded() ? null : (
            <Text class="shrink-0 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] tabular-nums text-muted-foreground">{String(directory().files.length)}</Text>
          )}
        </View>
        <View class={cx("shrink-0 flex-row items-center gap-2 transition-opacity", !isDirectoryReverting() && !props.isMobile && "opacity-0 group-hover:opacity-100 group-has-focus-visible:opacity-100")}>
          {canRevert() && !props.isMobile ? (
            <TooltipView
              closeOnLift
              role="button"
              accessibilityLabel={t("gitView.changes.revertDirectoryAria", { path: directory().path })}
              disabled={isDirectoryReverting()}
              class="size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-interactive-focus-ring disabled:opacity-50"
              tooltip={rowTooltip(t("gitView.changes.revertDirectoryTooltip"))}
              onPress={askRevert}
            >
              <Icon name={isDirectoryReverting() ? "loader-4" : "arrow-go-back"} class={cx("size-3.5", isDirectoryReverting() && "animate-spin")} />
            </TooltipView>
          ) : null}
          <TooltipView
            closeOnLift
            role="button"
            accessibilityLabel={t(group().actionSymbol === "+" ? "gitView.changes.stageDirectoryAria" : "gitView.changes.unstageDirectoryAria", { path: directory().path })}
            class={cx("shrink-0 items-center justify-center rounded font-semibold text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-interactive-focus-ring", props.isMobile ? "size-9 text-[16px] leading-[23px]" : "size-5 text-[12px] leading-[17px]")}
            tooltip={rowTooltip(t(group().actionSymbol === "+" ? "contextTooltips.git.stageFolder" : "contextTooltips.git.unstageFolder"))}
            onPress={() => group().onActionAll(directoryPaths())}
          >
            <Text>{group().actionSymbol}</Text>
          </TooltipView>
        </View>
      </View>
    );
  };

  const renderFile = (group: () => ChangesGroupConfig, row: () => FileRow) => {
    const file = () => row().file;
    const isReverting = () => {
      const reverting = revertingOf(group());
      return reverting.paths.has(file().path) || reverting.everything;
    };
    const isSelected = () => props.selectedKey === `${group().id}:${file().path}`;
    if (untracked(alwaysTree)) {
      const review = () => group().review;
      return (
        <ChangesTreeFileRow
          file={file()}
          depth={row().depth}
          isSelected={isSelected()}
          onView={() => group().onViewDiff(file().path)}
          actions={{
            stageLabel: group().getActionLabel(file().path),
            stageTooltip: t(group().actionSymbol === "+" ? "contextTooltips.git.stageFile" : "contextTooltips.git.unstageFile"),
            stageIcon: group().actionSymbol === "+" ? "add" : "subtract",
            onStage: () => group().onActionFile(file().path),
            revert: group().showRevertActions !== false ? {
              label: t("gitView.changes.revertFileAria", { path: file().path }),
              tooltip: t("gitView.changes.revertFileTooltip"),
              onRevert: () => void requestRevertFile(group(), file().path),
              reverting: isReverting(),
            } : null,
            review: review() ? { reviewed: review()?.isReviewed(file().path) ?? false, onToggle: () => review()?.onToggle(file().path) } : undefined,
          }}
        />
      );
    }
    return (
      <ChangeRow
        file={file()}
        actionLabel={group().getActionLabel(file().path)}
        actionSymbol={group().actionSymbol}
        onAction={() => group().onActionFile(file().path)}
        stats={(group().diffStats ?? props.diffStats)?.[group().statsScope]?.[file().path]}
        onViewDiff={() => group().onViewDiff(file().path)}
        onRevert={() => void requestRevertFile(group(), file().path)}
        isReverting={isReverting()}
        rowPaddingClassName={ROW_PADDING_CLASSNAME}
        indentPx={row().depth * TREE_INDENT_PX}
        actionAtStart={!isTreeView()}
        nameOnly={isTreeView()}
        showRevert={group().showRevertActions !== false}
        isSelected={isSelected()}
        isMobile={props.isMobile}
      />
    );
  };

  const renderRow = (read: () => PanelRow) => {
    const initial = untracked(read);
    if (initial.type === "extra") {
      const extra = whileShown(initial, () => rowOfType(read(), "extra"));
      return inPane(<View class={ROW_PADDING_CLASSNAME}>{extra().node}</View>);
    }
    if (initial.type === "revert-all") {
      return inPane(
        <View class={cx("flex-row justify-end py-2", ROW_PADDING_CLASSNAME)}>
          <TooltipView tooltip={<TooltipContent sideOffset={8}><Text>{t("contextTooltips.git.discardAll")}</Text></TooltipContent>}>
            <Button
              testID={id("revert-all")}
              variant="ghost"
              size="sm"
              disabled={props.isRevertingAll === true}
              class="max-w-full gap-1.5 text-status-error hover:bg-status-error/10 hover:text-status-error"
              onPress={() => revertAllOpen.set(true)}
            >
              <Icon name="arrow-go-back" class="size-3.5 shrink-0" />
              <Text class="min-w-0 shrink truncate">
                {props.revertIn ? t("gitView.repositories.revertAllIn", { name: props.revertIn.label }) : t("gitView.changes.revertAll")}
              </Text>
            </Button>
          </TooltipView>
        </View>
      );
    }
    if (initial.type === "header") {
      const row = whileShown(initial, () => rowOfType(read(), "header"));
      const group = groupOf(row);
      return group && inPane(renderHeader(group, () => row().first));
    }
    if (initial.type === "directory") {
      const row = whileShown(initial, () => rowOfType(read(), "directory"));
      const group = groupOf(row);
      return group && renderDirectory(group, row);
    }
    const row = whileShown(initial, () => rowOfType(read(), "file"));
    const group = groupOf(row);
    return group && renderFile(group, row);
  };

  const indentGuides = (row: PanelRow) => {
    if (alwaysTree() || (row.type !== "file" && row.type !== "directory")) return null;
    return Array.from({ length: row.depth }, (_, level) => (
      <View
        accessibilityElementsHidden
        class="pointer-events-none absolute inset-y-0 w-px bg-edge"
        style={{ start: level * TREE_INDENT_PX + 8 }}
      />
    ));
  };

  const showDivider = (list: readonly PanelRow[], index: number): boolean => {
    if (isTreeView() || props.isMobile) return false;
    const row = list[index];
    const previous = list[index - 1];
    if (!row || !previous) return false;
    if (row.type !== "file" && row.type !== "directory") return false;
    if (previous.type !== "file" && previous.type !== "directory") return false;
    return previous.groupIndex === row.groupIndex;
  };

  const isSpacedHeader = (row: PanelRow) => row.type === "header" && !row.first && !nested();

  const revertAllCount = () => allChangePaths().length;

  const list = () => (
    <View role="list" accessibilityLabel={t("gitView.changes.changedFilesAria")} class={alwaysTree() ? "w-full" : undefined}>
      <Each of={rows()} key={(row) => row.key}>
        {(row, index) => (
          <View testID={id(`item-${index()}`)} class={cx("relative", isSpacedHeader(row()) && "mt-1")}>
            {showDivider(rows(), index()) ? <View class="pointer-events-none absolute start-0 end-2 top-0 h-px bg-edge" /> : null}
            {indentGuides(row())}
            {untracked(row).type === "header" ? <View class={isSpacedHeader(row()) ? "-mt-1" : undefined}>{renderRow(row)}</View> : renderRow(row)}
          </View>
        )}
      </Each>
    </View>
  );

  return [
    <View testID={props.testID} class="relative h-full min-h-0 w-full overflow-hidden">
      <ScrollableOverlay
        outerClass="min-h-0 w-full flex-1"
        memoryKey={props.memoryKey}
        memoryReady={props.memoryReady}
        useScrollShadow
        scrollShadowSurfaceClass={props.scrollSurface}
        disableHorizontal={!alwaysTree()}
        onHoveredChange={sideways.onHoveredChange}
        reserveScrollbar={false}
      >
        <If when={alwaysTree()} else={list()}><sideways.Tree>{list()}</sideways.Tree></If>
      </ScrollableOverlay>
      <If when={alwaysTree()}><sideways.Bar fullWidth /></If>
    </View>,
    dialog,
    <Dialog open={revertAllOpen()} onOpenChange={(open) => { if (!props.isRevertingAll && !open) revertAllOpen.set(false); }}>
      <DialogContent testID={id("revert-all-dialog")} class="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("gitView.changes.revertAllDialogTitle")}</DialogTitle>
          <DialogDescription>
            {props.revertIn
              ? t(revertAllCount() === 1 ? "gitView.repositories.revertAllInDescriptionSingle" : "gitView.repositories.revertAllInDescriptionPlural", { count: revertAllCount(), name: props.revertIn.label })
              : revertAllCount() === 1
                ? t("gitView.changes.revertAllDescriptionSingle", { count: revertAllCount() })
                : t("gitView.changes.revertAllDescriptionPlural", { count: revertAllCount() })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button testID={id("revert-all-cancel")} variant="outline" size="sm" disabled={props.isRevertingAll === true} label={t("gitView.common.cancel")} onPress={() => revertAllOpen.set(false)} />
          <Button
            testID={id("revert-all-confirm")}
            variant="destructive"
            size="sm"
            disabled={props.isRevertingAll === true}
            label={props.isRevertingAll ? t("gitView.changes.reverting") : t("gitView.changes.revertAll")}
            onPress={() => void handleConfirmRevertAll()}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>,
    <Dialog open={pendingDirectoryRevert() !== null} onOpenChange={(open) => { if (!isPendingDirectoryReverting() && !open) pendingDirectoryRevert.set(null); }}>
      <DialogContent testID={id("revert-directory-dialog")} class="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("gitView.changes.revertDirectoryDialogTitle")}</DialogTitle>
          <DialogDescription>
            {(() => {
              const pending = pendingDirectoryRevert();
              if (!pending) return "";
              return pending.count === 1
                ? t("gitView.changes.revertDirectoryDescriptionSingle", { count: pending.count, path: pending.path })
                : t("gitView.changes.revertDirectoryDescriptionPlural", { count: pending.count, path: pending.path });
            })()}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" size="sm" disabled={isPendingDirectoryReverting()} label={t("gitView.common.cancel")} onPress={() => pendingDirectoryRevert.set(null)} />
          <Button
            variant="destructive"
            size="sm"
            disabled={isPendingDirectoryReverting() || pendingDirectoryRevert() === null}
            label={isPendingDirectoryReverting() ? t("gitView.changes.reverting") : t("gitView.changes.revertDirectory")}
            onPress={() => void handleConfirmRevertDirectory()}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>,
  ];
}
