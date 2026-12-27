import { cleanup, computed, effect, keymap, signal, untracked, View } from "nsh";
import type { JSX, ViewRef } from "nsh";
import { Editor } from "nsh/base";
import type { EditorBlock, EditorProps, EditorRef } from "nsh/base";
import { zoomEditorWhile } from "../../lib/zoom";
import { createEditorFind } from "./editor-find";
import type { GitHunks } from "./file-editor-support";
import { createFileKeyboardReveal } from "./file-keyboard-reveal";
import { FindBar } from "./find-bar";
import { GitHunkBlock, gitHunkBlockHeight } from "./git-hunk-block";
import { createMarkdownColors } from "./markdown-colors";
import type { MarkdownLook } from "./markdown-colors";

const DEFAULT_EDITOR_LINE_HEIGHT = 24;
const DEFAULT_EDITOR_FONT_SIZE = 13;
const MARK_HEIGHT_PER_FONT_SIZE = 1.17;
const CONTENT_PADDING = 4;
const GIT_HUNK_BLOCK = "git-hunk";
const EDITOR_CLASSES = {
  searchMatch: "rounded-[2px] border border-interactive-border bg-interactive-selection",
  currentSearchMatch: "border-interactive-border-focus",
  occurrence: "rounded-[2px] bg-surface-foreground/9",
  currentOccurrence: "border border-interactive-border bg-transparent",
  stickyScopes: "border-b border-border/70 bg-syntax-background",
  stickyScopeNumber: "bg-syntax-background text-muted-foreground",
} satisfies NonNullable<EditorProps["classes"]>;

const NO_SCOPES: NonNullable<EditorProps["stickyScopes"]> = [];

type CommentFieldFocus = (field: ViewRef | null) => void;
export type BlockWidgetDef = { afterLine: number; id: string; height: number; content: (onCommentFocus: CommentFieldFocus) => JSX.Element };

function EditorBlockContent(props: {
  widget: BlockWidgetDef;
  focusedComment: () => ViewRef | null;
  setFocusedComment: CommentFieldFocus;
}) {
  let ownField: ViewRef | null = null;
  const release = () => {
    if (ownField && untracked(props.focusedComment) === ownField) props.setFocusedComment(null);
  };
  cleanup(release);
  return props.widget.content((field) => {
    if (field) props.setFocusedComment(field);
    else release();
    ownField = field;
  });
}
type Props = {
  value: string;
  onChange: (value: string) => void;
  onViewReady?: (view: EditorRef) => void;
  onViewDestroy?: () => void;
  readOnly?: boolean;
  detached?: boolean;
  highlightLines?: { start: number; end: number };
  blockWidgets?: readonly BlockWidgetDef[];
  enableSearch?: boolean;
  searchOpen?: boolean;
  onSearchOpenChange?: (open: boolean) => void;
  compactSearch?: boolean;
  label: string;
  language?: string;
  markdownLook?: MarkdownLook;
  lineNumbers?: boolean;
  lineNumberMinWidth?: EditorProps["lineNumberMinWidth"];
  fileChangeGutter?: EditorProps["fileChangeGutter"];
  softWrap?: boolean;
  fontSize?: number;
  lineHeight?: EditorProps["lineHeight"];
  decorations?: EditorProps["decorations"];
  onSelectionChange?: EditorProps["onSelectionChange"];
  onBlur?: () => void;
  onLineNumberPress?: EditorProps["onLineNumberPress"];
  diagnostics?: EditorProps["diagnostics"];
  /** The file editor turns these on (React adds bracket aids and indent guides, and folding off phones); other editors keep them off. */
  folding?: boolean;
  foldGutterWidth?: EditorProps["foldGutterWidth"];
  indentGuides?: boolean;
  autoClose?: boolean;
  highlightOccurrences?: boolean;
  stickyScopes?: EditorProps["stickyScopes"];
  altBlockSelection?: boolean;
  bracketColors?: { matching: string; unmatched: string };
  gitHunks?: GitHunks;
  onDefinitionRequest?: EditorProps["onDefinitionRequest"];
  classes?: EditorProps["classes"];
  styles?: EditorProps["styles"];
  class?: string;
  testID?: string;
};

