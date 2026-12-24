import { computed, effect, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { MobileCommentDraft } from "@/components/chat/composer/comment/mobileCommentDraft";
import { shouldSubmitEnter } from "@/components/chat/composer/keyboardPolicy";
import type { ComposerLanguageContext } from "@/components/chat/composer/language/tokenize";
import { useUIStore } from "@/stores/useUIStore";
import type { Theme } from "@/types/theme";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { ComposerDictation } from "./composer-dictation";
import { ComposerEditor } from "./composer-editor";
import { Icon } from "./icon";

export type MobileCommentComposerHandlers = {
  onTextChange(text: string): void;
  onCancel(): void;
  onAttach(): void;
  onDictationInsert(text: string): void;
  onDictationInsertAndSend(text: string): void;
  onEditorFocus(): void;
  onEditorBlur(): void;
  onDictationActiveChange(active: boolean): void;
};

export type CommentKeyEvent = {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  isComposing?: boolean;
  keyCode?: number;
  preventDefault?: () => void;
};

export type CommentCaretCoords = { top: number; bottom: number; left: number };

export type CommentFieldPicker = {
  picker: JSX.Element | null;
  handleKeyDown(event: CommentKeyEvent): boolean;
  sync(text: string, caret: number, typed: boolean): void;
};

export type CommentFieldPickerArgs = {
  text: string;
  getCaret: () => number;
  replaceRange: (from: number, to: number, insert: string) => void;
  caretCoords: (position: number) => CommentCaretCoords | null;
};

export type CommentSnippet = { name: string; aliases?: readonly string[] };

type EditorHandle = {
  focus(): void;
  getValue(): string;
  getSelection(): { start: number; end: number };
  setSelection(start: number, end?: number): void;
  replaceRange(from: number, to: number, insert: string): void;
  caretCoords(position: number): CommentCaretCoords | null;
};

type EditorChange = { value: string; selection: { start: number; end: number }; fromPaste?: boolean; fromValueProp?: boolean };

export type MobileCommentComposerProps = {
  draft: Extract<MobileCommentDraft, { status: "open" }>;
  theme: Theme;
  handlers: MobileCommentComposerHandlers;
  snippets?: readonly CommentSnippet[];
  hasHardwareKeyboard?: boolean;
  fieldPicker?: (args: CommentFieldPickerArgs) => CommentFieldPicker;
  testID?: string;
};

const EMPTY_NAMES: ReadonlySet<string> = new Set();

const commentLanguageContext = (knownSnippetTriggers: ReadonlySet<string>): ComposerLanguageContext => ({
  inputMode: "normal",
  knownAgentNames: EMPTY_NAMES,
  confirmedMentions: EMPTY_NAMES,
  knownSlashNames: EMPTY_NAMES,
  knownSnippetTriggers,
  attachmentFilenames: [],
});

const MOBILE_COMMENT_RADIUS = "20px";
const MOBILE_COMMENT_MAX_LINES = 6;
const FOOTER_ICON_BUTTON_CLASS = "flex h-8 w-8 shrink-0 items-center justify-center text-foreground";
const FOOTER_PADDING_CLASS = "px-1.5 py-1.5";
const ICON_SIZE_CLASS = "h-[18px] w-[18px]";
const SEND_ICON_SIZE_CLASS = "h-4 w-4";
const PREVIEW_FADE_PX = 20;
const IME_KEY_CODE = 229;
const NO_PICKER: CommentFieldPicker = { picker: null, handleKeyDown: () => false, sync: () => {} };

const part = (testID: string | undefined, suffix: string) => (testID ? `${testID}-${suffix}` : undefined);

export function MobileCommentComposer(props: MobileCommentComposerProps) {
  let editor: EditorHandle | null = null;
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const mobileReturnKeySends = select(useUIStore, (state) => state.mobileReturnKeySends);
  const returnKeySends = () => isMobile() && mobileReturnKeySends();
  const shouldSubmit = (event: CommentKeyEvent) =>
    shouldSubmitEnter({
      isMobile: isMobile(),
      isDesktopExpanded: false,
      enterToSend: true,
      enterToSendConfigured: true,
      returnKeySends: mobileReturnKeySends(),
      shiftKey: event.shiftKey,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      altKey: event.altKey,
    });

  const languageContext = computed(() => {
    const triggers = new Set<string>();
    for (const snippet of props.snippets ?? []) {
      triggers.add(snippet.name.toLowerCase());
      for (const alias of snippet.aliases ?? []) triggers.add(alias.toLowerCase());
    }
    return commentLanguageContext(triggers);
  });

  const getCaret = () => editor?.getSelection().start ?? 0;
  const replaceRange = (from: number, to: number, insert: string) => {
    editor?.replaceRange(from, to, insert);
    editor?.focus();
  };
  const caretCoords = (position: number) => editor?.caretCoords(position) ?? null;
  const fieldPicker = computed(
    () => props.fieldPicker?.({ text: props.draft.text, getCaret, replaceRange, caretCoords }) ?? NO_PICKER,
  );

  const handleKeyDown = (event: CommentKeyEvent): boolean => {
    if (event.isComposing === true || event.keyCode === IME_KEY_CODE) return false;
    if (fieldPicker().handleKeyDown(event)) return true;
    if (event.key === "Enter" && shouldSubmit(event)) {
      event.preventDefault?.();
      props.handlers.onAttach();
      return true;
    }
    return false;
  };

  let focused = false;
  effect(() => {
    if (focused || !editor) return;
    focused = true;
    editor.focus();
    const text = props.draft.text;
    if (text) editor.setSelection(text.length);
  });

  const quotePreview = () => props.draft.quote.plainText.trim();
  const editing = () => Boolean(props.draft.draftId);
  const closeLabel = () => (editing() ? t("chat.chatInput.contextPreview.cancelEdit") : t("mobile.surface.closeAria"));
  const primaryLabel = () => (editing() ? t("chat.textSelection.comment.save") : t("chat.textSelection.comment.attach"));

  return (
    <View
      testID={props.testID}
      class="relative flex flex-col rounded-[20px] border border-edge shadow-[0_4px_16px_-4px_rgb(0_0_0_/_0.12)]"
      style={{ backgroundColor: props.theme?.colors?.surface?.subtle }}
    >
      <View class="flex items-center gap-2 ps-3.5 pe-1.5 pt-2">
        <Icon name="double-quotes-l" class={`${ICON_SIZE_CLASS} shrink-0 text-muted-foreground`} />
        <View
          class="min-w-0 flex-1 overflow-hidden whitespace-nowrap"
          style={{ maskImage: `linear-gradient(to right, black calc(100% - ${PREVIEW_FADE_PX}px), transparent)` }}
        >
          <Text testID={part(props.testID, "quote")} class="text-sm leading-5 text-muted-foreground">
            {quotePreview()}
          </Text>
        </View>
        <Button
          testID={part(props.testID, "close")}
          variant="ghost"
          size="icon"
          class="ms-auto size-8 shrink-0 text-muted-foreground"
          onPress={props.handlers.onCancel}
          accessibilityLabel={closeLabel()}
        >
          <Icon name="close" class={`${ICON_SIZE_CLASS} text-current`} />
        </Button>
      </View>
      <View class="relative flex items-end gap-1 pb-1 ps-1 pe-1.5">
        {fieldPicker().picker}
        <ComposerEditor
          ref={(handle: EditorHandle | null) => {
            editor = handle;
          }}
          testID={part(props.testID, "input")}
          value={props.draft.text}
          languageContext={languageContext()}
          onChange={(change: EditorChange) => {
            props.handlers.onTextChange(change.value);
            fieldPicker().sync(change.value, change.selection.start, !change.fromPaste && !change.fromValueProp);
          }}
          onSelectionChange={(selection: { start: number }) =>
            fieldPicker().sync(editor?.getValue() ?? props.draft.text, selection.start, false)
          }
          onKeyDown={handleKeyDown}
          onFocus={props.handlers.onEditorFocus}
          onBlur={props.handlers.onEditorBlur}
          placeholder={t("chat.textSelection.comment.placeholder")}
          editable
          autoCorrect="on"
          autoCapitalize="sentences"
          returnKeySends={returnKeySends()}
          spellCheck
          maxLines={MOBILE_COMMENT_MAX_LINES}
          class="min-h-[44px] flex-1 pl-2.5 pr-0 py-2"
        />
        <View class="mb-1 flex h-9 shrink-0 items-center">
          <ComposerDictation
            radius={MOBILE_COMMENT_RADIUS}
            isMobile
            footerIconButtonClass={FOOTER_ICON_BUTTON_CLASS}
            footerPaddingClass={FOOTER_PADDING_CLASS}
            iconSizeClass={ICON_SIZE_CLASS}
            sendIconSizeClass={SEND_ICON_SIZE_CLASS}
            onInsert={props.handlers.onDictationInsert}
            onInsertAndSend={props.handlers.onDictationInsertAndSend}
            onActiveChange={props.handlers.onDictationActiveChange}
          />
        </View>
        <Button
          testID={part(props.testID, "primary")}
          variant="default"
          size="icon"
          class="mb-1 shrink-0 rounded-full border-0 bg-btn-solid-primary-bg text-primary-foreground transition-opacity hover:bg-btn-solid-primary-bg hover:opacity-90 active:bg-primary-base active:opacity-80"
          onPress={props.handlers.onAttach}
          accessibilityLabel={primaryLabel()}
        >
          {editing() ? <Icon name="check" class="h-4 w-4" /> : <Icon name="attachment-2" class="h-4 w-4" />}
        </Button>
      </View>
    </View>
  );
}
