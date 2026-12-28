import { getMarkdownAutoPairEdit } from "@/components/chat/composer/text";
import { cleanup, Overlay, platform, Scroll, signal, Text, untracked, View } from "nsh";
import type { InputRef, JSX, KeyEvent } from "nsh";
import { Input } from "nsh/base";
import type { InputDecoration } from "nsh/base";
import { FileDropZone } from "openchamber-native";

import { t } from "../../lib/i18n";
import { trace } from "../../testbuild/trace";
import { Icon } from "../icon";
import { toast } from "../toast";
import { reserveAttachmentIds, type Attachment } from "./attachments";
import { MAX_ATTACHMENT_BYTES, type SaveMode } from "./attachment-intake";
import { ChipTooltip } from "./chipInteraction";
import type { DraftLanguage, EditorFilesApi, LinkChip, PasteChoice } from "./editor-files";
import type { HistoryDraft, HistorySource } from "./history";
import type { CommandEntry, NamedEntry, SessionEntry } from "./suggestions";
import { textChange, type Trigger } from "./triggers";
import { TINT, FooterButton, SuggestionRow } from "./composer-parts";
import type { ComposerCompletion } from "./composer-model";
import { createComposerEditing } from "./composer-editing";
import { createComposerKeys } from "./composer-keys";
import { CARET_SCALE, FIELD_COLORS } from "./field-colors";
const COMMIT_SETTLE_MS = 50;
const AUTO_CORRECT = platform.os === "windows" || platform.os === "ios" || platform.os === "android";

export type ComposerMessage = { text: string; confirmedMentions?: string[]; attachments: Attachment[] };

/** An open completion a host draws itself (`ComposerProps.autocomplete`): the trigger, and where its start and the caret are in the editor box. */
export type ComposerAutocompleteState = {
  kind: Trigger["kind"];
  query: string;
  caret: { top: number; localTop: number; startLeft: number };
  pageCaret: { top: number; bottom: number };
  editor: { ref: InputRef; width: number };
};

export type Dictation = {
  active: () => boolean;
  start: (insert: (text: string) => void) => void;
  stop: () => void;
};

export type ComposerApi = EditorFilesApi & {
  focus: () => void;
  blur: () => void;
  collapseFullscreen: () => void;
  send: (direct?: boolean) => void;
  pickFiles: () => Promise<void>;
  pickPhoto: () => Promise<void>;
  redirectKey: (event: KeyEvent) => boolean;
  typeAtEnd: (text: string, removed: string, focus: boolean) => void;
  insertText: (text: string) => void;
  insertInline: (text: string) => void;
  setText: (text: string) => void;
  setDraft: (message: ComposerMessage, selectText?: boolean) => void;
  setNotice: (text: string | null) => void;
  resetDraft: () => void;
  dropWaitingSend: () => void;
  text: () => string;
  editorHeight: () => number;
  attachments: () => Attachment[];
  mentions: () => string[];
  /** What a footer drawn outside the editor reads and calls (`ComposerProps.bare`). */
  controls: ComposerFooterControls;
  /** The history search's first query (the selected text), null while an autocomplete or a large-paste offer holds the keys (React's guards, tracked); its pick (React's jumpTo), false when the entry moved. */
  historySearchQuery: () => string | null; pickHistory: (index: number, expected: HistoryDraft) => boolean;
  /** Replaces the open trigger with a host-drawn completion's pick. */
  complete: (completion: ComposerCompletion) => void;
  /** Closes the open completion until the trigger changes. */
  dismissAutocomplete: () => void;
  confirmMentions: (names: readonly string[]) => void;
  showLinkChip: (chip: LinkChip) => void;
};

