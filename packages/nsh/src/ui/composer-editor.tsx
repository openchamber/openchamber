import { cleanup, colorScheme, computed, effect, keymap, platform, signal, Text, untracked, View } from "nsh";
import type { InputRef, PasteEvent } from "nsh";
import { Input } from "nsh/base";
import type { InputDecoration } from "nsh/base";
import { ComposerLanguage } from "openchamber-native";
import type { ComposerLanguageContext } from "@/components/chat/composer/language/tokenize";

import { cx } from "./class-names";
import { decorationsFor } from "./composer/decorations";
import { CARET_SCALE, EDITOR_COLORS } from "./composer/field-colors";
import { cardTakesKey } from "./permission-keys";
import { fieldAutoCorrect } from "./spelling";

export interface ComposerSelection {
  start: number;
  end: number;
}

export interface ComposerChange {
  value: string;
  selection: ComposerSelection;
  fromPaste: boolean;
  insertedText: string;
  fromValueProp: boolean;
}

export interface ComposerKeyEvent {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
  propagationStopped: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}

export interface ComposerPasteEvent extends PasteEvent {
  defaultPrevented: boolean;
  preventDefault(): void;
}

export interface ComposerEditorHandle {
  focus(options?: { preventScroll?: boolean }): void;
  blur(): void;
  isFocused(): boolean;
  getValue(): string;
  getSelection(): ComposerSelection;
  setSelection(start: number, end?: number): void;
  selectAll(): void;
  insertText(text: string): void;
  replaceRange(from: number, to: number, text: string, selectionStart?: number, selectionEnd?: number): void;
  caretCoords(position?: number): { top: number; bottom: number; left: number } | null;
  getScrollDOM(): null;
}

export type ComposerEditorKey = "enter" | "shift+enter" | "mod+enter" | "ctrl+enter" | "ctrl+n" | "ctrl+p" | "alt+enter" | "escape" | "tab" | "shift+tab" | "up" | "down";

export type ComposerAutoCorrect = "on" | "off";

export interface ComposerEditorProps {
  value: string;
  valueRevision?: number;
  historyRevision?: number;
  onChange: (change: ComposerChange) => void;
  onSelectionChange?: (selection: ComposerSelection) => void;
  onKeyDown?: (event: ComposerKeyEvent) => boolean;
  interceptKeys?: readonly ComposerEditorKey[];
  passTab?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
  onPaste?: (event: ComposerPasteEvent) => void;
  languageContext: ComposerLanguageContext;
  placeholder?: string;
  editable?: boolean;
  spellCheck?: boolean;
  returnKeySends?: boolean;
  autoCorrect?: ComposerAutoCorrect;
  autoCapitalize?: "none" | "sentences";
  fillContainer?: boolean;
  maxLines?: number;
  initialLineHeight?: number;
  class?: string;
  contentClassName?: string;
  ref?: (handle: ComposerEditorHandle) => void;
  "aria-label"?: string;
  testID?: string;
}

