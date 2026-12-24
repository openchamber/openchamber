import { colorScheme, computed, effect, View } from "nsh";
import type { JSX, PasteEvent, ViewRef } from "nsh";

import type { ComposerLanguageContext } from "@/components/chat/composer/language/tokenize";
import { shouldSubmitEnter } from "@/components/chat/composer/keyboardPolicy";

import { cx } from "./class-names";
import { ComposerEditor } from "./composer-editor";
import type { ComposerEditorHandle, ComposerKeyEvent } from "./composer-editor";

const BASE_LINE_HEIGHT = 24;
const SMALL_LINE_HEIGHT = 20;
const EMPTY_NAMES: ReadonlySet<string> = new Set();

export type CommentImageInsertion = { from: number; to: number; insertion: string };

export type CommentImagePaste = {
  pendingFilenames: ReadonlySet<string>;
  takePastedImages: (paste: PasteEvent, value: string, selection: { start: number; end: number }) => CommentImageInsertion | null;
};

export type CommentCaretCoords = { top: number; bottom: number; left: number };

export type CommentFieldPicker = {
  picker: JSX.Element;
  handleKeyDown: (event: ComposerKeyEvent) => boolean;
  sync: (text: string, caret: number, typed: boolean) => void;
};

export type CommentFieldPickerEditor = {
  text: () => string;
  getCaret: () => number;
  replaceRange: (from: number, to: number, insert: string) => void;
  caretCoords: (position: number) => CommentCaretCoords | null;
};

export type CommentEnterSubmit = {
  returnKeySends: boolean;
  preserveDeferredEnterShift: boolean;
  shouldSubmit: (event: ComposerKeyEvent) => boolean;
};

export type CommentSnippet = { name: string; aliases?: readonly string[] };

export type CommentTextEditorProps = {
  ref?: (view: ViewRef) => void;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  enterSubmits: boolean;
  imagePaste: CommentImagePaste;
  placeholder: string;
  onBlur?: () => void;
  holdsFocus?: () => boolean;
  maxLines?: number;
  className?: string;
  "aria-label"?: string;
  snippets?: readonly CommentSnippet[];
  attachedFilenames?: readonly string[];
  fieldPicker?: (editor: CommentFieldPickerEditor) => CommentFieldPicker;
  commentKeys?: CommentEnterSubmit;
  testID?: string;
};

const desktopCommentKeys = (enterSubmits: boolean): CommentEnterSubmit => ({
  returnKeySends: false,
  preserveDeferredEnterShift: true,
  shouldSubmit: (event) =>
    shouldSubmitEnter({
      isMobile: false,
      isDesktopExpanded: false,
      enterToSend: enterSubmits,
      enterToSendConfigured: true,
      returnKeySends: false,
      shiftKey: event.shiftKey,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      altKey: event.altKey,
    }),
});

export function CommentTextEditor(props: CommentTextEditorProps) {
  let editor: ComposerEditorHandle | undefined;

  const languageContext = computed<ComposerLanguageContext>(() => {
    const knownSnippetTriggers = new Set<string>();
    for (const snippet of props.snippets ?? []) {
      knownSnippetTriggers.add(snippet.name.toLowerCase());
      for (const alias of snippet.aliases ?? []) knownSnippetTriggers.add(alias.toLowerCase());
    }
    return {
      inputMode: "normal",
      knownAgentNames: EMPTY_NAMES,
      confirmedMentions: EMPTY_NAMES,
      knownSlashNames: EMPTY_NAMES,
      knownSnippetTriggers,
      attachmentFilenames: [...(props.attachedFilenames ?? [])],
      pendingAttachmentFilenames: props.imagePaste.pendingFilenames,
      fileIconVariant: colorScheme() === "light" ? "light" : "dark",
    };
  });

  const fieldPicker = props.fieldPicker?.({
    text: () => props.value,
    getCaret: () => editor?.getSelection().start ?? 0,
    replaceRange: (from, to, insert) => {
      editor?.replaceRange(from, to, insert);
      editor?.focus();
    },
    caretCoords: (position) => editor?.caretCoords(position) ?? null,
  });
  const commentKeys = () => props.commentKeys ?? desktopCommentKeys(props.enterSubmits);

  effect(() => {
    queueMicrotask(() => {
      if (!editor) return;
      editor.focus({ preventScroll: true });
      editor.setSelection(editor.getValue().length);
    });
  });

  const handleKeyDown = (event: ComposerKeyEvent): boolean => {
    if (fieldPicker?.handleKeyDown(event)) return true;
    if (event.key === "Enter" && commentKeys().shouldSubmit(event)) {
      props.onSubmit();
      return true;
    }
    if (event.key === "Escape") {
      props.onCancel();
      return true;
    }
    return false;
  };

  const handlePaste = (event: PasteEvent) => {
    if (!editor) return;
    const pasted = props.imagePaste.takePastedImages(event, editor.getValue(), editor.getSelection());
    if (!pasted) return;
    editor.replaceRange(pasted.from, pasted.to, pasted.insertion);
  };

  return (
    <View testID={props.testID} ref={props.ref} class={cx("relative min-w-0 flex-1 text-base leading-6", props.className)}>
      {fieldPicker?.picker}
      <ComposerEditor
        ref={(handle: ComposerEditorHandle) => {
          editor = handle;
        }}
        testID={props.testID ? `${props.testID}-field` : undefined}
        value={props.value}
        languageContext={languageContext()}
        onChange={(change: { value: string; selection: { start: number }; fromPaste?: boolean; fromValueProp?: boolean }) => {
          props.onChange(change.value);
          fieldPicker?.sync(change.value, change.selection.start, !change.fromPaste && !change.fromValueProp);
        }}
        onSelectionChange={(selection: { start: number }) => fieldPicker?.sync(editor?.getValue() ?? props.value, selection.start, false)}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onBlur={() => {
          if (props.holdsFocus?.()) setTimeout(() => editor?.focus({ preventScroll: true }), 0);
          else props.onBlur?.();
        }}
        returnKeySends={commentKeys().returnKeySends}
        placeholder={props.placeholder}
        spellCheck
        maxLines={props.maxLines ?? 5}
        initialLineHeight={props.className ? SMALL_LINE_HEIGHT : BASE_LINE_HEIGHT}
        aria-label={props["aria-label"] ?? props.placeholder}
      />
    </View>
  );
}