/** What a host-drawn footer (`ComposerProps.footer`) reads and calls. */
export type ComposerFooterControls = {
  canSend: () => boolean;
  hasContent: () => boolean;
  length: () => number;
  attachmentFilenames: () => string[];
  send: () => void;
  pickFiles: () => Promise<void>;
  pickPhoto: () => Promise<void>;
  insertText: (text: string) => void;
  setNotice: (text: string | null) => void;
  /** A file drag is over the composer. */
  dragging: () => boolean;
  setDragging: (dragging: boolean) => void;
  startDrop: (id: number) => void;
  dropFiles: (dropped: ComposerDrop) => void;
  endDrops: () => void;
  insertMention: (path: string) => void;
  visible: () => boolean;
};

export type ComposerDrop = Parameters<NonNullable<Parameters<typeof FileDropZone>[0]["onFiles"]>>[0]["files"];

export type ComposerProps = {
  placeholder?: string;
  /**
   * Draws the row under the editor instead of the built-in one (attach, dictation, send); the
   * chat composer passes the React footer (`ComposerFooter`) here.
   */
  footer?: (controls: ComposerFooterControls) => JSX.Element;
  /**
   * Draws only the editor (attachment chips, input, paste offer, notice, suggestions) without its
   * own surface and footer, for a host that draws both (the chat composer form); the host reads
   * `ComposerApi.controls` and takes file drops on that surface.
   */
  bare?: boolean;
  /** The phone's editor: React's 16/24 text and the 10 px under it (`isMobile` in its `renderComposerForm`). */
  mobile?: boolean;
  files?: readonly string[];
  commands?: readonly CommandEntry[];
  /** A command picked from the completions that the host runs itself (React's /btw): true takes it, nothing is inserted. */
  onPickCommand?: (name: string) => boolean;
  skills?: readonly NamedEntry[];
  snippets?: readonly NamedEntry[];
  agents?: readonly NamedEntry[];
  sessions?: readonly SessionEntry[];
  mentionsEnabled?: boolean;
  mentionContinuesPastSpace?: (query: string) => boolean;
  onOpenLink?: (url: string) => void;
  language?: DraftLanguage;
  history?: HistorySource;
  /** The host draws the completions (React's popups): the editor reports the open trigger and hands it the list keys instead of drawing its own list. */
  autocomplete?: {
    commandNames: () => string[];
    skillNames: () => string[];
    snippetNames: () => string[];
    onChange: (state: ComposerAutocompleteState | null) => void;
    onKey: (key: "ArrowUp" | "ArrowDown" | "Enter" | "Tab" | "Escape") => boolean | void;
    takesKeys: () => boolean;
  };
  /** Controlled expansion (React's useComposerExpansion): the host owns the value and its key (expand_input); the editor reports Escape and send through onExpandedChange. */
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  onFocusChange?: (focused: boolean) => void;
  onDecorations?: (decorations: InputDecoration[]) => void;
  /** React's composer input mode: a leading `!` turns the editor into a shell command line. The handler returns false to keep the character (a host that cannot take the mode, such as the btw composer). */
  inputMode?: "normal" | "shell";
  onInputModeChange?: (mode: "normal" | "shell") => boolean | void;
  onEscape?: () => void;
  sendDisabled?: boolean;
  /** A draft the host takes even while sending is disabled (React's `/btw`, which runs before the session's busy check). */
  sendsWhileDisabled?: (text: string) => boolean;
  /** The host holds content that goes out with the message (context chips), so Send works with no text. */
  hasExternalContent?: boolean;
  hasComments?: boolean;
  textOnly?: boolean;
  autoFocus?: boolean;
  initialText?: string;
  dictation?: Dictation;
  interceptSend?: () => boolean;
  missingAttachments?: readonly string[];
  onOpenAttachment?: (attachment: Attachment) => void;
  imageSaveMode?: () => SaveMode;
  heightLimit?: (tallest: number) => number;
  onSend?: (message: ComposerMessage, how: { direct: boolean }) => boolean | "keep-files" | void;
  onDraftChange?: (text: string, entries: string[]) => void;
  onLargePasteOfferChange?: (offer: PasteChoice | null) => void;
  onAttachmentsChange?: (attachments: Attachment[]) => void;
  onCompositionChange?: (composing: string | null) => void;
  onReady?: (api: ComposerApi) => void;
  inputShown?: boolean;
  testID?: string;
};

