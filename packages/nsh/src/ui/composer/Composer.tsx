import { isMentionEntryInText } from "@/components/chat/composer/language/mentions";
import { cleanup, colorScheme, computed, effect, keymap, Overlay, platform, safeAreaInsets, Scroll, signal, Text, untracked, View } from "nsh";
import type { Bounds, InputRef, JSX, KeyEvent, PasteEvent, ScrollRef } from "nsh";
import { Input } from "nsh/base";
import type { InputDecoration } from "nsh/base";
import { ComposerLanguage, FileDropZone, PastedFiles } from "openchamber-native";

import { reportFocus, useShortcutChordCapture } from "../../host/focus";
import { reservedComposerCommandNames } from "@/components/chat/composer/submit/guestCommands";
import { t } from "../../lib/i18n";
import { captureRuntimeInstance } from "../../state/runtime-switch";
import { trace } from "../../testbuild/trace";
import { Icon } from "../icon";
import type { IconName } from "../icon";
import { KeepAliveVisible } from "../keep-alive/keep-alive";
import { createSizeMorph } from "../size-morph";
import { autocompleteOverlay, AUTOCOMPLETE_ROW_HEIGHT } from "./autocomplete-overlay";
import { assignAttachmentFilenames, citationOf, citationsIn, isImage, mimeTypeOf, nextPastedContextFilename, type Attachment, type IncomingFile } from "./attachments";
import { chipInteraction, ChipTooltip } from "./chipInteraction";
import { decorationsFor, fileIconRevision } from "./decorations";
import { DraftHistory, type HistoryDraft, type HistorySource } from "./history";
import { commonPrefix, isLargePaste } from "./largePaste";
import { pickComposerFiles } from "./file-picker";
import { sessionLink, suggestionsFor } from "./suggestions";
import type { CommandEntry, NamedEntry, SessionEntry, Suggestion } from "./suggestions";
import { useUIStore } from "@/stores/useUIStore";
import { select } from "../../state/bind";
import { resolveTrigger } from "./triggers";
import type { Trigger } from "./triggers";

export const COMPOSER_LINE_HEIGHT = 21;
/** React's phone editor (`typography-markdown`, 16/24) where the desktop one is `typography-ui-label` (14/21). */
const PHONE_COMPOSER_LINE_HEIGHT = 24;
export const COMPOSER_FONT_SIZE = 14;
export const COMPOSER_MAX_LINES = 8;
const COMMIT_WAIT_MS = 300;
const COMMIT_SETTLE_MS = 50;
const CHANGE_WAIT_MS = 150;
const MAX_INLINE_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const AUTO_CORRECT = platform.os === "windows" || platform.os === "ios" || platform.os === "android";
let nextAttachmentId = 1;
export const allocateComposerAttachmentId = (): number => nextAttachmentId++;

export type ComposerMessage = { text: string; confirmedMentions?: string[]; attachments: Attachment[] };

/** An open completion a host draws itself (`ComposerProps.autocomplete`): the trigger, and where its start and the caret are in the editor box. */
export type ComposerAutocompleteState = {
  kind: Trigger["kind"];
  query: string;
  caret: { top: number; localTop: number; startLeft: number };
  pageCaret: { top: number; bottom: number };
  editor: { ref: InputRef; width: number };
};

/** A completion the host picked: the text that replaces the trigger (or the whole draft), with the mention or session it confirms. */
export type ComposerCompletion = { insert: string; whole?: boolean; confirms?: string; session?: SessionEntry };

export type Dictation = {
  active: () => boolean;
  start: (insert: (text: string) => void) => void;
  stop: () => void;
};

export type ComposerApi = {
  focus: () => void;
  blur: () => void;
  collapseFullscreen: () => void;
  send: () => void;
  pickFiles: () => Promise<void>;
  redirectKey: (event: KeyEvent) => boolean;
  insertText: (text: string) => void;
  setText: (text: string) => void;
  setDraft: (message: ComposerMessage) => void;
  setNotice: (text: string | null) => void;
  resetDraft: () => void;
  text: () => string;
  attachments: () => Attachment[];
  /** Adds files to the draft as a paste does (named, cited, size-checked). */
  attach: (files: IncomingFile[]) => void;
  /** What a footer drawn outside the editor reads and calls (`ComposerProps.bare`). */
  controls: ComposerFooterControls;
  /** The history search's first query (the selected text), null while an autocomplete or a large-paste offer holds the keys (React's guards, tracked); its pick (React's jumpTo), false when the entry moved. */
  historySearchQuery: () => string | null; pickHistory: (index: number, expected: HistoryDraft) => boolean;
  /** Replaces the open trigger with a host-drawn completion's pick. */
  complete: (completion: ComposerCompletion) => void;
  /** Closes the open completion until the trigger changes. */
  dismissAutocomplete: () => void;
};