const DEFAULT_KEYS: readonly ComposerEditorKey[] = ["enter", "shift+enter", "mod+enter", "ctrl+enter", "alt+enter", "escape"];
export const INLINE_PICKER_KEYS: readonly ComposerEditorKey[] = [...DEFAULT_KEYS, "tab", "up", "down", "ctrl+n", "ctrl+p"];
const NEWLINE_KEYS = new Set<ComposerEditorKey>(["enter", "shift+enter", "mod+enter", "ctrl+enter", "alt+enter"]);
const DEFAULT_LINE_HEIGHT = 21;
const CHIP_FONT_SIZE = 14;
const DECORATED = /[@`[*_!#>~$¥￥＄+/-]|[0-9][.)]/;

const KEY_NAMES = {
  enter: "Enter",
  "shift+enter": "Enter",
  "mod+enter": "Enter",
  "ctrl+enter": "Enter",
  "alt+enter": "Enter",
  escape: "Escape",
  tab: "Tab",
  "shift+tab": "Tab",
  up: "ArrowUp",
  down: "ArrowDown",
  "ctrl+n": "n",
  "ctrl+p": "p",
} satisfies Record<ComposerEditorKey, string>;

const keyEvent = (keystroke: ComposerEditorKey): ComposerKeyEvent => {
  const event: ComposerKeyEvent = {
    key: KEY_NAMES[keystroke],
    shiftKey: keystroke.startsWith("shift+"),
    ctrlKey: keystroke.startsWith("ctrl+"),
    metaKey: keystroke === "mod+enter",
    altKey: keystroke === "alt+enter",
    defaultPrevented: false,
    propagationStopped: false,
    preventDefault: () => {
      event.defaultPrevented = true;
    },
    stopPropagation: () => {
      event.propagationStopped = true;
    },
  };
  return event;
};

export const insertedBetween = (before: string, after: string) => {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1;
  let end = 0;
  while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1;
  return { start, text: after.slice(start, after.length - end) };
};

const languageOf = (context: ComposerLanguageContext, mentions: readonly string[]) => ({
  shell: context.inputMode === "shell",
  agents: [...context.knownAgentNames].map((name) => name.toLowerCase()),
  mentions: [...mentions],
  commands: [...context.knownSlashNames].map((name) => name.toLowerCase()),
  skills: [...(context.knownSkillNames ?? [])].map((name) => name.toLowerCase()),
  snippets: [...context.knownSnippetTriggers].map((name) => name.toLowerCase()),
  attachments: [...context.attachmentFilenames],
  missing: [...(context.missingAttachments?.names ?? [])],
  sessions: [],
});

export function ComposerEditor(props: ComposerEditorProps) {
  let input: InputRef | undefined;
  let current = props.value;
  let selection: ComposerSelection = { start: props.value.length, end: props.value.length };
  let pasting = false;
  const caret = signal<{ top: number; bottom: number; left: number } | null>(null);
  const focused = signal(false);
  const composing = signal(false);
  const contentHeight = signal(props.initialLineHeight ?? DEFAULT_LINE_HEIGHT);
  const lineHeight = signal(props.initialLineHeight ?? DEFAULT_LINE_HEIGHT);
  const decorations = signal<InputDecoration[]>([]);
  const bindings: (() => void)[] = [];

  const decorate = (text: string) => {
    if (!DECORATED.test(text)) {
      if (untracked(decorations).length > 0) decorations.set([]);
      return;
    }
    const reading = ComposerLanguage.read(text, languageOf(props.languageContext, [...props.languageContext.confirmedMentions]));
    decorations.set(decorationsFor(reading, text, { fontSize: CHIP_FONT_SIZE, light: colorScheme() === "light", pressable: () => false }));
  };

  effect(() => {
    const value = props.value;
    void props.valueRevision;
    void props.languageContext;
    if (value !== current) {
      current = value;
      selection = { start: value.length, end: value.length };
    }
    decorate(current);
  });

  const insert = (text: string) => {
    if (props.editable === false) return;
    input?.insertText(text);
  };

  const runKey = (keystroke: ComposerEditorKey) => {
    const event = keyEvent(keystroke);
    const handled = props.onKeyDown?.(event) ?? false;
    if (handled || event.defaultPrevented) return;
    if (NEWLINE_KEYS.has(keystroke)) insert("\n");
  };

  const release = () => {
    bindings.splice(0).forEach((remove) => remove());
  };
  cleanup(release);
  const bind = () => {
    release();
    if (composing()) return;
    const keys = props.interceptKeys ?? DEFAULT_KEYS;
    const table: Record<string, () => void> = {};
    const options = { when: "always", forFocus: true, overFocused: true, repeat: true } as const;
    for (const keystroke of keys) {
      if (NEWLINE_KEYS.has(keystroke) && cardTakesKey(keystroke)) continue;
      if (keystroke === "tab" && props.passTab) bindings.push(keymap.bind("tab", () => runKey("tab"), { ...options, passThrough: true }));
      else table[keystroke] = () => runKey(keystroke);
    }
    bindings.push(keymap.bind(table, options));
  };
  effect(() => {
    void props.interceptKeys;
    void props.passTab;
    composing();
    for (const keystroke of NEWLINE_KEYS) cardTakesKey(keystroke);
    if (untracked(focused)) untracked(bind);
  });

  const handle: ComposerEditorHandle = {
    focus: () => input?.focus(),
    blur: () => input?.blur(),
    isFocused: () => untracked(focused),
    getValue: () => current,
    getSelection: () => ({ ...selection }),
    setSelection: (start, end = start) => {
      const max = current.length;
      const anchor = Math.min(Math.max(start, 0), max);
      const head = Math.min(Math.max(end, 0), max);
      selection = { start: Math.min(anchor, head), end: Math.max(anchor, head) };
      input?.setSelection(anchor, head);
    },
    selectAll: () => handle.setSelection(0, current.length),
    insertText: (text) => {
      if (text) insert(text);
    },
    replaceRange: (from, to, text, selectionStart, selectionEnd = selectionStart) => {
      handle.setSelection(from, to);
      insert(text);
      if (selectionStart !== undefined) handle.setSelection(selectionStart, selectionEnd);
    },
    caretCoords: (position) => (position === undefined || position === selection.end ? caret() : null),
    getScrollDOM: () => null,
  };
  props.ref?.(handle);

  const height = computed(() => Math.min(Math.max(contentHeight(), lineHeight()), lineHeight() * (props.maxLines ?? 8)));

  // One tree for the editor's whole life: drawing it again would replace the field and drop its focus.
  return (
    <View testID={props.testID} class={cx("relative w-full", props.fillContainer && "min-h-0 flex-1 flex-col")}>
      {/* A native field hides its own placeholder with the first letter; one drawn here would wait for the app.
      An empty web field with decorations shows none, so the web draws it. */}
      <If when={platform.os === "web" && props.placeholder && (props.value ?? "") === ""}>
        <View class="pointer-events-none absolute inset-0 justify-center ps-px pe-3">
          <Text class={cx("text-surface-muted-foreground opacity-60", props.class)}>{props.placeholder}</Text>
        </View>
      </If>
      <Input
        ref={(ref) => {
          input = ref;
        }}
        testID={props.testID ? `${props.testID}-input` : undefined}
        multiline
        caretScale={CARET_SCALE}
        value={props.value}
        decorations={decorations()}
        placeholder={platform.os === "web" ? undefined : props.placeholder}
        accessibilityLabel={props["aria-label"] ?? props.placeholder}
        readonly={props.editable === false}
        autoCorrect={fieldAutoCorrect(props.spellCheck, props.autoCorrect)}
        autoCapitalize={props.autoCapitalize === "sentences" ? "sentences" : "none"}
        returnKeyType={props.returnKeySends ? "send" : undefined}
        submitBehavior={props.returnKeySends ? "submit" : "newline"}
        pasteBehavior="report"
        scrollbar={contentHeight() > height()}
        class={cx(
          "w-full pl-px pr-3",
          EDITOR_COLORS,
          props.class,
          props.contentClassName,
        )}
        style={props.fillContainer ? { flexGrow: 1 } : { height: height() }}
        onFocus={() => {
          focused.set(true);
          bind();
          props.onFocus?.();
        }}
        onBlur={() => {
          focused.set(false);
          composing.set(false);
          release();
          props.onBlur?.();
        }}
        onCompositionChange={(event) => composing.set(event.composing)}
        onSubmit={() => { if (!untracked(composing)) runKey("enter"); }}
        onChange={({ value }) => {
          const inserted = insertedBetween(current, value);
          const caretAt = inserted.start + inserted.text.length;
          selection = { start: caretAt, end: caretAt };
          current = value;
          decorate(value);
          const fromPaste = pasting;
          pasting = false;
          props.onChange({ value, selection: { ...selection }, fromPaste, insertedText: inserted.text, fromValueProp: false });
        }}
        onSelectionChange={(range) => {
          selection = { start: range.start, end: range.end };
          props.onSelectionChange?.({ ...selection });
        }}
        onCaretMove={({ pageBounds }) => {
          caret.set({ top: pageBounds.origin.y, bottom: pageBounds.origin.y + pageBounds.size.height, left: pageBounds.origin.x });
          if (pageBounds.size.height > 0) lineHeight.set(pageBounds.size.height);
        }}
        onContentSizeChange={({ size }) => contentHeight.set(size.height)}
        onPaste={(event) => {
          const paste: ComposerPasteEvent = {
            ...event,
            defaultPrevented: false,
            preventDefault: () => {
              paste.defaultPrevented = true;
            },
          };
          props.onPaste?.(paste);
          if (paste.defaultPrevented || !event.text) return;
          pasting = true;
          insert(event.text);
        }}
      />
    </View>
  );
}