const RAISED =
  "inset-ring-[0.5px] inset-ring-black/14 shadow-[0_1px_2px_-0.5px_rgba(0,0,0,0.06),0_4px_10px_-2px_rgba(0,0,0,0.07)] dark:inset-ring-white/8 dark:shadow-[0_0_0_0.5px_rgba(0,0,0,0.55),0_2px_4px_0_rgba(0,0,0,0.25)]";
const DRAG_RING = "inset-ring-2 inset-ring-primary";

export function Composer(props: ComposerProps) {
  const editing = createComposerEditing(props);
  const {
    files, canSend, chipPointer, draft, mentionEntries, history, restoreMentions, completedMentions, pool, notice, trigger,
    moveSelection, decorate, expanded, shell, composing, externalTrigger, suggestionPlacement, insertAtCaret, dismissed, suggestions,
    highlighted, pick, hasContent, dragging, visible, focused, open, mentions, showLinkChip, editorHeight, cancelEdits,
    suggestionHeight, largeText, tokenMeasure, decorations, textHeight, dismissedMentions, waitFor, hearChange, updateTrigger, caretStale, caret,
    localCaret, inputOrigin, inputWidth, report,
  } = editing;

  const keys = createComposerKeys(editing, props);
  const { send, setExpanded, complete, applyRecalled, shownDraft, enterSends, listTakesKeys, moveHighlight } = keys;

  const setDragging = (over: boolean) => dragging.set(over && !props.textOnly);
  const dropReads = new Map<number, { isCurrent: () => boolean; release: () => void }>();
  const endDrops = () => {
    for (const { release } of dropReads.values()) release();
    dropReads.clear();
  };
  cleanup(endDrops);
  const startDrop = (id: number) => {
    dragging.set(false);
    if (!props.textOnly) dropReads.set(id, { isCurrent: files.draftGuard(), release: files.holdSend() });
  };
  const dropFiles = (dropped: ComposerDrop) => {
    const read = dropReads.get(dropped.id);
    dropReads.delete(dropped.id);
    dragging.set(false);
    if (dropped.id && !read) return;
    attachDropped(dropped, read?.isCurrent ?? files.draftGuard());
    read?.release();
  };
  const attachDropped = (dropped: ComposerDrop, isCurrent: () => boolean) => {
    if (props.textOnly || !isCurrent()) return;
    if (dropped.rejected.length > 0) toast.error(t("chat.chatInput.toast.attachNamedFailed", { name: dropped.rejected[0] }));
    files.attach(
      dropped.items.map((file) => ({
        name: file.filename,
        mimeType: file.mime,
        size: file.size,
        file: new File([file.bytes], file.filename, { type: file.mime }),
      })),
      "drop",
      "",
      isCurrent,
    );
  };
  const insertMention = (path: string) => editing.edit(() => {
    const text = untracked(draft);
    const { start, end } = editing.selection;
    const before = text.slice(0, start), after = text.slice(end);
    const lead = before.length > 0 && !/\s$/.test(before) ? " " : "";
    const insert = `${lead}@${path}${after.length > 0 && !/^\s/.test(after) ? " " : ""}`;
    const from = start + lead.length;
    editing.pendingMention = { name: path, text: before + insert + after, start: from, end: from + path.length + 1, asTyped: true };
    editing.write(insert, { focus: true });
    return "changes";
  });

  const footerControls: ComposerFooterControls = {
    canSend,
    hasContent,
    length: () => draft().length,
    attachmentFilenames: () => pool().map((file) => file.filename),
    send: () => send(),
    pickFiles: files.pickFiles,
    pickPhoto: files.pickPhoto,
    insertText: insertAtCaret,
    setNotice: (text) => notice.set(text),
    dragging,
    setDragging,
    startDrop,
    dropFiles,
    endDrops,
    insertMention,
    visible,
  };

  let redirecting = false;
  props.onReady?.({
    focus: () => editing.input?.focus(),
    blur: () => editing.input?.blur(),
    collapseFullscreen: () => { if (untracked(expanded)) setExpanded(false, false); },
    send: (direct) => send(direct),
    pickFiles: files.pickFiles,
    pickPhoto: files.pickPhoto,
    redirectKey: (event) => {
      const { control, alt, platform: command } = event.modifiers;
      if (!untracked(visible) || untracked(focused) || control || alt || command || [...event.key].length !== 1) return false;
      const end = untracked(draft).length;
      editing.input?.focus();
      if (!redirecting) editing.input?.setSelection(end, end);
      redirecting = true;
      if (platform.os !== "web") insertAtCaret(event.key);
      return true;
    },
    typeAtEnd: (text, removed, focus) => editing.edit(() => {
      const kept = untracked(draft);
      const from = kept.endsWith(removed) ? kept.length - removed.length : kept.length;
      editing.write(text, { over: { from, to: kept.length }, focus });
      return "changes";
    }),
    insertText: insertAtCaret,
    insertInline: files.insertInline,
    historySearchQuery: () => (open() || files.offered() ? null : untracked(draft).slice(editing.selection.start, editing.selection.end)),
    complete,
    dismissAutocomplete: () => dismissed.set(true),
    confirmMentions: (names) => {
      const known = untracked(mentions);
      const added = names.filter((name) => !known.includes(name));
      if (added.length === 0) return;
      mentions.set([...known, ...added]);
      decorate(untracked(draft), editing.lastTypingEnd);
    },
    showLinkChip,
    pickHistory: (index, expected) => applyRecalled(history.jumpTo(index, shownDraft(), expected), "end"),
    setText: (text) => {
      chipPointer.hide();
      completedMentions.clear();
      files.forgetPastedIds();
      trigger.set(null);
      draft.set(text);
      restoreMentions(mentionEntries());
      decorate(text, null);
    },
    editorHeight,
    setDraft: (message, selectText = false) => {
      chipPointer.hide();
      cancelEdits();
      reserveAttachmentIds(message.attachments);
      restoreMentions(message.confirmedMentions);
      completedMentions.clear();
      files.forgetPastedIds();
      draft.set(message.text);
      pool.set(message.attachments);
      const start = selectText ? 0 : message.text.length;
      moveSelection({ start, end: message.text.length });
      editing.input?.setSelection(start, message.text.length);
      files.closeOffer();
      trigger.set(null);
      notice.set(null);
      decorate(message.text, null);
    },
    setNotice: (text) => notice.set(text),
    dropWaitingSend: files.dropWaitingSend,
    resetDraft: () => {
      chipPointer.hide();
      cancelEdits();
      history.clear();
      completedMentions.clear();
      files.forgetPastedIds();
      restoreMentions();
      pool.set([]);
      files.closeOffer();
      trigger.set(null);
      notice.set(null);
      draft.set("");
      moveSelection({ start: 0, end: 0 });
      decorate("", null);
    },
    text: () => untracked(draft),
    attachments: () => untracked(pool),
    mentions: mentionEntries,
    attach: (incoming) => files.attach(incoming),
    addCitedFiles: files.addCitedFiles,
    controls: footerControls,
  });

  const dictation = props.dictation;
  const editorWidth = signal(0);
  const placeholderMeasure = signal<{ text: string; width: number } | null>(null);
  const fullPlaceholder = () => t("chat.chatInput.placeholder.chat");
  const usesDefaultPlaceholder = () => props.placeholder === undefined || props.placeholder === fullPlaceholder();
  const placeholder = () => {
    if (!usesDefaultPlaceholder()) return props.placeholder;
    const measured = placeholderMeasure();
    return measured?.text === fullPlaceholder() && editorWidth() > 0 && measured.width + 13 > editorWidth()
      ? t("chat.chatInput.placeholder.chatCompact")
      : fullPlaceholder();
  };

  const content = (
    <>
      <If when={suggestionPlacement()}>
        {(overlay) => (
          <Overlay anchor={overlay().anchor} placement={overlay().side} align="start" offset={6} margin={8}>
            <View
              testID="suggestions"
              role="listbox"
              class="rounded-[10px] bg-popover p-1 shadow-[0_8px_24px_rgba(0,0,0,0.12)] border border-border"
              style={{ width: overlay().width }}
            >
              <Scroll ref={(ref) => (editing.suggestionScroll = ref)} style={{ height: suggestionHeight() ?? overlay().listHeight }}>
                <Each of={suggestions()} key={(item) => item.key}>
                  {(item, index) => (
                    <SuggestionRow
                      item={item()}
                      selected={index() === highlighted()}
                      onPick={() => pick(item())}
                      onHover={() => highlighted.set(index())}
                    />
                  )}
                </Each>
              </Scroll>
            </View>
          </Overlay>
        )}
      </If>
      <If when={chipPointer.tip()}>{(tip) => <ChipTooltip tip={tip()} />}</If>
      <View
        testID="composer-box"
        accessibilityState={{ expanded: expanded() }}
        class={props.bare ? (expanded() ? "flex min-h-0 flex-1 flex-col" : "") : `rounded-[12px] bg-oc-composer-background ${dragging() ? DRAG_RING : RAISED} ${expanded() ? "flex-1" : ""}`}
      >
        <View
          testID="chat-input"
          onTouchStart={() => { if (untracked(externalTrigger)) props.autocomplete?.onKey("Escape"); }}
          class={`relative pt-4 ${props.bare ? `min-h-[52px] ${props.mobile ? "pb-2.5" : expanded() ? "pb-4" : "pb-2"}` : "pb-[15px]"} pl-3 ${expanded() ? props.bare ? "flex min-h-0 flex-1 flex-col" : "flex-1" : ""}`}>
          <If when={usesDefaultPlaceholder()}>
            <View accessibilityElementsHidden class="invisible pointer-events-none absolute inset-0 flex-row items-start">
              <Text
                class={`shrink-0 whitespace-nowrap ${largeText() ? "text-[16px] leading-[24px]" : "text-[14px] leading-[21px]"}`}
                onTextLayout={({ lines }) => placeholderMeasure.set({ text: fullPlaceholder(), width: lines[0]?.bounds.size.width ?? 0 })}
              >{fullPlaceholder()}</Text>
            </View>
          </If>
          <If when={externalTrigger()}>
            {(current) => (
              <View accessibilityElementsHidden class="invisible pointer-events-none absolute inset-0 flex-row items-start">
                <Text
                  class={`shrink-0 whitespace-nowrap ${largeText() ? "text-[16px] leading-[24px]" : "text-[14px] leading-[21px]"}`}
                  onTextLayout={({ lines }) => tokenMeasure.set({ text: draft().slice(current().start, current().end), width: lines[0]?.bounds.size.width ?? 0 })}
                >{draft().slice(current().start, current().end)}</Text>
              </View>
            )}
          </If>
          <If when={platform.os === "web" && draft() === ""}>
            <Text class={`pointer-events-none absolute start-[13px] top-4 ${largeText() ? "text-[16px] leading-[24px]" : "text-[14px] leading-[21px]"} ${shell() ? "font-mono" : ""} text-muted-foreground/60`}>
              {placeholder()}
            </Text>
          </If>
          <Input
            ref={(ref) => (editing.input = ref)}
            testID="composer-input"
            multiline
            caretScale={CARET_SCALE}
            value={draft()}
            decorations={decorations()}
            placeholder={platform.os === "web" ? undefined : placeholder()}
            accessibilityLabel={placeholder()}
            autoFocus={props.autoFocus}
            autoCorrect={AUTO_CORRECT}
            autoCapitalize="none"
            submitBehavior={enterSends() ? "submit" : "newline"}
            returnKeyType={props.mobile && !enterSends() ? "default" : "send"}
            pasteBehavior="report"
            pasteMaxSize={MAX_ATTACHMENT_BYTES}
            scrollbar={textHeight() > editorHeight()}
            onDecorationPress={chipPointer.onPress}
            onDecorationHover={chipPointer.onHover}
            onChange={({ value }) => {
              // React's composer takes a leading "!" as shell mode instead of text
              // (createComposerKeyHandler, useComposerEditorActions): the character is taken
              // back out and the editor becomes a command line.
              const previous = untracked(draft);
              if ((!editing.programmatic || editing.pastedText !== null) && !shell() && props.onInputModeChange && value.startsWith("!")) {
                if (props.onInputModeChange("shell") !== false) {
                  const caretAfter = Math.max(0, textChange(previous, value, editing.selection.start).from + value.length - previous.length - 1);
                  editing.pastedText = null;
                  trigger.set(null);
                  editing.input?.setSelection(0, 1);
                  editing.input?.insertText("");
                  if (caretAfter > 0) editing.input?.setSelection(caretAfter);
                  return;
                }
              }
              const typed = editing.selection;
              if (!editing.programmatic && editing.pastedText === null && !shell() && !untracked(composing) && !untracked(listTakesKeys)
                && value.length === previous.length - (typed.end - typed.start) + 1
                && value.startsWith(previous.slice(0, typed.start)) && value.endsWith(previous.slice(typed.end))) {
                const pair = getMarkdownAutoPairEdit(previous, value.charAt(typed.start), typed.start, typed.end);
                if (pair) {
                  editing.programmatic = true;
                  editing.input?.setSelection(typed.start, typed.start + 1);
                  editing.input?.insertText(pair.insert);
                  editing.input?.setSelection(pair.selectionStart, pair.selectionEnd);
                  return;
                }
              }
              if (value === "") dismissedMentions.set([]);
              const change = textChange(previous, value, editing.selection.start);
              const changeEnd = change.from + change.inserted;
              completedMentions.change(change);
              draft.set(value);
              files.onTextChange(value, change);
              const confirmed = editing.pendingMention;
              editing.pendingMention = null;
              if (confirmed?.text === value) {
                const { name } = confirmed;
                if (!confirmed.asTyped) completedMentions.add(confirmed.start, confirmed.end);
                dismissedMentions.update((all) => all.filter((dismissed) => dismissed !== name));
                if (!untracked(mentions).includes(name)) mentions.update((all) => [...all, name]);
              }
              decorate(value, editing.programmatic && !(confirmed?.asTyped && confirmed.text === value) ? null : changeEnd);
              editing.programmatic = false;
              editing.settleWritten(value);
              props.onDraftChange?.(value, mentionEntries());
              hearChange();
              dismissed.set(false);
              updateTrigger(changeEnd);
              editing.caretBefore = untracked(localCaret)?.origin.x;
              caretStale.set(true);
              clearTimeout(editing.caretStays);
              clearTimeout(editing.caretPending);
              editing.caretPending = setTimeout(() => {
                editing.caretPending = undefined;
                editing.pastedText = null;
                caretStale.set(false);
              }, 50);
            }}
            onSelectionChange={(range) => {
              moveSelection(range);
              if (editing.caretPending === undefined) return;
              clearTimeout(editing.caretPending);
              editing.caretPending = undefined;
              updateTrigger();
              editing.pastedText = null;
              clearTimeout(editing.caretStays);
              editing.caretStays = setTimeout(() => caretStale.set(false), 50);
            }}
            onCaretMove={(event) => {
              caret.set(event.pageBounds);
              localCaret.set(event.bounds);
              caretStale.set(false);
            }}
            onCompositionChange={(event) => {
              composing.set(event.composing);
              props.onCompositionChange?.(event.composing ? event.text : null);
              if (!event.composing && editing.waiting === "composition") waitFor("settle", COMMIT_SETTLE_MS);
            }}
            onContentSizeChange={({ size }) => textHeight.set(Math.ceil(size.height))}
            onLayout={({ bounds }) => {
              editorWidth.set(bounds.size.width);
              inputOrigin.set({ x: bounds.origin.x, y: bounds.origin.y });
              inputWidth.set(bounds.size.width);
            }}
            onFocus={() => { trace("chat-focus", "composer-input-focus", { t: Date.now() }); redirecting = false; focused.set(true); report.onFocus(); }}
            onBlur={() => { trace("chat-focus", "composer-input-blur", { t: Date.now() }); chipPointer.hide(); redirecting = false; focused.set(false); report.onBlur(); }}
            onSubmit={() => { if (visible()) send(); }}
            captureKeys={listTakesKeys() ? ["ctrl+p", "ctrl+n"] : undefined}
            onKeyDown={({ key, modifiers }) => {
              if ((key !== "p" && key !== "n") || !modifiers.control || modifiers.alt || modifiers.platform || modifiers.shift) return;
              if (externalTrigger()) props.autocomplete?.onKey(key === "p" ? "ArrowUp" : "ArrowDown");
              else if (suggestionPlacement()) moveHighlight(key === "p" ? -1 : 1);
            }}
            onPaste={files.onPaste}
            class={`pl-px pr-3 ${largeText() ? "text-[16px] leading-[24px]" : "text-[14px] leading-[21px]"} ${shell() ? "font-mono" : ""} ${FIELD_COLORS}`}
            style={expanded() ? { flexGrow: 1 } : { height: editorHeight() }}
          />
        </View>
        <If when={notice()}>
          {(text) => (
            <Text testID="composer-notice" class="px-3 pb-1 text-[12px] leading-[17px] text-surface-muted-foreground">
              {text()}
            </Text>
          )}
        </If>
        {props.bare ? null : props.footer ? props.footer(footerControls) : (
        <View class="h-11 flex-row items-center gap-1.5 pl-2.5 pr-2">
          <If when={!props.textOnly}>
            <FooterButton testID="attach" label="Add attachment" icon="add-circle" onPress={() => void files.pickFiles()} />
          </If>
          <View class="flex-1" />
          {dictation ? (
            <FooterButton
              testID="dictation"
              label={dictation.active() ? "Stop dictation" : "Start dictation"}
              icon="mic"
              on={dictation.active()}
              onPress={() => {
                if (dictation.active()) dictation.stop();
                else dictation.start(insertAtCaret);
              }}
            />
          ) : null}
          <View
            testID="send"
            role="button"
            accessibilityLabel="Send message"
            disabled={!canSend()}
            onPress={() => send()}
            class={`ml-0.5 size-7 items-center justify-center rounded-full ${canSend() ? "bg-surface-foreground" : "bg-oc-action-disc-idle"}`}
          >
            <Icon name="arrow-up" class={canSend() ? TINT.background : TINT.muted} />
          </View>
        </View>
        )}
      </View>
    </>
  );
  return props.bare ? (
    <View testID={props.testID ?? "composer"} class={`w-full ${expanded() ? "flex min-h-0 flex-1 flex-col" : ""}`}>{content}</View>
  ) : (
    <FileDropZone
      testID={props.testID ?? "composer"}
      class={`w-full max-w-[45rem] self-center ${expanded() ? "flex-1" : ""}`}
      onFileDragEnter={() => setDragging(true)}
      onFileDragLeave={() => setDragging(false)}
      onReading={({ id }) => startDrop(id)}
      onFiles={({ files: dropped }) => dropFiles(dropped)}
    >
      {content}
    </FileDropZone>
  );
}
