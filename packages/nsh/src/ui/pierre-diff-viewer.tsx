import { cleanup, effect, platform, Scroll, signal, Text, untracked, View } from "nsh";
import type { JSX, ScrollRef, ViewRef } from "nsh";
import { DiffView } from "nsh/base";
import type { DiffAnnotation, DiffHunk, DiffHunkBounds, DiffInline, DiffLine, DiffLineRange, DiffMark, DiffSeparator, DiffViewRef } from "nsh/base";

import { buildPierreLineAnnotations, buildPierreSelectionAnnotation, toPierreAnnotationId } from "@/components/comments/PierreDiffCommentUtils";
import type {
  ContextExpansionRequest,
  DiffFindWordRequest,
  PierreDiffViewerHandle,
} from "@/components/views/pierreDiff/types";
import { hideWhitespaceChanges } from "@/lib/diff/hideWhitespaceChanges";
import type { PatchHunkAnchor } from "@/lib/diff/patchFileDiff";
import type { DiffCommentOrigin } from "@/lib/diffCommentOrigin";
import { editorCodeLineHeight } from "@/lib/editorCodeMetrics";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { memo, select } from "../state/bind";
import { DiffCommentsContext } from "./diff-comments";
import type { DiffCommentsState } from "./diff-comments";
import { DiffStickyScrollbar } from "./diff-sticky-scrollbar";
import type { DiffScrollbarColumn } from "./diff-sticky-scrollbar";
import { Icon } from "./icon";
import { PierreDiffCommentOverlays } from "./pierre-diff-comment-overlays";
import {
  appliedExpansion,
  DIFF_CONTEXT_LINES,
  DIFF_LINE_HEIGHT,
  DIFF_TOUCH_FONT_SIZE,
  diffFiles,
  FILE_DIFF_CONTEXT_LINES,
  diffViewSource,
  estimatedHeight,
  gutterDigits,
  SEPARATOR_HEIGHT,
  EXPANSION_LINES,
  fileLines,
  hoveredAnchor,
  isUnchanged,
  hunkActionChanges,
  isLargeContent,
  isOneSided,
  lineAnnotations,
  lineMap,
  sameSource,
  trailingExpandLine,
  unmodifiedLines,
  viewLines,
  viewSide,
} from "./pierre-diff-viewer.model";
import type { DiffViewSource, FileDiffMetadata } from "./pierre-diff-viewer.model";
import { rem } from "./root-size";

export type { ContextExpansionRequest, DiffFindWordRequest, PierreDiffViewerHandle };

export type DiffHunkActions = {
  anchors: readonly PatchHunkAnchor[];
  render: (index: number, revealed: boolean) => JSX.Element;
};

export type PierreDiffViewerProps = {
  original: string;
  modified: string;
  fileDiff?: FileDiffMetadata;
  language: string;
  fileName?: string;
  commentLabel?: string;
  commentOrigin?: DiffCommentOrigin;
  renderSideBySide: boolean;
  wrapLines?: boolean;
  layout?: "fill" | "inline";
  suspended?: boolean;
  enableComments?: boolean;
  hideWhitespace?: boolean;
  hunkActions?: DiffHunkActions;
  onExpandContextRequest?: (request: ContextExpansionRequest) => void;
  pendingContextExpansion?: ContextExpansionRequest | null;
  contextLoading?: boolean;
  onFindWordRequest?: (request: DiffFindWordRequest) => void;
  onUnsavedCommentChange?: (unsaved: boolean) => void;
  ref?: (handle: PierreDiffViewerHandle | null) => void;
  testID?: string;
};

type FindMatch = Parameters<PierreDiffViewerHandle["setFindHighlights"]>[0][number];

type ViewChanges = { source: DiffViewSource; list: readonly DiffHunk[] };

