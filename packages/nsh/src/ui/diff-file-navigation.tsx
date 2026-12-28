import { computed, effect, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { buildDiffTreeRows } from "@/components/views/diffFileTree";
import type { DiffData, FileEntry } from "@/components/views/diffView/types";
import { FILE_TREE_BASE_PADDING_PX, FILE_TREE_INDENT_PX } from "@/components/views/files/fileTreeRow";
import { describeChange } from "@/components/views/git/changeStatus";

import { direction, t, translate } from "../lib/i18n";
import { cx, tokenTextClass } from "./class-names";
import { formatDiffTotals } from "./diff-data";
import { FileReviewedButton } from "./file-reviewed-button";
import { createFileTreeDisclosure, FileTreeDisclosureBlock } from "./file-tree-disclosure";
import { FileTreeChevron, FileTreeIndentGuides, FileTreePaneEnd, FileTreeRowEnd, fileTreeRowEndFill, FileTreeStatusLetter } from "./file-tree-row-parts";
import { createFileTreeSideways } from "./file-tree-sideways";
import { FileTypeIcon } from "./file-type-icon";
import { Icon } from "./icon";
import { ReviewFileMark } from "./review-file-mark";
import { rowTooltip } from "./row-tooltip";
import { ScrollableOverlay } from "./scrollable-overlay";

export type DiffNavigationRow = ReturnType<typeof buildDiffTreeRows<FileEntry>>[number];

export type FileListProps = {
  changedFiles: FileEntry[];
  selectedFile: string | null;
  onSelectFile: (path: string) => void;
  reviewedPaths?: ReadonlySet<string>;
  testID?: string;
};

export type FileTreeProps = FileListProps & {
  onToggleReviewed: (path: string, diffData: DiffData | null) => void;
  expandedRows?: readonly DiffNavigationRow[];
  reviewFileMark?: (path: string) => Omit<Parameters<typeof ReviewFileMark>[0], "path">;
};

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO = "h-[1.0625rem] max-[1025px]:pointer-coarse:h-[23px] text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold";
const ACTIVE = "bg-interactive-selection text-interactive-selection-foreground";
const FOCUS = "focus-visible:bg-interactive-hover focus-visible:text-foreground";

const part = (id: string | undefined, kind: string, path: string) => id ? `${id}-${kind}-${path}` : undefined;

export function FileList(props: FileListProps) {
  return () => {
    if (props.changedFiles.length === 0) return null;
    return (
      <ScrollableOverlay frameTestID={props.testID} outerClass="min-h-0 flex-1" contentClass="px-2 py-2">
        <View class="gap-1">
          {props.changedFiles.map((file) => {
            const descriptor = describeChange(file);
            const active = () => props.selectedFile === file.path;
            const reviewed = () => props.reviewedPaths?.has(file.path) ?? false;
            return (
              <View
                testID={part(props.testID, "file", file.path)}
                role="button"
                accessibilityState={{ selected: active() }}
                accessibilityLabel={file.path}
                accessibilityDescription={reviewed() ? t("diffView.reviewed.label") : undefined}
                onPress={() => props.onSelectFile(file.path)}
                class={cx("w-full flex-row items-center gap-2 rounded-md px-2 py-1.5 transition-colors", FOCUS, active() ? ACTIVE : "text-muted-foreground hover:bg-interactive-hover hover:text-foreground")}
              >
                <FileTypeIcon filePath={file.path} class="size-3.5 shrink-0" />
                <Text
                  accessibilityLabel={translate(descriptor.descriptionKey)}
                  tooltip={rowTooltip(<Text>{translate(descriptor.descriptionKey)}</Text>)}
                  class={cx("w-4 shrink-0 text-center uppercase", MICRO, tokenTextClass(descriptor.color))}
                >
                  {descriptor.code}
                </Text>
                <Text
                  tooltip={rowTooltip(<Text>{file.path}</Text>)}
                  class={`min-w-0 flex-1 truncate text-start ${META}`}
                  style={{ writingDirection: "ltr" }}
                >
                  {file.path}
                </Text>
                {reviewed() ? <View accessibilityElementsHidden class="text-status-success"><Icon name="checkbox-circle" class="size-3.5" /></View> : null}
                {formatDiffTotals(file.insertions, file.deletions)}
              </View>
            );
          })}
        </View>
      </ScrollableOverlay>
    );
  };
}

export function FileTree(props: FileTreeProps) {
  const collapsed = signal<ReadonlySet<string>>(new Set());
  const sideways = createFileTreeSideways();
  const disclosure = createFileTreeDisclosure<DiffNavigationRow>({
    pathOf: (row) => (row.kind === "directory" ? row.path : row.file.path),
  });
  const allRows = computed((): readonly DiffNavigationRow[] => props.expandedRows ?? buildDiffTreeRows([...props.changedFiles], new Set()));
  const rows = computed(() => {
    const visible: DiffNavigationRow[] = [];
    const hidden = collapsed();
    let hiddenDepth: number | null = null;
    for (const row of allRows()) {
      if (hiddenDepth !== null && row.depth > hiddenDepth) continue;
      hiddenDepth = row.kind === "directory" && hidden.has(row.path) ? row.depth : null;
      visible.push(row);
    }
    return visible;
  });

  effect(() => {
    const selected = props.selectedFile;
    if (!selected) return;
    untracked(() => {
      const previous = collapsed();
      const keep = new Set(Array.from(previous).filter((path) => !selected.startsWith(`${path}/`)));
      if (keep.size !== previous.size) collapsed.set(keep);
    });
  });

  const toggle = (path: string) => {
    disclosure.toggle(path, !untracked(collapsed).has(path), () => {
      const next = new Set(untracked(collapsed));
      if (!next.delete(path)) next.add(path);
      collapsed.set(next);
    });
  };
  const paddingStart = (depth: number) => FILE_TREE_BASE_PADDING_PX + depth * FILE_TREE_INDENT_PX;

  const renderRow = (row: DiffNavigationRow): JSX.Element => {
    const padding = paddingStart(row.depth);
    if (row.kind === "directory") {
      const expanded = () => !collapsed().has(row.path);
      return (
        <View class="relative">
          <FileTreeIndentGuides depth={row.depth} />
          <View
            testID={part(props.testID, "directory", row.path)}
            role="button"
            accessibilityState={{ expanded: expanded() }}
            accessibilityLabel={t(expanded() ? "diffView.fileTree.collapseDirectoryAria" : "diffView.fileTree.expandDirectoryAria", { path: row.path })}
            onPress={() => toggle(row.path)}
            tooltip={rowTooltip(<Text>{row.path}</Text>)}
            class={`group w-max min-w-full shrink-0 flex-row items-center gap-1 rounded-md py-1 text-muted-foreground hover:bg-interactive-hover hover:text-foreground ${FOCUS}`}
            style={{ paddingStart: padding }}
          >
            <FileTreeChevron expanded={expanded()} />
            <Text class={`shrink-0 grow whitespace-nowrap ${META}`} style={{ width: "max-content" }}>{row.label}</Text>
            <FileTreeRowEnd className="pe-2" fillClass={fileTreeRowEndFill(false)} />
          </View>
        </View>
      );
    }
    const { file } = row;
    const descriptor = describeChange(file);
    const active = () => props.selectedFile === file.path;
    const reviewed = () => props.reviewedPaths?.has(file.path) ?? false;
    return (
      <View class="group relative flex-row items-center">
        <FileTreeIndentGuides depth={row.depth} />
        <View
          testID={part(props.testID, "file", file.path)}
          role="button"
          accessibilityLabel={row.name}
          accessibilityDescription={reviewed() ? t("diffView.reviewed.label") : undefined}
          accessibilityState={{ selected: active() }}
          onPress={() => props.onSelectFile(file.path)}
          class={cx("group w-max min-w-full shrink-0 flex-row items-center gap-1.5 rounded-md py-1", FOCUS, active() ? ACTIVE : "text-foreground/90 group-hover:bg-interactive-hover group-hover:text-foreground")}
          style={{ paddingStart: padding }}
          tooltip={rowTooltip(<Text>{file.path}</Text>)}
        >
          <FileTypeIcon filePath={file.path} class="ms-0.5 size-3.5 shrink-0" />
          <Text class={cx(`shrink-0 grow whitespace-nowrap ${META}`, reviewed() && !active() && "text-muted-foreground")} style={{ width: "max-content", writingDirection: direction() }}>
            {row.name}
          </Text>
          <FileTreeRowEnd className="pe-2" fillClass={fileTreeRowEndFill(active())}>
            <ReviewFileMark {...props.reviewFileMark?.(file.path)} path={file.path} />
            <FileTreeStatusLetter code={descriptor.code} color={descriptor.color} label={translate(descriptor.descriptionKey)} />
            <View class="w-6 shrink-0" />
          </FileTreeRowEnd>
        </View>
        <FileTreePaneEnd>
          <View class="z-[2] h-full w-8 shrink-0 items-end justify-center pe-2" style={{ direction: direction(), pointerEvents: "box-none" }}>
            <FileReviewedButton
              testID={part(props.testID, "review", file.path)}
              compact
              rowTooltip
              reviewed={reviewed()}
              onToggle={() => props.onToggleReviewed(file.path, null)}
              className={reviewed() ? undefined : "opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"}
            />
          </View>
        </FileTreePaneEnd>
      </View>
    );
  };

  return (
    <View testID={props.testID} class="relative min-h-0 w-full flex-1 flex-col">
      <ScrollableOverlay outerClass="min-h-0 flex-1" contentClass="px-1.5 py-1.5" onHoveredChange={sideways.onHoveredChange}>
        <sideways.Tree>
          <View role="list" class="relative w-full">
            <Each of={disclosure.segments(rows())} key={(segment) => (segment.kind === "row" ? segment.row : `block:${segment.id}`)}>{(item) => {
              const segment = item();
              if (segment.kind === "row") return renderRow(segment.row);
              return (
                <FileTreeDisclosureBlock phase={segment.phase} onSettled={() => disclosure.settled(segment.id)}>
                  {segment.rows.map(renderRow)}
                </FileTreeDisclosureBlock>
              );
            }}</Each>
          </View>
        </sideways.Tree>
      </ScrollableOverlay>
      <sideways.Bar />
    </View>
  );
}
