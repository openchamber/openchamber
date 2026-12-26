import { colorScheme, effect, platform, signal, Text, View } from "nsh";

import type { ComposerLanguageContext } from "@/components/chat/composer/language/tokenize";

import { direction } from "../lib/i18n";
import { cx } from "./class-names";
import { ComposerEditor, INLINE_PICKER_KEYS } from "./composer-editor";
import type { ComposerChange, ComposerEditorHandle, ComposerKeyEvent, ComposerSelection } from "./composer-editor";
import { emojiInlinePicker } from "./emoji-inline-picker";
import { FieldEdges } from "./input/input";
import { useInlinePicker } from "./use-inline-picker";

export type ReferenceMarkdownEditorProps = {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  placeholder: string;
  disabled?: boolean;
  autoFocus?: boolean;
  field?: boolean;
  accessibilityLabel?: string;
  themeVariant?: "light" | "dark";
  testID?: string;
};

const NO_NAMES: ReadonlySet<string> = new Set();

const REFERENCE_EDITOR_MAX_LINES = 12;

const FIELD_RADIUS = 12;

const EMOJI_ONLY = [emojiInlinePicker];

const FIELD_CLASS =
  "group relative rounded-[12px] bg-field-bg text-surface-elevated-foreground shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)] hover:bg-field-bg-hover focus-within:hover:bg-field-bg min-h-20 ps-3 pe-2.5 py-2.5";

const EDITOR_CLASS = "text-[14px] leading-[21px]";

export function ReferenceMarkdownEditor(props: ReferenceMarkdownEditorProps) {
  const editor = signal<ComposerEditorHandle | null>(null);
  const emojiPicker = useInlinePicker({
    pickers: EMOJI_ONLY,
    getText: () => editor()?.getValue() ?? "",
    getCaret: () => editor()?.getSelection().start ?? 0,
    replaceRange: (from: number, to: number, insert: string) => {
      editor()?.replaceRange(from, to, insert);
      editor()?.focus();
    },
    caretCoords: (position: number) => editor()?.caretCoords(position) ?? null,
    rightToLeft: direction() === "rtl",
  });
  const variant = () => props.themeVariant ?? (colorScheme() === "light" ? "light" : "dark");
  const languageContext = (): ComposerLanguageContext => ({
    inputMode: "normal",
    knownAgentNames: NO_NAMES,
    confirmedMentions: NO_NAMES,
    knownSlashNames: NO_NAMES,
    knownSnippetTriggers: NO_NAMES,
    attachmentFilenames: [],
    fileIconVariant: variant(),
  });

  effect(() => {
    if (!props.autoFocus) return;
    const handle = editor();
    if (!handle) return;
    handle.focus({ preventScroll: true });
    handle.setSelection(handle.getValue().length);
  });

  const handleKeyDown = (event: ComposerKeyEvent): boolean => {
    if (emojiPicker.handleKeyDown(event)) return true;
    if (event.key === "Escape") {
      event.preventDefault();
      props.onCancel();
      return true;
    }
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      props.onSubmit();
      return true;
    }
    return false;
  };

  const field = () => props.field === true;
  const paintsPlaceholder = () => field() && platform.os === "web";
  const disabled = () => props.disabled === true;

  const composer = () => (
    <ComposerEditor
      ref={(handle: ComposerEditorHandle) => editor.set(handle)}
      value={props.value}
      languageContext={languageContext()}
      onChange={(change: ComposerChange) => {
        props.onChange(change.value);
        emojiPicker.sync(change.value, change.selection.start, !change.fromPaste && !change.fromValueProp);
      }}
      onSelectionChange={(selection: ComposerSelection) => emojiPicker.sync(editor()?.getValue() ?? props.value, selection.start, false)}
      onKeyDown={handleKeyDown}
      interceptKeys={emojiPicker.isOpen() ? INLINE_PICKER_KEYS : undefined}
      passTab={emojiPicker.passesTab()}
      editable={!disabled()}
      placeholder={paintsPlaceholder() ? undefined : props.placeholder}
      spellCheck
      class={EDITOR_CLASS}
      maxLines={REFERENCE_EDITOR_MAX_LINES}
      aria-label={props.accessibilityLabel ?? props.placeholder}
    />
  );

  return (
    <View testID={props.testID} class="relative min-w-0">
      {emojiPicker.picker}
      {field() ? (
        <View class={cx(FIELD_CLASS, disabled() && "opacity-50")}>
          <FieldEdges radius={FIELD_RADIUS} />
          {composer()}
          {paintsPlaceholder() && !props.value && props.placeholder ? (
            <Text accessibilityElementsHidden class="pointer-events-none absolute start-3 end-3 top-2.5 truncate text-[14px] leading-[21px] text-surface-muted-foreground opacity-60">
              {props.placeholder}
            </Text>
          ) : null}
        </View>
      ) : (
        composer()
      )}
    </View>
  );
}