export function CodeMirrorEditor(props: Props) {
  let editor: EditorRef | undefined;
  const focusWithin = signal(false);
  zoomEditorWhile(focusWithin);
  const editorFocused = signal(false);
  const focusedComment = signal<ViewRef | null>(null);
  const lineHeight = () => props.lineHeight ?? DEFAULT_EDITOR_LINE_HEIGHT;
  const keyboardReveal = createFileKeyboardReveal(
    () => editor,
    () => editorFocused() && !props.detached,
    () => props.detached ? null : focusedComment(),
    lineHeight,
  );
  const openHunk = computed(() => props.gitHunks?.open() ?? null);
  const hunkTakesEscape = computed(() => editorFocused() && !props.detached && openHunk() !== null);
  effect(() => {
    if (!hunkTakesEscape()) return;
    return keymap.bind("escape", () => props.gitHunks?.close(), { forFocus: true, overFocused: true, when: "always" });
  });
  const leaveHunk = () => {
    props.gitHunks?.close();
    editor?.focus();
  };
  const revertHunk = () => {
    const edit = props.gitHunks?.revertEdit();
    if (edit) editor?.edit([edit]);
    leaveHunk();
  };
  const find = createEditorFind({
    editor: () => editor,
    text: () => props.value,
    enabled: () => props.enableSearch !== false,
    compact: () => props.compactSearch === true,
    controlled: () => props.searchOpen,
    active: () => focusWithin() && !props.detached,
    escapeTaken: hunkTakesEscape,
    onOpenChange: (open) => props.onSearchOpenChange?.(open),
  });
  cleanup(() => props.onViewDestroy?.());
  const parseMarkdown = createMarkdownColors();
  const markdown = computed(() => props.language === "markdown" ? parseMarkdown(props.value, props.markdownLook ?? "source") : undefined);
  const decorations = () => {
    const colors = markdown();
    return colors ? [...colors, ...(props.decorations ?? [])] : props.decorations;
  };
  const marks = () => {
    const range = props.highlightLines;
    if (!range) return decorations();
    const start = Math.max(1, range.start) - 1;
    const end = Math.min(props.value.split("\n").length, Math.max(range.start, range.end, 1)) - 1;
    if (end < start) return decorations();
    return [...(decorations() ?? []), {
      range: { start: { line: start, column: 0 }, end: { line: end, column: Number.MAX_SAFE_INTEGER } },
      lineClass: "bg-interactive-selection",
    }];
  };
  const widgets = () => {
    if (!props.blockWidgets?.length) return [];
    const lines = props.value.split("\n").length;
    return props.blockWidgets.filter(w => w.afterLine >= 1 && w.afterLine <= lines);
  };
  const blocks = (): EditorBlock[] => {
    const comments = widgets().map((w) => ({ id: w.id, height: w.height, line: w.afterLine - 1 }));
    const hunk = openHunk();
    if (!hunk) return comments;
    return [{ id: GIT_HUNK_BLOCK, height: gitHunkBlockHeight(hunk, lineHeight()), line: hunk.afterLine - 1, placement: hunk.above ? "above" : "below" }, ...comments];
  };
  const hunkBlock = () => {
    const hunk = openHunk();
    return hunk && props.gitHunks ? (
      <GitHunkBlock hunk={hunk} canRevert={!props.readOnly} fontSize={fontSize()} lineHeight={lineHeight()} removedColor={props.gitHunks.removedColor()}
        onRevert={revertHunk} onClose={leaveHunk} />
    ) : null;
  };
  const fontSize = () => props.fontSize ?? DEFAULT_EDITOR_FONT_SIZE;
  const styles = (): EditorProps["styles"] => {
    const height = Math.round(fontSize() * MARK_HEIGHT_PER_FONT_SIZE);
    const mark = { height, marginTop: (lineHeight() - height) / 2 };
    const brackets = props.bracketColors && {
      matchingBracket: { ...mark, borderWidth: 0, backgroundColor: props.bracketColors.matching },
      unmatchedBracket: { ...mark, backgroundColor: props.bracketColors.unmatched },
    };
    const marked = { ...props.styles, searchMatch: mark, occurrence: mark, ...brackets };
    const space = find.space();
    if (!space) return marked;
    return { ...marked, content: { ...props.styles?.content, paddingVertical: undefined, paddingTop: space, paddingBottom: CONTENT_PADDING } };
  };
  return (
    <View class={`${props.detached ? "hidden" : "relative flex-1"} min-h-0 ${props.class ?? ""}`}
      onFocusIn={() => focusWithin.set(true)} onFocusOut={() => focusWithin.set(false)}>
      {find.visible() ? <FindBar search={find.search()} count={find.count()} replacement={find.replacement()} readOnly={props.readOnly} compact={props.compactSearch}
        onSearch={find.search.set} onReplacement={find.replacement.set} onStep={find.step} onSelectAll={find.selectAll}
        onReplace={find.replace} onReplaceAll={find.replaceAll} onClose={find.close}
        onFindFocus={find.findFocused.set} findRef={find.setField} onHeight={find.barHeight.set} /> : null}
      <Editor testID={props.testID} accessibilityLabel={props.label} value={props.value}
        ref={view => { editor = view; props.onViewReady?.(view); }}
        class="flex-1 min-h-0 bg-syntax-background" readOnly={props.readOnly}
        language={props.language} fontSize={fontSize()} lineHeight={lineHeight()}
        lineNumbers={props.lineNumbers ?? true} lineNumberMinWidth={props.lineNumberMinWidth}
        fileChangeGutter={props.fileChangeGutter}
        folding={props.folding ?? false} foldGutterWidth={props.foldGutterWidth}
        indentGuides={props.indentGuides ?? false} autoClose={props.autoClose ?? false}
        highlightOccurrences={props.highlightOccurrences ?? false} stickyScopes={props.stickyScopes ?? NO_SCOPES}
        altBlockSelection={props.altBlockSelection ?? false}
        changeGutterPresses={props.gitHunks !== undefined} onChangeGutterPress={({ line }) => props.gitHunks?.toggleAt(line)}
        classes={{ ...EDITOR_CLASSES, ...props.classes }} styles={styles()}
        activeLine={false} softWrap={props.softWrap} tabSize={2} hardTabs={false} scrollBeyondLastLine={keyboardReveal.extraRows()}
        decorations={marks()}
        diagnostics={props.diagnostics} onDefinitionRequest={props.onDefinitionRequest}
        onLineNumberPress={props.onLineNumberPress}
        onFocus={() => editorFocused.set(true)} onBlur={() => { editorFocused.set(false); props.onBlur?.(); }}
        onSelectionChange={(event) => {
          props.onSelectionChange?.(event);
          find.selected(event.selections);
          keyboardReveal.request();
        }}
        search={find.engineSearch()}
        blocks={blocks()}
        renderBlock={(block) => {
          if (block.id === GIT_HUNK_BLOCK) return () => hunkBlock();
          const widget = props.blockWidgets?.find((item) => item.id === block.id);
          return widget ? <EditorBlockContent widget={widget} focusedComment={focusedComment} setFocusedComment={focusedComment.set} /> : null;
        }}
        onChange={e => { if (e.value !== props.value && !props.readOnly) props.onChange(e.value); }}
      />
    </View>
  );
}