/** What a host-drawn footer (`ComposerProps.footer`) reads and calls. */
export type ComposerFooterControls = {
  canSend: () => boolean;
  hasContent: () => boolean;
  length: () => number;
  send: () => void;
  pickFiles: () => Promise<void>;
  insertText: (text: string) => void;
  setNotice: (text: string | null) => void;
  /** A file drag is over the composer. */
  dragging: () => boolean;
};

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
   * `ComposerApi.controls`. File drops still land in the editor.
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
  history?: HistorySource;
  /** The host draws the completions (React's popups): the editor reports the open trigger and hands it the list keys instead of drawing its own list. */
  autocomplete?: {
    commandNames: () => string[];
    onChange: (state: ComposerAutocompleteState | null) => void;
    onKey: (key: "ArrowUp" | "ArrowDown" | "Enter" | "Tab" | "Escape") => void;
  };
  /** Controlled expansion (React's useComposerExpansion): the host owns the value and its key (expand_input); the editor reports Escape and send through onExpandedChange. */
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  onFocusChange?: (focused: boolean) => void;
  onDecorations?: (decorations: InputDecoration[]) => void;
  /** React's composer input mode: a leading `!` turns the editor into a shell command line. The handler returns false to keep the character (a host that cannot take the mode, such as the btw composer). */
  inputMode?: "normal" | "shell";
  onInputModeChange?: (mode: "normal" | "shell") => boolean | void;
  enterToSend?: boolean;
  sendDisabled?: boolean;
  /** A draft the host takes even while sending is disabled (React's `/btw`, which runs before the session's busy check). */
  sendsWhileDisabled?: (text: string) => boolean;
  /** The host holds content that goes out with the message (context chips), so Send works with no text. */
  hasExternalContent?: boolean;
  textOnly?: boolean;
  autoFocus?: boolean;
  initialText?: string;
  dictation?: Dictation;
  interceptSend?: () => boolean;
  missingAttachments?: readonly string[];
  onOpenAttachment?: (attachment: Attachment) => void;
  onSend?: (message: ComposerMessage, how: { direct: boolean }) => boolean | void;
  onDraftChange?: (text: string, entries: string[]) => void;
  onLargePasteOfferChange?: (offer: { id: number; kind: "text"; resolve: (action: "inline" | "attach", chosen: boolean, text?: string) => void } | null) => void;
  onAttachmentsChange?: (attachments: Attachment[]) => void;
  onCompositionChange?: (composing: string | null) => void;
  onReady?: (api: ComposerApi) => void;
  testID?: string;
};

type PasteOffer = { id: number; from: number; to: number; text: string; expected: string; at: number };
let nextPasteOfferId = 1;

type Edit = () => "changes" | "done";

type Waiting = "composition" | "settle" | "change" | null;

const RAISED =
  "inset-ring-[0.5px] inset-ring-black/14 shadow-[0_1px_2px_-0.5px_rgba(0,0,0,0.06),0_4px_10px_-2px_rgba(0,0,0,0.07)] dark:inset-ring-white/8 dark:shadow-[0_0_0_0.5px_rgba(0,0,0,0.55),0_2px_4px_0_rgba(0,0,0,0.25)]";
const DRAG_RING = "inset-ring-2 inset-ring-primary";

const SIGIL_WIDTH: Record<Trigger["kind"], number> = { command: 5, skill: 8, snippet: 9, mention: 13, emoji: 4 };

const SUGGESTION_ICON = {
  file: "file-text",
  folder: "folder",
  command: "slash-commands-2",
  skill: "book-open",
  snippet: "file-text",
  agent: "robot-2",
  session: "chat-3",
  emoji: null,
} satisfies Record<Suggestion["kind"], IconName | null>;

const TINT = {
  muted: "text-surface-muted-foreground",
  foreground: "text-surface-foreground",
  background: "text-surface-background",
};

/** Where a typed edit ends in the new text: the selection can still hold the previous caret. */
function typedEnd(before: string, after: string) {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1;
  let tail = 0;
  while (tail < before.length - start && tail < after.length - start && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail += 1;
  return after.length - tail;
}

function FooterButton(props: { label: string; testID: string; icon: IconName; onPress: () => void; on?: boolean }) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ pressed: props.on }}
      tooltip={props.label}
      onPress={props.onPress}
      class="size-6 items-center justify-center rounded-[7px] hover:bg-interactive-hover aria-pressed:bg-interactive-selection"
    >
      <Icon name={props.icon} class={props.on ? TINT.foreground : TINT.muted} />
    </View>
  );
}

function SuggestionRow(props: { item: Suggestion; selected: boolean; onPick: () => void; onHover: () => void }) {
  const icon = SUGGESTION_ICON[props.item.kind];
  return (
    <View
      testID={`suggestion-${props.item.key}`}
      role="option"
      accessibilityState={{ selected: props.selected }}
      focusable={false}
      onPress={props.onPick}
      onMouseEnter={props.onHover}
      class={`h-8 flex-row items-center gap-2 rounded-[6px] px-2 ${props.selected ? "bg-interactive-selection" : ""}`}
    >
      {icon ? <Icon name={icon} class={TINT.muted} /> : null}
      <Text class="shrink-0 text-[13px] leading-[18px] text-popover-foreground whitespace-nowrap">{props.item.label}</Text>
      {props.item.detail ? (
        <Text class="shrink text-[12px] leading-[18px] text-surface-muted-foreground whitespace-nowrap overflow-hidden">
          {props.item.detail}
        </Text>
      ) : null}
    </View>
  );
}

