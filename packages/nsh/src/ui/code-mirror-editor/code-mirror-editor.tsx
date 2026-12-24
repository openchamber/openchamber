import { cleanup, effect, keymap, signal, Text, untracked, View } from "nsh";
import type { JSX, ViewRef } from "nsh";
import { Editor } from "nsh/base";
import type { EditorProps, EditorRef, EditorSearch, EditorSearchResult } from "nsh/base";
import { memo } from "../../state/bind";
import { Input } from "../input/input";
import { createFileKeyboardReveal } from "./file-keyboard-reveal";

const DEFAULT_EDITOR_LINE_HEIGHT = 24;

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
type SearchLabel = "find" | "next" | "previous" | "replace" | "replaceAll" | "close" | "caseSensitive" | "wholeWord" | "regex";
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
  labels: Record<SearchLabel, string>;
  label: string;
  language?: string;
  lineNumbers?: boolean;
  lineNumberMinWidth?: EditorProps["lineNumberMinWidth"];
  fileChangeGutter?: EditorProps["fileChangeGutter"];
  softWrap?: boolean;
  fontSize?: number;
  lineHeight?: EditorProps["lineHeight"];
  decorations?: EditorProps["decorations"];
  onSelectionChange?: EditorProps["onSelectionChange"];
  onLineNumberPress?: EditorProps["onLineNumberPress"];
  diagnostics?: EditorProps["diagnostics"];
  /** The file editor turns these on (React adds bracket aids and indent guides, and folding off phones); other editors keep them off. */
  folding?: boolean;
  foldGutterWidth?: EditorProps["foldGutterWidth"];
  indentGuides?: boolean;
  autoClose?: boolean;
  onDefinitionRequest?: EditorProps["onDefinitionRequest"];
  classes?: EditorProps["classes"];
  styles?: EditorProps["styles"];
  class?: string;
  testID?: string;
};

