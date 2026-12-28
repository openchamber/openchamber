import { computed, effect, keymap, signal, untracked, View } from "nsh";
import type { ViewRef } from "nsh";
import { Editor } from "nsh/base";
import type { EditorRef, EditorSelection } from "nsh/base";

import { reportKeyboard, reportLettersTaken } from "../host/focus";
import { activeNoteLines, normalizeNoteValue, NOTE_FONT_SIZE, noteDecorations } from "./note-editor.marks";
import type { NoteMarkdownSyntax } from "./note-editor.marks";

export type NoteEditorProps = {
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  ariaLabel: string;
  maxLength: number;
  markdownSyntax?: NoteMarkdownSyntax;
  testID?: string;
};

const SANS = "-apple-system, BlinkMacSystemFont, \"Segoe UI\", system-ui, sans-serif";

export function NoteEditor(props: NoteEditorProps) {
  let editor: EditorRef | undefined;
  const { value: initialValue, ariaLabel, maxLength } = untracked(() => ({
    value: props.value,
    ariaLabel: props.ariaLabel,
    maxLength: props.maxLength,
  }));
  const initial = normalizeNoteValue(initialValue);
  const text = signal(initial);
  const focused = signal(false);
  reportKeyboard(focused);
  reportLettersTaken(focused);
  const selections = signal<readonly EditorSelection[]>([
    { anchor: { line: 0, column: 0 }, head: { line: 0, column: 0 } },
  ]);

  effect(() => {
    const value = normalizeNoteValue(props.value);
    untracked(() => {
      if (text() === value || value.length > maxLength) return;
      text.set(value);
      editor?.setValue(value);
      props.onChange(value);
    });
  });

  const decorations = computed(() => {
    const syntax = props.markdownSyntax;
    return syntax?.value === text() ? noteDecorations(syntax, activeNoteLines(focused(), selections())) : [];
  });

  const focusEnd = () => {
    const lines = untracked(text).split("\n");
    const end = { line: lines.length - 1, column: lines[lines.length - 1].length };
    editor?.focus();
    editor?.setSelections([{ anchor: end, head: end }]);
  };

  let before: ViewRef | undefined;
  let after: ViewRef | undefined;
  const leaving = signal(false);
  const leave = (exit: ViewRef | undefined) => {
    leaving.set(true);
    exit?.focus();
  };
  effect(() => {
    if (!focused()) return;
    const bindings = [
      keymap.bind("tab", () => leave(after), { when: "always", overFocused: true, passThrough: true }),
      keymap.bind("shift+tab", () => leave(before), { when: "always", overFocused: true, passThrough: true }),
    ];
    return () => bindings.forEach((unbind) => unbind());
  });

  return (
    <View testID={props.testID} class="relative h-full min-h-0 cursor-text" focusable={false} onPress={focusEnd}>
      <View ref={(ref) => { before = ref; }} focusable={leaving()} onBlur={() => leaving.set(false)} class="absolute" />
      <Editor
        testID={props.testID ? `${props.testID}-editor` : undefined}
        ref={(ref) => {
          editor = ref;
        }}
        defaultValue={initial}
        accessibilityLabel={ariaLabel}
        language="markdown"
        highlighting={false}
        fontFamily={SANS}
        fontSize={NOTE_FONT_SIZE}
        lineHeight={22.4}
        softWrap
        tabSize={4}
        lineNumbers={false}
        folding={false}
        indentGuides={false}
        autoClose={false}
        autoIndent={false}
        activeLine={false}
        scrollBeyondLastLine={false}
        decorations={decorations()}
        classes={{ content: "px-0 pt-0 pb-8", caret: "bg-foreground" }}
        class="h-full min-h-0 bg-transparent text-foreground"
        onSelectionChange={({ selections: next }) => selections.set(next)}
        onFocus={() => focused.set(true)}
        onBlur={() => {
          focused.set(false);
          props.onBlur();
        }}
        onChange={({ value }) => {
          if (value === text()) return;
          if (value.length > maxLength) {
            editor?.setValue(text());
            return;
          }
          text.set(value);
          props.onChange(value);
        }}
      />
      <View ref={(ref) => { after = ref; }} focusable={leaving()} onBlur={() => leaving.set(false)} class="absolute" />
    </View>
  );
}