export function Composer(props: ComposerProps) {
  let input: InputRef | undefined;
  const draft = signal(props.initialText ?? "");
  const shell = () => props.inputMode === "shell";
  const pool = signal<Attachment[]>([]);
  const lineHeight = props.mobile ? PHONE_COMPOSER_LINE_HEIGHT : COMPOSER_LINE_HEIGHT;
  const textHeight = signal(lineHeight);
  const caret = signal<Bounds | null>(null);
  const localCaret = signal<Bounds | null>(null);
  const inputOrigin = signal({ x: 0, y: 0 });
  const inputWidth = signal(0);
  let triggerStartLeft: { key: string; left: number } | null = null;
  const trigger = signal<Trigger | null>(null);
  const highlighted = signal(0);
  const dismissed = signal(false);
  const focused = signal(false);
  const composing = signal(false);
  const offer = signal<PasteOffer | null>(null);
  const notice = signal<string | null>(null);
  const dragging = signal(false);
  const expanded = signal(false);
  effect(() => {
    const controlled = props.expanded;
    if (controlled !== undefined && untracked(expanded) !== controlled) expanded.set(controlled);
  });
  const mentions = signal<string[]>([]);
  const dismissedMentions = signal<string[]>([]);
  const sessionLinks = signal<{ link: string; title: string }[]>([]);
  const decorations = signal<InputDecoration[]>([]);
  const history = new DraftHistory(props.history);
  let plainPrefix = "";
  let programmatic = false;
  const mentionEntries = () => {
    const hidden = new Set(untracked(dismissedMentions));
    return [...untracked(mentions).filter((name) => !hidden.has(name)), ...[...hidden].map((name) => `\0${name}`)]
      .filter((entry) => isMentionEntryInText(entry, untracked(draft)));
  };
  const restoreMentions = (entries: string[] = []) => {
    mentions.set(entries.filter((entry) => !entry.startsWith("\0")));
    dismissedMentions.set(entries.filter((entry) => entry.startsWith("\0")).map((entry) => entry.slice(1)));
    pendingMention = null;
  };
  let pendingMention: { name: string; text: string } | null = null;
  let selection = { start: draft().length, end: draft().length };
  const report = reportFocus("textarea", { value: () => untracked(draft), selection: () => selection, node: () => input });
  let generation = 0;
  let attachmentDraftGeneration = 0;
  let edits: Edit[] = [];
  let waiting: Waiting = null;
  let waitTimer: ReturnType<typeof setTimeout> | undefined;

  const suggestions = () => {
    const current = trigger();
    if (props.autocomplete || !current || dismissed() || composing()) return [];
    return suggestionsFor(current, {
      files: props.files ?? [],
      commands: props.commands ?? [],
      skills: props.skills ?? [],
      snippets: props.snippets ?? [],
      agents: props.agents ?? [],
      sessions: props.sessions ?? [],
    });
  };
  const visible = KeepAliveVisible();
  const activeFocus = () => visible() && focused();
  effect(() => {
    if (!visible()) untracked(() => input?.blur());
  });
  const externalTrigger = computed(() => {
    const current = trigger();
    return props.autocomplete && activeFocus() && current && !dismissed() && !composing() ? current : null;
  });
  const open = () => (activeFocus() && suggestions().length > 0) || externalTrigger() !== null;
  effect(() => {
    const host = props.autocomplete;
    if (!host) return;
    const current = externalTrigger();
    const local = localCaret();
    const page = caret();
    const editor = input;
    if (!current || !local || !page || !editor) {
      triggerStartLeft = null;
      untracked(() => host.onChange(null));
      return;
    }
    const origin = inputOrigin();
    const key = `${current.kind}:${current.start}`;
    const left = origin.x + local.origin.x;
    if (triggerStartLeft?.key !== key) {
      const typed = current.end - current.start;
      triggerStartLeft = { key, left: current.start === 0 ? origin.x : left - (typed > 1 ? 0 : SIGIL_WIDTH[current.kind]) };
    }
    const top = origin.y + local.origin.y;
    untracked(() => host.onChange({
      kind: current.kind,
      query: current.query,
      caret: { top, localTop: local.origin.y, startLeft: triggerStartLeft!.left },
      pageCaret: { top: page.origin.y, bottom: page.origin.y + page.size.height },
      editor: { ref: editor, width: origin.x + inputWidth() },
    }));
  });
  effect(() => props.onFocusChange?.(activeFocus()));
  cleanup(() => {
    if (untracked(activeFocus)) props.onFocusChange?.(false);
  });
  const suggestionInsets = safeAreaInsets();
  let suggestionScroll: ScrollRef | undefined;
  const suggestionPlacement = computed(() => {
    if (!activeFocus()) return null;
    const anchor = caret();
    const kind = trigger()?.kind;
    const count = suggestions().length;
    return anchor && kind && count > 0 ? autocompleteOverlay(anchor, kind, count, suggestionInsets()) : null;
  });
  const suggestionHeight = createSizeMorph(() => suggestionPlacement()?.listHeight ?? null, () => suggestionScroll);
  const cited = () => citationsIn(draft(), pool());
  const canSend = () => (!props.sendDisabled || props.sendsWhileDisabled?.(draft()) === true)
    && (draft().trim().length > 0 || cited().length > 0 || props.hasExternalContent === true);
  const editorHeight = () =>
    Math.min(Math.max(textHeight(), lineHeight), lineHeight * COMPOSER_MAX_LINES);

  const commandNames = computed(() => props.autocomplete?.commandNames()
    ?? [...reservedComposerCommandNames(props.commands ?? [])]);

  // React's decoration field keeps the last typed edit's end across language context changes,
  // so the token under the caret stays plain text until the next edit (composerLanguage.ts).
  let lastTypingEnd: number | null = null;
  const decorate = (text: string, typingEnd: number | null) => {
    lastTypingEnd = typingEnd;
    const scanFrom = text.startsWith(plainPrefix) ? Math.max(0, plainPrefix.length - 1) : 0;
    if (!/[@`\[*_!#>~$¥￥＄+/-]|[0-9][.)]/.test(text.slice(scanFrom))) {
      plainPrefix = text;
      chipPointer.replaceChips([]);
      if (untracked(decorations).length > 0) {
        decorations.set([]);
        props.onDecorations?.([]);
      }
      return;
    }
    plainPrefix = "";
    const taken = new Set(untracked(dismissedMentions));
    const reading = ComposerLanguage.read(text, {
      shell: false,
      agents: (props.agents ?? []).map((a) => a.name.toLowerCase()).filter((name) => !taken.has(name)),
      mentions: untracked(mentions).filter((name) => !taken.has(name)),
      commands: untracked(commandNames),
      skills: (props.skills ?? []).map((s) => s.name.toLowerCase()),
      snippets: (props.snippets ?? []).map((s) => s.name.toLowerCase()),
      attachments: untracked(pool).map((a) => a.filename),
      missing: [...(props.missingAttachments ?? [])],
      sessions: untracked(sessionLinks),
      typingEnd: typingEnd ?? undefined,
    });
    chipPointer.replaceChips(reading.chips);
    const list = decorationsFor(reading, text, {
      fontSize: COMPOSER_FONT_SIZE,
      light: colorScheme() === "light",
      pressable: (chip) => chip.kind === "attachment" && props.onOpenAttachment !== undefined,
    });
    decorations.set(list);
    props.onDecorations?.(list);
  };

  const chipPointer = chipInteraction({
    text: () => untracked(draft),
    attachments: () => untracked(pool),
    openAttachment: (attachment) => props.onOpenAttachment?.(attachment),
    editMention: (name, end) => {
      dismissedMentions.update((all) => [...all, name]);
      props.onDraftChange?.(untracked(draft), mentionEntries());
      decorate(untracked(draft), lastTypingEnd);
      input?.setSelection(end);
    },
  });

  effect(() => {
    pool();
    sessionLinks();
    commandNames();
    fileIconRevision();
    decorate(untracked(draft), lastTypingEnd);
  });

  const snippetsEnabled = select(useUIStore, (state) => state.snippetPickerEnabled);

  const updateTrigger = () => {
    if (selection.start !== selection.end) {
      trigger.set(null);
      return;
    }
    const next = resolveTrigger(untracked(draft), selection.end, untracked(snippetsEnabled));
    const previous = untracked(trigger);
    if (!next || !previous || next.kind !== previous.kind || next.start !== previous.start || next.query !== previous.query) {
      highlighted.set(0);
    }
    trigger.set(next);
  };

  // The setting flips while a "#" query is open (or typed text now qualifies): resolve again
  // instead of waiting for the next keystroke. The first run only records the value.
  let seenSnippetsEnabled = untracked(snippetsEnabled);
  effect(() => {
    const enabled = snippetsEnabled();
    if (enabled === seenSnippetsEnabled) return;
    seenSnippetsEnabled = enabled;
    untracked(updateTrigger);
  });

  const waitFor = (state: Exclude<Waiting, null>, ms: number) => {
    clearTimeout(waitTimer);
    waiting = state;
    waitTimer = setTimeout(() => {
      if (state === "composition") composing.set(false);
      if (state === "change") pendingMention = null;
      runEdits();
    }, ms);
  };

  const cancelEdits = () => {
    generation += 1;
    attachmentDraftGeneration += 1;
    edits = [];
    waiting = null;
    clearTimeout(waitTimer);
    pendingMention = null;
  };

  const runEdits = () => {
    clearTimeout(waitTimer);
    waiting = null;
    while (edits.length > 0) {
      if (untracked(composing)) {
        input?.commitComposition();
        waitFor("composition", COMMIT_WAIT_MS);
        return;
      }
      const edit = edits.shift()!;
      if (edit() === "changes") {
        waitFor("change", CHANGE_WAIT_MS);
        return;
      }
    }
  };

  const edit = (action: Edit) => {
    const at = generation;
    edits.push(() => (at === generation ? action() : "done"));
    if (waiting === null) runEdits();
  };

  const notifyAttachments = () => props.onAttachmentsChange?.(untracked(pool));

  const insertAtCaret = (text: string) =>
    edit(() => {
      programmatic = true;
      input?.insertText(text);
      return "changes";
    });

  const applyCompletion = (completion: ComposerCompletion) => edit(() => {
    const current = untracked(trigger);
    if (!current && !completion.whole) return "done";
    const text = untracked(draft);
    const start = completion.whole ? 0 : current?.start ?? 0;
    const end = completion.whole ? text.length : current?.end ?? start;
    const name = completion.confirms;
    // Confirm after the input replaces the trigger. Painting a chip over the
    // old query first makes Chromium inherit the hidden chip source's style.
    pendingMention = name ? { name, text: text.slice(0, start) + completion.insert + text.slice(end) } : null;
    const session = completion.session;
    if (session) sessionLinks.update((all) => [...all, { link: sessionLink(session.id), title: session.title }]);
    programmatic = true;
    // The typed token can already be a chip at this range: a confirmed mention, or a known agent
    // painted once the caret left it. Replacing a chip makes Chromium carry the hidden chip
    // source's style into the new text, so an identical token only gets its separator appended.
    const unchanged = completion.insert === `${text.slice(start, end)} `;
    input?.setSelection(unchanged ? end : start, end);
    input?.insertText(unchanged ? " " : completion.insert);
    return "changes";
  });

  const pick = (item: Suggestion | undefined) => {
    if (!item) return;
    if (item.kind === "command" && props.onPickCommand?.(item.key)) {
      dismissed.set(true);
      return;
    }
    applyCompletion({ insert: `${item.insert} `, confirms: item.confirms, session: item.session });
  };

  const attach = (incoming: IncomingFile[], source: Attachment["source"] = "paste", isCurrentTarget?: () => boolean) => {
    const accepted = incoming.filter((file) => file.size <= MAX_INLINE_ATTACHMENT_BYTES);
    if (accepted.length < incoming.length) {
      const refused = incoming.find((file) => file.size > MAX_INLINE_ATTACHMENT_BYTES);
      if (refused) notice.set(`${refused.name} is too large to attach`);
    }
    if (accepted.length === 0) return;
    edit(() => {
      if (isCurrentTarget && !isCurrentTarget()) return "done";
      const names = assignAttachmentFilenames(
        accepted,
        untracked(pool).map((a) => a.filename),
      );
      const added = accepted.map((file, index) => ({
        id: allocateComposerAttachmentId(),
        filename: names[index],
        mimeType: file.mimeType,
        size: file.size,
        source,
        file: file.file,
        text: file.text,
      }));
      pool.update((current) => [...current, ...added]);
      notifyAttachments();
      const before = untracked(draft).slice(0, selection.start);
      const lead = before.length > 0 && !/\s$/.test(before) ? " " : "";
      input?.focus();
      programmatic = true;
      input?.insertText(`${lead}${added.map((a) => citationOf(a.filename)).join(" ")} `);
      return "changes";
    });
  };

  cleanup(cancelEdits);

  const pickFiles = async () => {
    if (props.textOnly) return;
    const openedFor = attachmentDraftGeneration;
    const isSameRuntime = captureRuntimeInstance();
    const isCurrentTarget = () => openedFor === attachmentDraftGeneration && isSameRuntime();
    const picked = await pickComposerFiles(MAX_ATTACHMENT_BYTES);
    if (!isCurrentTarget()) return;
    if (picked.tooLarge) notice.set(`${picked.tooLarge} is too large to attach`);
    attach(picked.files, "pick", isCurrentTarget);
  };

  const removeAttachment = (attachment: Attachment) =>
    edit(() => {
      pool.update((current) => current.filter((a) => a.id !== attachment.id));
      notifyAttachments();
      const text = untracked(draft);
      const citation = citationOf(attachment.filename);
      const at = text.indexOf(citation);
      if (at === -1) return "done";
      const end = text.charCodeAt(at + citation.length) === 32 ? at + citation.length + 1 : at + citation.length;
      programmatic = true;
      input?.setSelection(at, end);
      input?.insertText("");
      return "changes";
    });

  const onPaste = (event: PasteEvent) => {
    if (props.textOnly) {
      if (!event.text) return;
      edit(() => {
        programmatic = true;
        input?.insertText(event.text);
        return "changes";
      });
      return;
    }
    notice.set(event.tooLarge.length > 0 ? `${event.tooLarge[0].name} is too large to attach` : null);
    const files: IncomingFile[] = event.files.map((file) => ({
      name: file.name || "image.png",
      mimeType: file.type || mimeTypeOf(file.name),
      size: file.size,
      file,
    }));
    if (files.length > 0) attach(files);
    if (event.uris.length > 0) {
      // Rust reads only the files the engine saw this paste carry and the
      // clipboard still lists (null on an engine without that grant); the
      // read is async, so it lands only in the draft it was pasted into.
      const pastedFor = attachmentDraftGeneration;
      const isSameRuntime = captureRuntimeInstance();
      const isCurrentTarget = () => pastedFor === attachmentDraftGeneration && isSameRuntime();
      void PastedFiles.read(event.uris, MAX_ATTACHMENT_BYTES).then((read) => {
        if (!isCurrentTarget()) return;
        if (!read) {
          if (files.length === 0) notice.set("Copied file paths are not read by this platform; use Add attachment");
          return;
        }
        if (read.tooLarge.length > 0) notice.set(`${read.tooLarge[0]} is too large to attach`);
        else if (read.rejected.length > 0) notice.set(`${read.rejected[0]} could not be read`);
        attach(
          read.items.map((file) => ({
            name: file.filename,
            mimeType: file.mime,
            size: file.size,
            file: new File([file.bytes], file.filename, { type: file.mime }),
          })),
          "paste",
          isCurrentTarget,
        );
      });
    }
    if (files.length > 0 || event.uris.length > 0) return;
    if (event.tooLarge.length > 0 || !event.text) return;
    const text = event.text;
    if (isLargePaste(text) && !props.textOnly) {
      // React's useComposerPaste defers the insertion: the draft stays as it was and the floating
      // LargeTextPasteChoice above the composer takes the key; the choice inserts text or a citation.
      const before = untracked(draft);
      const at = selection.start;
      offer.set({ id: nextPasteOfferId++, from: at, to: selection.end, text, expected: before, at });
      return;
    }
    edit(() => {
      programmatic = true;
      input?.insertText(text);
      return "changes";
    });
  };

  const resolveOffer = (action: "attach" | "inline", _chosen: boolean, typedText?: string) => {
    const current = untracked(offer);
    if (!current) return;
    offer.set(null);
    if (action === "attach") {
      edit(() => {
        const filename = nextPastedContextFilename(untracked(pool).map((a) => a.filename));
        pool.update((all) => [
          ...all,
          { id: allocateComposerAttachmentId(), filename, mimeType: "text/plain", size: current.text.length, source: "large-paste", text: current.text },
        ]);
        notifyAttachments();
        input?.focus();
        programmatic = true;
        input?.setSelection(current.from, current.to);
        input?.insertText(citationOf(filename));
        notice.set(`${current.text.split("\n").length} lines attached as ${filename}`);
        return "changes";
      });
      return;
    }
    edit(() => {
      input?.focus();
      programmatic = true;
      input?.setSelection(current.from, current.to);
      input?.insertText(current.text + (typedText ?? ""));
      return "changes";
    });
  };

  let notifiedPasteOfferId: number | null = null;
  effect(() => {
    const current = offer();
    if (!current) {
      if (notifiedPasteOfferId !== null) {
        notifiedPasteOfferId = null;
        props.onLargePasteOfferChange?.(null);
      }
      return;
    }
    if (notifiedPasteOfferId === current.id) return;
    notifiedPasteOfferId = current.id;
    props.onLargePasteOfferChange?.({
      id: current.id,
      kind: "text",
      resolve: (action, chosen, text) => resolveOffer(action, chosen, text),
    });
  });

  const send = (direct = false) =>
    edit(() => {
      sendNow(direct);
      return "done";
    });

  const sendNow = (direct: boolean) => {
    if (props.interceptSend?.() || !untracked(canSend)) return;
    chipPointer.hide();
    const message = { text: untracked(draft), confirmedMentions: mentionEntries(), attachments: untracked(cited) };
    if (props.onSend?.(message, { direct }) === false) return;
    history.sent(message);
    restoreMentions();
    attachmentDraftGeneration += 1;
    draft.set("");
    input?.commitComposition();
    pool.set([]);
    offer.set(null);
    notice.set(null);
    trigger.set(null);
    selection = { start: 0, end: 0 };
    decorate("", null);
    if (untracked(expanded)) setExpanded(false);
  };

  const setExpanded = (next: boolean, focus = true) => {
    expanded.set(next);
    props.onExpandedChange?.(next);
    if (focus) input?.focus();
  };

  // React's applyHistoryValue: an older entry puts the caret at its start, a newer one or a pick at its end.
  const shownDraft = () => ({ text: untracked(draft), attachments: untracked(pool) });
  const applyRecalled = (recalled: HistoryDraft | null, caret: "start" | "end") => {
    if (!recalled) return false;
    chipPointer.hide();
    const { text, attachments } = recalled;
    // A paste or pick still being read belongs to the draft it was made in.
    attachmentDraftGeneration += 1;
    draft.set(text);
    pool.set([...attachments]);
    notifyAttachments();
    const at = caret === "start" ? 0 : text.length;
    selection = { start: at, end: at };
    input?.setSelection(at);
    decorate(text, null);
    props.onDraftChange?.(text, mentionEntries());
    return true;
  };
  const recall = (step: -1 | 1) => applyRecalled(history.step(step, shownDraft()), step === -1 ? "start" : "end");
  const canRecall = computed(() => activeFocus() && !open() && !composing() && history.canStep(draft()));

  effect(() => {
    if (!canRecall()) return;
    return keymap.bind({ up: () => void recall(-1), down: () => void recall(1) }, { when: "always" });
  });

  effect(() => {
    if (!activeFocus() || props.expanded !== undefined) return;
    return keymap.bind("mod+shift+e", () => setExpanded(!untracked(expanded)), { when: "always" });
  });

  effect(() => {
    if (!visible() || !expanded() || open()) return;
    return keymap.bind("escape", () => setExpanded(false), { when: "always" });
  });

  const highlightedItem = () => {
    const items = untracked(suggestions);
    return items[Math.min(untracked(highlighted), items.length - 1)];
  };

  const moveHighlight = (delta: number) => {
    const count = untracked(suggestions).length;
    if (count === 0) return;
    const next = (untracked(highlighted) + delta + count) % count;
    highlighted.set(next);
    const placement = untracked(suggestionPlacement);
    if (placement && count * AUTOCOMPLETE_ROW_HEIGHT > placement.listHeight) {
      suggestionScroll?.scrollTo({ y: Math.max(0, (next + 1) * AUTOCOMPLETE_ROW_HEIGHT - placement.listHeight), animated: false });
    }
  };

  effect(() => {
    const host = props.autocomplete;
    if (!host || !externalTrigger()) return;
    return keymap.bind(
      {
        up: () => host.onKey("ArrowUp"),
        down: () => host.onKey("ArrowDown"),
        enter: () => host.onKey("Enter"),
        tab: () => host.onKey("Tab"),
        escape: () => host.onKey("Escape"),
      },
      { when: "always", repeat: true },
    );
  });

  // React's getDropdownNavigationKey makes Ctrl+N and Ctrl+P step an open list before the app's own
  // New chat and Command Palette chords see the key. The list is open only while the field has the
  // focus, so the binding sits on it (`forFocus`) and above the app chords (`overFocused`), as the
  // dropdowns' list keys do.
  effect(() => {
    const host = props.autocomplete;
    if (!host || !externalTrigger()) return;
    return keymap.bind(
      {
        "ctrl+n": () => host.onKey("ArrowDown"),
        "ctrl+p": () => host.onKey("ArrowUp"),
      },
      { when: "always", forFocus: true, overFocused: true, repeat: true },
    );
  });

  // React's editor takes Ctrl+P/Ctrl+N while a completion popup is open (its preventDefault
  // keeps them from the window dispatcher); the field owns those chords here the same way.
  useShortcutChordCapture(() => (externalTrigger() || suggestionPlacement() ? ["mod+p", "ctrl+p", "mod+n", "ctrl+n"] : null));

  const complete = (completion: ComposerCompletion) => {
    applyCompletion(completion);
    dismissed.set(true);
  };

  effect(() => {
    if (!suggestionPlacement()) return;
    return keymap.bind(
      {
        up: () => moveHighlight(-1),
        down: () => moveHighlight(1),
        enter: () => pick(highlightedItem()),
        tab: () => pick(highlightedItem()),
        escape: () => dismissed.set(true),
      },
      { when: "always", repeat: true },
    );
  });

  effect(() => {
    if (!suggestionPlacement()) return;
    return keymap.bind(
      {
        "ctrl+n": () => moveHighlight(1),
        "ctrl+p": () => moveHighlight(-1),
      },
      { when: "always", forFocus: true, overFocused: true, repeat: true },
    );
  });

  effect(() => {
    if (!activeFocus()) return;
    return keymap.bind("mod+enter", () => send(true), { when: "always" });
  });

  effect(() => {
    if (!offer()) return;
    return keymap.bind("escape", () => resolveOffer("inline", true), { when: "always" });
  });

  // React's createComposerKeyHandler leaves shell mode on Escape, and on Backspace once the line is empty.
  effect(() => {
    if (!shell() || !activeFocus()) return;
    return keymap.bind("escape", () => props.onInputModeChange?.("normal"), { when: "always" });
  });

  effect(() => {
    if (!shell() || draft().length !== 0) return;
    return keymap.bind("backspace", () => props.onInputModeChange?.("normal"), { when: "always", forFocus: true, overFocused: true });
  });

  const footerControls: ComposerFooterControls = {
    canSend,
    hasContent: () => draft().trim().length > 0 || cited().length > 0,
    length: () => draft().length,
    send: () => send(),
    pickFiles,
    insertText: insertAtCaret,
    setNotice: (text) => notice.set(text),
    dragging,
  };

  props.onReady?.({
    focus: () => input?.focus(),
    blur: () => input?.blur(),
    collapseFullscreen: () => { if (untracked(expanded)) setExpanded(false, false); },
    send: () => send(),
    pickFiles,
    redirectKey: (event) => {
      const { control, alt, platform: command } = event.modifiers;
      if (!untracked(visible) || untracked(focused) || control || alt || command || [...event.key].length !== 1) return false;
      input?.focus();
      insertAtCaret(event.key);
      return true;
    },
    insertText: insertAtCaret,
    historySearchQuery: () => (open() || offer() !== null ? null : untracked(draft).slice(selection.start, selection.end)),
    complete,
    dismissAutocomplete: () => dismissed.set(true),
    pickHistory: (index, expected) => applyRecalled(history.jumpTo(index, shownDraft(), expected), "end"),
    setText: (text) => {
      chipPointer.hide();
      draft.set(text);
      restoreMentions(mentionEntries());
      decorate(text, null);
    },
    setDraft: (message) => {
      chipPointer.hide();
      cancelEdits();
      for (const attachment of message.attachments) nextAttachmentId = Math.max(nextAttachmentId, attachment.id + 1);
      restoreMentions(message.confirmedMentions);
      draft.set(message.text);
      pool.set(message.attachments);
      selection = { start: message.text.length, end: message.text.length };
      input?.setSelection(message.text.length);
      offer.set(null);
      trigger.set(null);
      notice.set(null);
      decorate(message.text, null);
    },
    setNotice: (text) => notice.set(text),
    resetDraft: () => {
      chipPointer.hide();
      cancelEdits();
      history.clear();
      restoreMentions();
      pool.set([]);
      offer.set(null);
      trigger.set(null);
      notice.set(null);
      draft.set("");
      selection = { start: 0, end: 0 };
      decorate("", null);
    },
    text: () => untracked(draft),
    attachments: () => untracked(pool),
    attach: (files) => attach(files),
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
    return measured?.text === fullPlaceholder() && editorWidth() > 0 && measured.width + 12 > editorWidth()
      ? t("chat.chatInput.placeholder.chatCompact")
      : fullPlaceholder();
  };

  return (
    <FileDropZone
      testID={props.testID ?? "composer"}
      class={props.bare ? `w-full ${expanded() ? "flex min-h-0 flex-1 flex-col" : ""}` : `w-full max-w-[720px] self-center ${expanded() ? "flex-1" : ""}`}
      onFiles={({ files }) => {
        dragging.set(false);
        if (props.textOnly) return;
        if (files.rejected.length > 0) notice.set(`${files.rejected[0]} could not be read`);
        attach(
          files.items.map((file) => ({
            name: file.filename,
            mimeType: file.mime,
            size: file.size,
            file: new File([file.bytes], file.filename, { type: file.mime }),
          })),
          "drop",
        );
      }}
    >
      <If when={suggestionPlacement()}>
        {(overlay) => (
          <Overlay anchor={overlay().anchor} placement={overlay().side} align="start" offset={6} margin={8}>
            <View
              testID="suggestions"
              role="listbox"
              class="rounded-[10px] bg-popover p-1 shadow-[0_8px_24px_rgba(0,0,0,0.12)] border border-border"
              style={{ width: overlay().width }}
            >
              <Scroll ref={(ref) => (suggestionScroll = ref)} style={{ height: suggestionHeight() ?? overlay().listHeight }}>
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
        onFileDragEnter={() => {
          if (!props.textOnly) dragging.set(true);
        }}
        onFileDragLeave={() => dragging.set(false)}
      >
        <If when={cited().length > 0}>
          <View testID="attachments" class="flex-row flex-wrap gap-1.5 px-3 pt-3">
            <Each of={cited()} key={(a) => a.id}>
              {(attachment) => (
                <View
                  testID={`attachment-${attachment().filename}`}
                  class="h-7 flex-row items-center gap-1.5 rounded-[7px] bg-muted pl-2 pr-1"
                >
                  <Icon name={isImage(attachment()) ? "image" : "file-text"} class={TINT.muted} />
                  <Text class="text-[12.5px] leading-[18px] text-surface-foreground whitespace-nowrap">
                    {attachment().filename}
                  </Text>
                  <View
                    testID={`remove-${attachment().filename}`}
                    role="button"
                    accessibilityLabel={`Remove ${attachment().filename}`}
                    onPress={() => removeAttachment(attachment())}
                    class="size-5 items-center justify-center rounded-[5px] hover:bg-interactive-hover"
                  >
                    <Icon name="close" class={TINT.muted} />
                  </View>
                </View>
              )}
            </Each>
          </View>
        </If>
        <View testID="chat-input" class={`relative pt-4 ${props.bare ? `min-h-[52px] ${props.mobile ? "pb-2.5" : expanded() ? "pb-4" : "pb-2"}` : "pb-[15px]"} ps-[13px] ${expanded() ? props.bare ? "flex min-h-0 flex-1 flex-col" : "flex-1" : ""}`}>
          <If when={usesDefaultPlaceholder()}>
            <View accessibilityElementsHidden class="invisible pointer-events-none absolute inset-0 flex-row items-start">
              <Text
                class={`shrink-0 whitespace-nowrap ${props.mobile ? "text-[16px] leading-[24px]" : "text-[14px] leading-[21px]"}`}
                onTextLayout={({ lines }) => placeholderMeasure.set({ text: fullPlaceholder(), width: lines[0]?.bounds.size.width ?? 0 })}
              >{fullPlaceholder()}</Text>
            </View>
          </If>
          <If when={draft().trim() === ""}>
            <Text class="pointer-events-none absolute start-[13px] top-4 text-[14px] leading-[21px] text-muted-foreground/60">
              {placeholder()}
            </Text>
          </If>
          <Input
            ref={(ref) => (input = ref)}
            testID="composer-input"
            multiline
            value={draft()}
            decorations={decorations()}
            placeholder={placeholder()}
            accessibilityLabel={placeholder()}
            autoFocus={props.autoFocus}
            autoCorrect={AUTO_CORRECT}
            autoCapitalize="none"
            submitBehavior={props.enterToSend === false || expanded() ? "newline" : "submit"}
            returnKeyType="send"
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
              if (!programmatic && !shell() && props.onInputModeChange && value === `!${previous}`) {
                if (props.onInputModeChange("shell") !== false) {
                  input?.setSelection(0, 1);
                  input?.insertText("");
                  return;
                }
              }
              if (value === "") dismissedMentions.set([]);
              const inserted = value.length > untracked(draft).length;
              draft.set(value);
              const confirmed = pendingMention;
              pendingMention = null;
              if (confirmed?.text === value) {
                const { name } = confirmed;
                dismissedMentions.update((all) => all.filter((dismissed) => dismissed !== name));
                if (!untracked(mentions).includes(name)) mentions.update((all) => [...all, name]);
              }
              history.edited(value);
              decorate(value, inserted && !programmatic ? typedEnd(previous, value) : null);
              programmatic = false;
              props.onDraftChange?.(value, mentionEntries());
              if (waiting === "settle" || waiting === "change") waitFor(waiting, 0);
              dismissed.set(false);
              const pending = untracked(offer);
              if (pending && pending.expected !== value) offer.set(null);
              updateTrigger();
            }}
            onSelectionChange={(range) => {
              selection = range;
              updateTrigger();
            }}
            onCaretMove={(event) => {
              caret.set(event.pageBounds);
              localCaret.set(event.bounds);
            }}
            onCompositionChange={(event) => {
              composing.set(event.composing);
              props.onCompositionChange?.(event.composing ? event.text : null);
              if (!event.composing && waiting === "composition") waitFor("settle", COMMIT_SETTLE_MS);
            }}
            onContentSizeChange={({ size }) => textHeight.set(Math.ceil(size.height))}
            onLayout={({ bounds }) => {
              editorWidth.set(bounds.size.width);
              inputOrigin.set({ x: bounds.origin.x, y: bounds.origin.y });
              inputWidth.set(bounds.size.width);
            }}
            onFocus={() => { trace("chat-focus", "composer-input-focus", { t: Date.now() }); focused.set(true); report.onFocus(); }}
            onBlur={() => { trace("chat-focus", "composer-input-blur", { t: Date.now() }); chipPointer.hide(); focused.set(false); report.onBlur(); }}
            onSubmit={() => { if (visible()) send(); }}
            captureKeys={externalTrigger() || suggestionPlacement() ? ["ctrl+p", "ctrl+n"] : undefined}
            onKeyDown={({ key, modifiers }) => {
              if ((key !== "p" && key !== "n") || !modifiers.control || modifiers.alt || modifiers.platform || modifiers.shift) return;
              if (externalTrigger()) props.autocomplete?.onKey(key === "p" ? "ArrowUp" : "ArrowDown");
              else if (suggestionPlacement()) moveHighlight(key === "p" ? -1 : 1);
            }}
            onPaste={onPaste}
            class={`pe-3 ${props.mobile ? "text-[16px] leading-[24px]" : "text-[14px] leading-[21px]"} ${shell() ? "font-mono" : ""} text-surface-foreground placeholder:text-surface-muted-foreground/60 caret-surface-foreground`}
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
            <FooterButton testID="attach" label="Add attachment" icon="add-circle" onPress={() => void pickFiles()} />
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
    </FileDropZone>
  );
}