const TRAILING_ANNOTATION = "trailing-expand";
const TRAILING_BAND_ANNOTATION = "trailing-expand-band";
const TOUCH = platform.idiom === "phone" || platform.idiom === "pad";
// The collapsed-lines labels are UI text, not code: Pierre's line-info separator sets them in the UI font.
// Named as a style: the diff view hands its code font (fontFamily) down to everything it draws, classes included.
const LABEL_CLASS = TOUCH ? "truncate whitespace-nowrap text-[12px] leading-none text-diff-fg-number" : "truncate whitespace-nowrap text-[12px] leading-[17px] text-diff-fg-number";
const LABEL_STYLE = { fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif' };
const INTERFACE_FONT_CLASS = 'font-[family-name:-apple-system,BlinkMacSystemFont,"Segoe_UI",system-ui,sans-serif]';
const SEPARATOR_CLASS = TOUCH ? "h-6 w-full flex-row items-center gap-2 px-3 pointer-coarse:ps-14 pointer-coarse:pe-3 bg-diff-bg" : "h-6 w-full flex-row items-center pb-[0.5px] bg-diff-bg";
const LABEL_HOVER_CLASS = `${LABEL_CLASS} hover:text-foreground`;
const GLYPH_INSET = 29;
const STRIP_LEADS_MS = 150;

const GAP_CLASS = "border-r-2 border-diff-bg";

const DIFF_CLASSES = {
  gutter: "bg-diff-bg",
  gutterAdded: `bg-diff-gutter-added-bg ${GAP_CLASS}`,
  gutterDeleted: `bg-diff-gutter-deleted-bg ${GAP_CLASS}`,
  gutterFiller: `bg-diff-buffer-gutter ${GAP_CLASS}`,
  filler: "bg-diff-bg bg-[repeating-linear-gradient(-45deg,transparent_0px,transparent_4.24px,var(--diff-buffer)_4.24px,var(--diff-buffer)_5.66px)]",
  sideOld: GAP_CLASS,
  lineNumber: "text-diff-fg-number",
  lineNumberAdded: "text-diff-addition",
  lineNumberDeleted: "text-diff-deletion",
  lineAdded: "bg-diff-line-added-bg",
  lineDeleted: "bg-diff-line-deleted-bg",
  wordAdded: "bg-diff-word-added-bg",
  wordDeleted: "bg-diff-word-deleted-bg",
  lineSelected: "bg-interactive-selection/62 dark:bg-interactive-selection/50",
} as const;

export function PierreDiffViewer(props: PierreDiffViewerProps) {
  const changes = signal<ViewChanges | null>(null);
  const bounds = signal<readonly DiffHunkBounds[]>([]);
  const hovered = signal<number | null>(null);
  const contentHeight = signal<number | null>(null);
  const editorFontSize = select(useUIStore, (state) => state.editorFontSize);
  // Desktop follows the editor font size like the React viewer; touch layouts keep the fixed metrics.
  const fontSize = () => (TOUCH ? DIFF_TOUCH_FONT_SIZE : editorFontSize());
  const lineHeight = () => (TOUCH ? DIFF_LINE_HEIGHT : editorCodeLineHeight(editorFontSize()));
  const find = signal<{ matches: readonly FindMatch[]; currentIndex: number }>({ matches: [], currentIndex: -1 });
  let view: DiffViewRef | null = null;
  let read = 0;
  let scrollTop = 0;
  let viewportHeight = 0;
  let jump: { key: string; done: boolean } | null = null;
  let pressedLines: DiffLineRange | null = null;
  let linesChanged = false;
  let appliedRequest: ContextExpansionRequest | null = null;
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);

  const sourceDiff = memo(() => (props.hideWhitespace && !props.fileDiff ? diffFiles(props.fileName ?? "", props.original, props.modified) : props.fileDiff));
  const visibleDiff = memo(() => {
    const diff = sourceDiff();
    return props.hideWhitespace && diff ? hideWhitespaceChanges(diff) : diff;
  });
  const whitespaceOnly = () => props.hideWhitespace === true && (sourceDiff()?.hunks.length ?? 0) > 0 && visibleDiff()?.hunks.length === 0;
  const source = memo(() => diffViewSource(props.original, props.modified, props.fileDiff ? visibleDiff() : undefined, props.hideWhitespace === true), sameSource);
  const map = memo(() => lineMap(source()));
  const marks = memo((): DiffMark[] => {
    const { matches, currentIndex } = find();
    const lines = map();
    return matches.flatMap((match, index) => {
      const line = lines.indexOf(match.side, match.lineNumber);
      return line === null ? [] : [{
        side: viewSide(match.side),
        line,
        start: match.spanStart,
        end: match.spanStart + match.spanLength,
        class: index === currentIndex ? "bg-status-warning/60" : "bg-status-warning/30",
      }];
    });
  });
  const large = memo(() => isLargeContent(props.original, props.modified, props.fileDiff));
  const split = memo(() => props.renderSideBySide && !isOneSided(source()));
  const inline = () => (props.layout ?? "fill") === "inline";
  // Use the file diff's monospace gutter in each visible column.
  const inlineGutter = () => inline();
  const ch = () => 0.602 * fontSize();
  const gutter = memo(() => gutterDigits(source()));
  const gutterWidth = () => (3 + gutter().column) * ch() + 2;
  // React aligns separator labels with the code column; the row is full width.
  const labelInset = () => 10.8 + (4 + gutter().column) * ch();
  const rowInset = () => (TOUCH ? undefined : { paddingLeft: labelInset() - GLYPH_INSET });
  const gutterGlyph = (glyph: string, hover = "hover:text-foreground") => (
    <Text class={`text-right ${LABEL_CLASS} ${hover}`} style={{ ...LABEL_STYLE, width: 14, marginRight: 15 }}>{glyph}</Text>
  );
  const hunkActions = () => (props.hideWhitespace ? undefined : props.hunkActions);
  const changeList = memo(() => {
    const current = changes();
    return current && current.source === source() ? current.list : [];
  });
  const placements = memo(() => hunkActionChanges(hunkActions()?.anchors ?? [], changeList(), map()));
  const expandOnDemand = () => Boolean(props.onExpandContextRequest) && source().kind === "patch";
  const expandLoading = () => expandOnDemand() && props.contextLoading === true;
  const trailingLine = memo(() => {
    const current = source();
    return current.kind === "patch" && expandOnDemand() ? trailingExpandLine(current.diff) : null;
  });

  const commentsHost = DiffCommentsContext();
  const comments = commentsHost && props.enableComments !== false ? commentsHost({
    get original() { return props.original; },
    get modified() { return props.modified; },
    get fileDiff() { return props.fileDiff ? visibleDiff() : undefined; },
    get fileName() { return props.fileName; },
    get commentLabel() { return props.commentLabel; },
    get commentOrigin() { return props.commentOrigin; },
    get language() { return props.language; },
    isMobile: TOUCH,
  }) : null;
  const commentSelection = memo(() => comments?.().selection ?? null);
  const commentDrafts = memo(() => comments?.().drafts);
  const reviewItems = memo(() => comments?.().reviewItems);
  const editingDraft = memo(() => comments?.().editingDraftId ?? null);
  const commentLines = memo(() => viewLines(commentSelection(), map()));
  const unsavedComment = memo(() => (comments?.().commentText.length ?? 0) > 0);
  const reviewUnavailable = memo(() => comments?.().reviewUnavailable === true);

  const expand = (gap: number, direction: "all" | "up" | "down") => {
    if (direction === "all") view?.expand(gap, "all");
    else view?.expand(gap, direction, EXPANSION_LINES);
  };

  const readChanges = (next: readonly DiffHunkBounds[] | null) => {
    const current = view;
    const from = untracked(source);
    if (!current) return;
    if (next) bounds.set(next);
    const request = ++read;
    void current.hunks().then((list) => {
      if (request !== read || current !== view || from !== untracked(source)) return;
      changes.set({ source: from, list });
    }, () => {});
  };

  effect(() => {
    source();
    jump = null;
    const timer = setTimeout(() => {
      readChanges(null);
      view?.setSelectedLines(untracked(commentLines));
    }, 0);
    return () => clearTimeout(timer);
  });
  cleanup(() => { view = null; });

  effect(() => {
    const request = props.pendingContextExpansion;
    const current = source();
    const list = changeList();
    if (!view || !request || request === appliedRequest || current.kind === "patch" || list.length === 0) return;
    appliedRequest = request;
    const expansion = appliedExpansion(request, list);
    if (!expansion || current.expandAll) return;
    for (const direction of expansion.directions) expand(expansion.gap, direction);
  });

  const handle: PierreDiffViewerHandle = {
    scrollToLine: ({ lineNumber, side, align = "start" }) => untracked(() => {
      const current = view;
      const from = source();
      const line = map().indexOf(side, lineNumber);
      const height = contentHeight();
      if (!current || line === null || whitespaceOnly() || viewportHeight <= 0
        || (inline() && (height === null || Math.abs(viewportHeight - height) > 0.5))) return false;
      const { matches, currentIndex } = find();
      const active = matches[currentIndex];
      const match = active?.side === side && active.lineNumber === lineNumber ? active : undefined;
      const column = match?.spanStart;
      const endColumn = match ? match.spanStart + match.spanLength : undefined;
      const key = JSON.stringify([side, line, column, endColumn, align]);
      if (jump?.key === key) {
        if (!jump.done) return false;
        jump = null;
        return true;
      }
      const pending = { key, done: false };
      jump = pending;
      const settle = (top: number | null) => {
        if (jump !== pending || view !== current || from !== untracked(source)) return;
        if (top === null) jump = null;
        else pending.done = true;
      };
      void current.scrollToPosition({ side: viewSide(side), line, column, endColumn }, { align }).then(settle, () => settle(null));
      return false;
    }),
    setFindHighlights: (matches, currentIndex) => {
      const previous = untracked(find);
      if (previous.matches === matches && previous.currentIndex === currentIndex) return;
      find.set({ matches, currentIndex });
    },
  };
  const register = props.ref;
  register?.(handle);
  if (register) cleanup(() => register(null));

  const requestExpansion = (hunkIndex: number) => {
    const current = source();
    const hunk = current.kind === "patch" ? current.diff.hunks[hunkIndex] : undefined;
    if (!hunk || expandLoading()) return;
    props.onExpandContextRequest?.({ gap: "before-hunk", additionStart: hunk.additionStart, direction: hunkIndex === 0 ? "down" : "both" });
  };

  const patchSeparator = (gap: number) => {
    const testID = part(`gap-${gap}`);
    return () => {
      const current = source();
      const hidden = current.kind === "patch" ? current.diff.hunks[gap]?.collapsedBefore ?? 0 : 0;
      const label = hidden > 0 ? unmodifiedLines(hidden) : "";
      const icon = () => {
        if (!expandLoading()) return gutterGlyph(gap === 0 ? "\u2191" : "\u2195", "group-hover/gap:text-foreground");
        return <View style={{ marginRight: 15 }}><Icon name="loader-4" class="size-3.5 animate-spin text-diff-fg-number" /></View>;
      };
      return expandOnDemand() ? (
        <View testID={testID} role="button" accessibilityLabel={label || t("diffView.actions.expandAll")} class={SEPARATOR_CLASS} style={rowInset()} onPress={() => requestExpansion(gap)}>
          {TOUCH ? (
            expandLoading() ? (
              <Icon name="loader-4" class="size-3.5 animate-spin text-diff-fg-number" />
            ) : gap === 0 ? (
              <Text class="w-3.5 shrink-0 text-center text-[12px] leading-none text-diff-fg-number">{"\u2191"}</Text>
            ) : (
              <Icon name="expand-up-down" class="size-3.5 text-diff-fg-number" />
            )
          ) : null}
          {TOUCH ? <Text class={LABEL_CLASS} style={LABEL_STYLE}>{label}</Text> : (
            <View class="group/gap flex-row items-center">
              {icon()}
              <Text class={`${LABEL_CLASS} group-hover/gap:text-foreground`} style={LABEL_STYLE}>{label}</Text>
            </View>
          )}
        </View>
      ) : (
        <View testID={testID} class={SEPARATOR_CLASS} style={TOUCH ? undefined : { paddingLeft: labelInset() }}>
          <Text class={LABEL_HOVER_CLASS} style={LABEL_STYLE}>{label}</Text>
        </View>
      );
    };
  };

  const expandButton = (testID: string | undefined, icon: "arrow-up-s" | "arrow-down-s", label: string, onPress: () => void) => (
    <View testID={testID} role="button" accessibilityLabel={label} class="size-5 items-center justify-center rounded hover:bg-interactive-hover" onPress={onPress}>
      <Icon name={icon} class="size-3.5 text-diff-fg-number" />
    </View>
  );

  const steppedGaps = new Set<number>();
  effect(() => {
    source();
    steppedGaps.clear();
  });

  const glyphButton = (testID: string | undefined, glyph: string, label: string, onPress: () => void) => (
    <Text testID={testID} role="button" accessibilityLabel={label} class={LABEL_HOVER_CLASS} style={LABEL_STYLE} onPress={onPress}>{glyph}</Text>
  );

  const textSeparator = (separator: DiffSeparator) => {
    const { gap, lines, first, last } = separator;
    const label = unmodifiedLines(lines);
    const testID = part(`gap-${gap}`);
    if (lines > EXPANSION_LINES) steppedGaps.add(gap);
    if (!steppedGaps.has(gap)) {
      return (
        <View testID={testID} role="button" accessibilityLabel={label} class={SEPARATOR_CLASS} style={rowInset()} onPress={() => expand(gap, "all")}>
          {TOUCH
            ? <Icon name={first ? "arrow-up-s" : last ? "arrow-down-s" : "expand-up-down"} class="size-3.5 text-diff-fg-number" />
            : gutterGlyph(first ? "\u2191" : last ? "\u2193" : "\u2195")}
          <Text class={LABEL_HOVER_CLASS} style={LABEL_STYLE}>{label}</Text>
        </View>
      );
    }
    const down = () => expand(gap, "down");
    const up = () => expand(gap, "up");
    const expandBoth = () => {
      if (!last) up();
      if (!first) down();
    };
    if (TOUCH) {
      return (
        <View testID={testID} class={SEPARATOR_CLASS}>
          {first ? null : expandButton(part(`gap-${gap}-below`), "arrow-down-s", label, down)}
          {last ? null : expandButton(part(`gap-${gap}-above`), "arrow-up-s", label, up)}
          <Text role="button" class={LABEL_HOVER_CLASS} style={LABEL_STYLE} onPress={expandBoth}>{label}</Text>
        </View>
      );
    }
    return (
      <View testID={testID} class={SEPARATOR_CLASS} style={first || last ? rowInset() : { paddingLeft: labelInset() - 39 }}>
        {first || last ? null : glyphButton(part(`gap-${gap}-below`), "\u2193", label, down)}
        {first || last ? null : glyphButton(part(`gap-${gap}-above`), "\u2191", label, up)}
        {first ? gutterGlyph("\u2191") : last ? gutterGlyph("\u2193") : null}
        <Text role="button" class={LABEL_HOVER_CLASS} style={{ ...LABEL_STYLE, marginLeft: first || last ? 0 : 9 }} onPress={expandBoth}>{label}</Text>
        <View class="size-[3px] rounded-full bg-diff-fg-number" style={{ marginLeft: 6, marginRight: 5 }} />
        <Text testID={part(`gap-${gap}-all`)} role="button" class={`${LABEL_HOVER_CLASS} hover:underline`} style={LABEL_STYLE} onPress={() => expand(gap, "all")}>{t("diffView.actions.expandAll").toLowerCase()}</Text>
      </View>
    );
  };

  const renderSeparator = (separator: DiffSeparator): JSX.Element => {
    const current = untracked(source);
    return (
      <View class="w-full">
        {current.kind === "patch" ? patchSeparator(separator.gap) : textSeparator(separator)}
      </View>
    );
  };

  const renderHunkActions = (hunk: DiffHunk): JSX.Element => (
    <View class="relative h-8 w-28 flex-row justify-end" style={{ pointerEvents: "box-none", marginRight: -8 }}>
      {() => {
        const index = placements().get(hunk.index);
        const actions = hunkActions();
        return index === undefined || !actions ? null : actions.render(index, hovered() === index);
      }}
    </View>
  );

  const trailingLabel = () => (
    <View class="h-6 min-w-0 flex-1 flex-row items-center bg-diff-context" style={{ paddingLeft: ch(), gap: 7.2, opacity: expandLoading() ? 0.6 : 1 }}>
      {() => expandLoading()
        ? <Icon name="loader-4" class="size-[9px] animate-spin text-diff-fg-number" />
        : <Text class="text-[12px] leading-none text-diff-fg-number group-hover/trailing:text-syntax-foreground" style={LABEL_STYLE}>{"\u2193"}</Text>}
      {() => <Text class="text-[12px] leading-none text-diff-fg-number group-hover/trailing:text-syntax-foreground" style={LABEL_STYLE}>{t("diffView.actions.showLinesBelow")}</Text>}
    </View>
  );
  const trailingGutter = () => <View class={`h-6 shrink-0 bg-diff-buffer-gutter ${GAP_CLASS}`} style={{ width: gutterWidth() }} />;

  const renderTrailing = (): JSX.Element => (
    <View
      testID={part("trailing")}
      role="button"
      accessibilityLabel={t("diffView.actions.showLinesBelow")}
      class={`group/trailing h-6 w-full flex-row ${split() ? GAP_CLASS : ""}`}
      onPress={() => {
        if (!expandLoading()) props.onExpandContextRequest?.({ gap: "after-last-hunk" });
      }}
    >
      {trailingGutter()}
      {trailingLabel()}
    </View>
  );

  const renderTrailingBand = (): JSX.Element => (
    <View class="h-6 w-full flex-row">
      {trailingGutter()}
      <View class="h-6 flex-1 bg-diff-context" />
    </View>
  );

  const annotations = memo((): DiffAnnotation[] => {
    const line = trailingLine();
    const editingDraftId = editingDraft();
    const selected = buildPierreSelectionAnnotation(commentSelection(), editingDraftId);
    const placed = comments ? [
      ...buildPierreLineAnnotations({ drafts: commentDrafts() ?? [], editingDraftId, reviewItems: reviewItems() }),
      ...(selected ? [selected] : []),
    ] : [];
    return [
      ...lineAnnotations(placed.map(({ side, lineNumber, metadata }) => ({ id: toPierreAnnotationId(metadata), side, lineNumber })), map()),
      ...(line === null ? [] : [{ id: TRAILING_ANNOTATION, side: "old" as const, line: line.old }]),
      ...(line === null || !split() ? [] : [{ id: TRAILING_BAND_ANNOTATION, side: "new" as const, line: line.new }]),
    ];
  });

  const commentOn = (state: DiffCommentsState, range: DiffLineRange) => {
    if (!state.selectLines(fileLines(range, untracked(map)))) view?.setSelectedLines(untracked(commentLines));
  };

  const settleLines = () => {
    const range = pressedLines;
    pressedLines = null;
    if (range && comments) commentOn(untracked(comments), range);
  };

  const pressLine = (line: DiffLine) => {
    if (!comments) return;
    if (linesChanged) {
      linesChanged = false;
      settleLines();
      return;
    }
    const state = untracked(comments);
    const range = { side: line.side, start: line.line, end: line.line };
    const pressed = fileLines(range, untracked(map));
    const { selection } = state;
    if (selection?.start === pressed.start && selection.end === pressed.end && selection.side === pressed.side) {
      if (!state.commentText.trim()) state.cancelComment();
      return;
    }
    commentOn(state, range);
  };

  effect(() => {
    const lines = commentLines();
    view?.setSelectedLines(lines);
  });

  const fileLabel = () => props.commentLabel ?? props.fileName ?? "";
  let commentFile = fileLabel();
  effect(() => {
    const file = fileLabel();
    if (file === commentFile) return;
    commentFile = file;
    pressedLines = null;
    linesChanged = false;
    untracked(() => comments?.().cancelComment());
  });

  effect(() => {
    const report = props.onUnsavedCommentChange;
    if (!report || !unsavedComment()) return;
    untracked(() => report(true));
    return () => untracked(() => report(false));
  });

  const renderAddComment = (range: DiffLineRange): JSX.Element => (
    <View
      testID={part("add-comment")}
      role="button"
      accessibilityLabel={t("inlineComment.actions.comment")}
      class="size-4 items-center justify-center rounded-[5px] bg-primary-base"
      style={{ marginRight: ch() - 14 }}
      onPress={() => {
        if (comments) commentOn(untracked(comments), range);
      }}
    >
      <Icon name="add" class="size-3.5 text-primary-foreground" />
    </View>
  );

  const renderComment = (id: string): JSX.Element => {
    if (!comments) return null;
    const state = () => untracked(comments);
    const drafts = memo(
      () => (commentDrafts() ?? []).filter((draft) => toPierreAnnotationId({ type: "saved", draft }) === id),
      (previous, next) => previous.length === next.length && previous.every((draft, index) => draft === next[index]),
    );
    const review = memo(() => comments().review);
    const reviewField = memo(() => comments().reviewField);
    return (
      <View class={INTERFACE_FONT_CLASS} style={{ paddingLeft: gutterWidth() }}>
        <View class="font-sans">
          <PierreDiffCommentOverlays
            testID={part("comment")}
            annotationTarget={{ id }}
            isMobile={TOUCH}
            drafts={drafts()}
            selection={commentSelection()}
            editingDraftId={editingDraft()}
            commentText={state().commentText}
            onTextChange={(text: string) => state().setCommentText(text)}
            fileLabel={fileLabel()}
            onSave={(text, range) => state().saveComment(text, range)}
            onCancel={() => state().cancelComment()}
            onEdit={(draft) => state().startEdit(draft)}
            onDelete={(draft) => state().deleteDraft(draft)}
            review={review()}
            reviewItems={reviewItems() ?? []}
            reviewField={reviewField()}
            excerptOf={(item) => state().excerptOf(item)}
          />
        </View>
      </View>
    );
  };

  const renderAnnotation = (annotation: DiffAnnotation): JSX.Element => (
    annotation.id === TRAILING_ANNOTATION ? renderTrailing()
      : annotation.id === TRAILING_BAND_ANNOTATION ? renderTrailingBand()
        : renderComment(annotation.id)
  );

  const texts = () => {
    const current = source();
    return current.kind === "texts" ? current : null;
  };

  const patch = () => {
    const current = source();
    return current.kind === "patch" ? current.patch : null;
  };

  const hover = (y: number) => {
    const anchors = hunkActions()?.anchors ?? [];
    hovered.set(anchors.length === 0 ? null : hoveredAnchor(anchors, changeList(), bounds(), map(), y + scrollTop, lineHeight()));
  };

  // SAFETY: engine patch 0021 adds "wordLine"; the pinned CLI's DiffInline does not list it.
  const inlineMode = () => (large() ? "none" : "wordLine") as DiffInline;

  const sideScroll = signal({ offset: 0, contentWidth: 0, width: 0 });
  const viewerWidth = signal(0);
  const stripScroll = signal<ScrollRef | null>(null);
  let viewer: ViewRef | null = null;
  const strip = { get current() { return viewer; } };
  const overflow = memo(() => Math.max(0, sideScroll().contentWidth - sideScroll().width));
  let placed: number | null = null;
  let leading: ReturnType<typeof setTimeout> | undefined;
  const placeStrip = () => {
    const scroll = untracked(stripScroll);
    if (!scroll || leading !== undefined) return;
    placed = untracked(sideScroll).offset;
    scroll.scrollTo({ x: placed, animated: false });
  };
  effect(() => {
    sideScroll();
    stripScroll();
    placeStrip();
  });
  const stripMoved = (offset: number) => {
    if (placed !== null && Math.abs(offset - placed) < 1) return;
    placed = null;
    clearTimeout(leading);
    leading = setTimeout(() => {
      leading = undefined;
      placeStrip();
    }, STRIP_LEADS_MS);
    view?.setSideScroll(offset);
  };
  cleanup(() => clearTimeout(leading));
  const stripColumns = memo((): DiffScrollbarColumn[] => {
    const scroll = stripScroll();
    const sides = split() ? ["deletions", "additions"] : ["unified"];
    const clientWidth = viewerWidth() / sides.length;
    if (!scroll || overflow() <= 1 || clientWidth <= 0) return [];
    return sides.map((id, index) => ({ id, left: index * clientWidth, clientWidth, scrollWidth: clientWidth + overflow(), scroll }));
  });
  const sideStrip = () => overflow() > 1 && viewerWidth() > 0 ? (
    <>
      <View class="absolute top-0 h-0 overflow-hidden" accessibilityElementsHidden style={{ left: 0, width: viewerWidth() / (split() ? 2 : 1), direction: "ltr" }}>
        <Scroll
          horizontal
          scrollbar={false}
          focusable={false}
          ref={(ref: ScrollRef) => stripScroll.set(ref)}
          class="h-px w-full"
          onScroll={(event) => stripMoved(event.offset.x)}
        >
          <View class="h-px shrink-0" style={{ width: viewerWidth() / (split() ? 2 : 1) + overflow() }} />
        </Scroll>
      </View>
      <DiffStickyScrollbar testID={part("side-scroll")} containerRef={strip} columns={stripColumns()} />
    </>
  ) : null;

  const diff = (fills: boolean) => (
    <DiffView
      testID={part("lines")}
      ref={(ref: DiffViewRef) => {
        if (view !== ref) {
          viewportHeight = 0;
          contentHeight.set(null);
          jump = null;
          changes.set(null);
          bounds.set([]);
        }
        view = ref;
        view.setSelectedLines(untracked(commentLines));
      }}
      class={fills ? "min-h-0 w-full flex-1 bg-diff-bg" : "w-full bg-diff-bg"}
      style={fills ? undefined : { height: isUnchanged(source()) ? 0 : contentHeight() ?? estimatedHeight(visibleDiff(), split(), lineHeight()) }}
      oldValue={texts()?.oldValue ?? null}
      newValue={texts()?.newValue ?? null}
      patch={patch()}
      language={large() ? "text" : props.language || props.fileName || "text"}
      ignoreWhitespace={texts()?.ignoreWhitespace ?? false}
      layout={split() ? "split" : "unified"}
      inline={inlineMode()}
      indicators="none"
      contextLines={props.fileDiff ? DIFF_CONTEXT_LINES : FILE_DIFF_CONTEXT_LINES}
      expandAll={texts()?.expandAll ?? false}
      unifiedNumbers="one"
      numberPaddingStart={inlineGutter() ? (2 + gutter().column - gutter().digits) * ch() : undefined}
      numberPaddingEnd={inlineGutter() ? ch() + 2 : undefined}
      textPadding={inlineGutter() ? ch() : undefined}
      topSeparator={false}
      separatorHeight={SEPARATOR_HEIGHT}
      fontSize={fontSize()}
      lineHeight={lineHeight()}
      softWrap={props.wrapLines === true}
      classes={DIFF_CLASSES}
      renderSeparator={renderSeparator}
      renderHunkActions={hunkActions() ? renderHunkActions : undefined}
      hunkActionsHeight={rem(2)}
      marks={marks()}
      annotations={annotations()}
      renderAnnotation={renderAnnotation}
      renderAddAnnotation={comments ? renderAddComment : undefined}
      selectLineOnPress={comments !== null}
      onLineSelectionChange={({ range }) => {
        if (!comments) return;
        pressedLines = range;
        if (range) linesChanged = true;
      }}
      onLineNumberPress={({ line }) => pressLine(line)}
      onStatsChange={() => readChanges(null)}
      onHunkBoundsChange={(event) => readChanges(event.hunkBounds)}
      onSideScroll={fills ? undefined : (event) => sideScroll.set(event)}
      onScroll={(event) => {
        scrollTop = event.offset.y;
        viewportHeight = event.size.height;
        if (!fills) contentHeight.set(event.contentSize.height);
      }}
    />
  );

  return () => {
    if (whitespaceOnly()) {
      return (
        <View testID={props.testID} class="px-3 py-2">
          <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{t("diffView.state.whitespaceOnly")}</Text>
        </View>
      );
    }
    const fills = !inline();
    return (
      <View
        testID={props.testID}
        ref={(ref: ViewRef) => { viewer = ref; }}
        onLayout={({ bounds }) => viewerWidth.set(bounds.size.width)}
        class={fills ? "relative size-full flex-col" : "relative w-full"}
        onMouseMove={(event) => {
          hover(event.position.y);
          if (event.pressedButton !== null) return;
          settleLines();
          linesChanged = false;
        }}
        onMouseUp={settleLines}
        onMouseLeave={() => hovered.set(null)}
      >
        {diff(fills)}
        {fills ? null : sideStrip}
        {reviewUnavailable() ? <Text class="px-3 py-1.5 text-[12.5px] leading-[18px] text-status-warning">{t("review.threadsUnavailable")}</Text> : null}
      </View>
    );
  };
}