export function CodeMirrorEditor(props: Props) {
  let editor: EditorRef | undefined;
  const searchOpen = signal(false);
  const focusWithin = signal(false);
  const editorFocused = signal(false);
  const focusedComment = signal<ViewRef | null>(null);
  const lineHeight = () => props.lineHeight ?? DEFAULT_EDITOR_LINE_HEIGHT;
  const keyboardReveal = createFileKeyboardReveal(
    () => editor,
    () => editorFocused() && !props.detached,
    () => props.detached ? null : focusedComment(),
    lineHeight,
  );
  const search = signal<EditorSearch>({ query: "" });
  const replacement = signal("");
  const result = signal<EditorSearchResult>({ count: 0 });
  const findFocused = signal(false);
  const visible = memo(() => props.enableSearch !== false && (props.searchOpen ?? searchOpen()));
  let findInputRef: { focus: () => void } | null = null;
  effect(() => {
    if (!visible()) return;
    const timer = setTimeout(() => findInputRef?.focus(), 0);
    return () => clearTimeout(timer);
  });
  const toggle = (open: boolean) => {
    searchOpen.set(open);
    props.onSearchOpenChange?.(open);
    if (!open) editor?.focus();
  };
  effect(() => {
    if (!focusWithin() || props.detached || props.enableSearch === false) return;
    const bindings = [keymap.bind("mod+f", () => toggle(true), { forFocus: true })];
    if (visible()) bindings.push(keymap.bind("escape", () => toggle(false), { forFocus: true, when: "always" }));
    return () => bindings.forEach(remove => remove());
  });
  cleanup(() => props.onViewDestroy?.());
  const marks = () => {
    const range = props.highlightLines;
    if (!range) return props.decorations;
    const start = Math.max(1, range.start) - 1;
    const end = Math.min(props.value.split("\n").length, Math.max(range.start, range.end, 1)) - 1;
    if (end < start) return props.decorations;
    return [...(props.decorations ?? []), {
      range: { start: { line: start, column: 0 }, end: { line: end, column: Number.MAX_SAFE_INTEGER } },
      lineClass: "bg-interactive-selection",
    }];
  };
  const widgets = () => {
    if (!props.blockWidgets?.length) return [];
    const lines = props.value.split("\n").length;
    return props.blockWidgets.filter(w => w.afterLine >= 1 && w.afterLine <= lines);
  };
  const iconButton = (label: string, glyph: string, run: () => void, fontSize = 15) => (
    <View role="button" accessibilityLabel={label} onPress={run}
      class="h-[26px] w-[26px] shrink-0 flex-row items-center justify-center rounded-[4px] hover:bg-interactive-hover active:bg-interactive-active"
      style={{ marginRight: 0.6 }}>
      <Text class="text-muted-foreground" style={{ fontSize, lineHeight: fontSize }}>{glyph}</Text>
    </View>
  );
  const flagButton = (flag: "caseSensitive" | "regex" | "wholeWord", glyph: string, label: string, fontSize = 12, mono = false, underline = false) => {
    const on = !!search()[flag];
    return (
      <View role="button" accessibilityLabel={label} accessibilityState={{ pressed: on }}
        onPress={() => search.set({ ...search(), [flag]: !search()[flag] })}
        class={`h-[26px] w-[26px] shrink-0 flex-row items-center justify-center rounded-[4px] border hover:bg-interactive-hover ${on ? "bg-interactive-hover border-interactive-border" : "border-transparent"}`}
        style={{ marginRight: 6.24 }}>
        <Text class="text-muted-foreground" style={{ fontSize, lineHeight: fontSize, fontWeight: 600, fontFamily: mono ? "monospace" : undefined, textDecorationLine: underline ? "underline" : undefined }}>{glyph}</Text>
      </View>
    );
  };
  const fieldStyle = {
    width: 246, height: 26, flexShrink: 0, paddingLeft: 0, paddingRight: 0,
    borderWidth: 1, borderStyle: "solid" as const, borderRadius: 6,
    marginRight: 7.2,
  };
  const fieldInputStyle = { height: 24, paddingLeft: 8, paddingRight: 8, fontSize: 12, lineHeight: 12 };
  return (
    <View class={`${props.detached ? "hidden" : "flex-1"} min-h-0 ${props.class ?? ""}`}
      onFocusIn={() => focusWithin.set(true)} onFocusOut={() => focusWithin.set(false)}>
      {visible() ? <View class="w-[398px] rounded-[10px] border border-interactive-border bg-surface-elevated/85" style={{ padding: 4, marginTop: 5.4, marginBottom: 1 }}>
        <View class="flex-row items-center" style={{ height: 30.8 }}>
          <Input bare size="compact" class={`border bg-surface-elevated ${findFocused() ? "border-interactive-border-focus" : "border-interactive-border"}`} style={fieldStyle} inputStyle={fieldInputStyle}
            inputClass="text-surface-elevated-foreground placeholder:text-muted-foreground" value={search().query} label="Find" placeholder="Find"
            inputRef={(node) => { findInputRef = node; }}
            onFocus={() => findFocused.set(true)} onBlur={() => findFocused.set(false)}
            onChange={query => search.set({ ...search(), query })} onSubmit={() => editor?.run("findNext")} />
          {flagButton("caseSensitive", "Aa", "match case")}
          {flagButton("regex", ".*", "regexp", 13, true)}
          {flagButton("wholeWord", "ab", "by word", 12, false, true)}
          <View role="button" accessibilityLabel="close" onPress={() => toggle(false)}
            class="h-[26px] w-[26px] shrink-0 flex-row items-center justify-center rounded-[4px] hover:bg-interactive-hover"
            style={{ marginLeft: "auto", marginRight: 4 }}>
            <Text class="text-muted-foreground" style={{ fontSize: 16, lineHeight: 16 }}>×</Text>
          </View>
        </View>
        {props.readOnly ? null : <View class="flex-row items-center" style={{ height: 30.4 }}>
          <Input bare size="compact" class="border border-interactive-border bg-surface-elevated" style={fieldStyle} inputStyle={fieldInputStyle}
            inputClass="text-surface-elevated-foreground placeholder:text-muted-foreground" label="Replace" placeholder="Replace" value={replacement()} onChange={replacement.set} />
          {iconButton("previous", "↑", () => editor?.run("findPrevious"))}
          {iconButton("next", "↓", () => editor?.run("findNext"))}
          {iconButton("all", "≡", () => { const query = search().query; if (query) { /* select all matches is handled by editor search */ } }, 17)}
          {iconButton("replace", "⇄", () => editor?.replace(replacement()))}
          {iconButton("replace all", "⇉", () => { void editor?.replaceAll(replacement()); })}
        </View>}
      </View> : null}
      <Editor testID={props.testID} accessibilityLabel={props.label} value={props.value}
        ref={view => { editor = view; props.onViewReady?.(view); }}
        class="flex-1 min-h-0 bg-syntax-background" readOnly={props.readOnly}
        language={props.language} fontSize={props.fontSize ?? 13} lineHeight={lineHeight()}
        lineNumbers={props.lineNumbers ?? true} lineNumberMinWidth={props.lineNumberMinWidth}
        fileChangeGutter={props.fileChangeGutter}
        folding={props.folding ?? false} foldGutterWidth={props.foldGutterWidth}
        indentGuides={props.indentGuides ?? false} autoClose={props.autoClose ?? false}
        classes={props.classes} styles={props.styles}
        activeLine={false} softWrap={props.softWrap} tabSize={2} hardTabs={false} scrollBeyondLastLine={keyboardReveal.extraRows()}
        decorations={marks()}
        diagnostics={props.diagnostics} onDefinitionRequest={props.onDefinitionRequest}
        onLineNumberPress={props.onLineNumberPress}
        onFocus={() => editorFocused.set(true)} onBlur={() => editorFocused.set(false)}
        onSelectionChange={(event) => {
          props.onSelectionChange?.(event);
          keyboardReveal.request();
        }}
        search={visible() ? search() : null} onSearchChange={e => result.set(e.result)}
        blocks={widgets().map(w => ({ id: w.id, height: w.height, line: w.afterLine - 1 }))}
        renderBlock={(block) => {
          const widget = props.blockWidgets?.find((item) => item.id === block.id);
          return widget ? <EditorBlockContent widget={widget} focusedComment={focusedComment} setFocusedComment={focusedComment.set} /> : null;
        }}
        onChange={e => { if (e.value !== props.value && !props.readOnly) props.onChange(e.value); }}
      />
    </View>
  );
}
