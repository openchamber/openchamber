import { isMentionEntryInText } from "@/components/chat/composer/language/mentions";
import { getMarkdownAutoPairEdit, getOrderedListContinuationEdit } from "@/components/chat/composer/text";
import { cleanup, colorScheme, computed, effect, keymap, Overlay, platform, safeAreaInsets, Scroll, signal, Text, untracked, View } from "nsh";
import type { Bounds, InputRef, JSX, KeyEvent, ScrollRef } from "nsh";
import { Input } from "nsh/base";
import type { InputDecoration } from "nsh/base";
import { ComposerLanguage, FileDropZone } from "openchamber-native";

import { reportFocus, useShortcutChordCapture } from "../../host/focus";
import { reservedComposerCommandNames } from "@/components/chat/composer/submit/guestCommands";
import { t } from "../../lib/i18n";
import { captureRuntimeInstance } from "../../state/runtime-switch";
import { trace } from "../../testbuild/trace";
import { touchType } from "../../host/touch-type";
import { Icon, type IconName } from "../icon";
import { toast } from "../toast";
import { KeepAliveVisible } from "../keep-alive/keep-alive";
import { createSizeMorph } from "../size-morph";
import { autocompleteOverlay, AUTOCOMPLETE_ROW_HEIGHT } from "./autocomplete-overlay";
import { citationsIn, reserveAttachmentIds, type Attachment } from "./attachments";
import { MAX_ATTACHMENT_BYTES, type SaveMode } from "./attachment-intake";
import { chipInteraction, ChipTooltip } from "./chipInteraction";
import { decorationsFor, fileIconRevision } from "./decorations";
import { createEditorFiles, type DraftLanguage, type EditorFilesApi, type EditorWrite, type PasteChoice } from "./editor-files";
import { bindEditorKeys } from "./editor-keys";
import { createRecall, recallOncePromptsLoad } from "./recall";
import { DraftHistory, type HistoryDraft, type HistorySource } from "./history";
import { sessionLink, suggestionsFor } from "./suggestions";
import type { CommandEntry, NamedEntry, SessionEntry, Suggestion } from "./suggestions";
import { useUIStore } from "@/stores/useUIStore";
import { select } from "../../state/bind";
import { createCompletedMentions, resolveTrigger, textChange, type Trigger } from "./triggers";

export const COMPOSER_LINE_HEIGHT = 21;
/** React's phone editor (`typography-markdown`, 16/24) where the desktop one is `typography-ui-label` (14/21). */
const PHONE_COMPOSER_LINE_HEIGHT = 24;
export const COMPOSER_FONT_SIZE = 14;
const COMPOSER_MAX_LINES = 8;
const PHONE_COMPOSER_MAX_LINES = 16;
const COMMIT_WAIT_MS = 300;
const COMMIT_SETTLE_MS = 50;
const CHANGE_WAIT_MS = 150;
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

/** A completion the host picked: the text that replaces the trigger (or the whole draft), with the mention or session it confirms. */
export type ComposerCompletion = { insert: string; whole?: boolean; confirms?: string; session?: SessionEntry };

export type Dictation = {
  active: () => boolean;
  start: (insert: (text: string) => void) => void;
  stop: () => void;
};

export type ComposerApi = EditorFilesApi & {
  focus: () => void;
  blur: () => void;
  collapseFullscreen: () => void;
  send: () => void;
  pickFiles: () => Promise<void>;
  redirectKey: (event: KeyEvent) => boolean;
  insertText: (text: string) => void;
  setText: (text: string) => void;
  setDraft: (message: ComposerMessage, selectText?: boolean) => void;
  setNotice: (text: string | null) => void;
  resetDraft: () => void;
  dropWaitingSend: () => void;
  text: () => string;
  editorHeight: () => number;
  attachments: () => Attachment[];
  /** What a footer drawn outside the editor reads and calls (`ComposerProps.bare`). */
  controls: ComposerFooterControls;
  /** The history search's first query (the selected text), null while an autocomplete or a large-paste offer holds the keys (React's guards, tracked); its pick (React's jumpTo), false when the entry moved. */
  historySearchQuery: () => string | null; pickHistory: (index: number, expected: HistoryDraft) => boolean;
  /** Replaces the open trigger with a host-drawn completion's pick. */
  complete: (completion: ComposerCompletion) => void;
  /** Closes the open completion until the trigger changes. */
  dismissAutocomplete: () => void;
  confirmMentions: (names: readonly string[]) => void;
  showSessionLink: (session: { link: string; title: string }) => void;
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
  mentionsEnabled?: boolean;
  mentionContinuesPastSpace?: (query: string) => boolean;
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
  testID?: string;
};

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
  const largeText = () => props.mobile === true || touchType();
  const lineHeight = () => (largeText() ? PHONE_COMPOSER_LINE_HEIGHT : COMPOSER_LINE_HEIGHT);
  const textHeight = signal(untracked(lineHeight));
  const caret = signal<Bounds | null>(null);
  const localCaret = signal<Bounds | null>(null);
  const inputOrigin = signal({ x: 0, y: 0 });
  const inputWidth = signal(0);
  let triggerStartLeft: { key: string; left: number } | null = null;
  const tokenMeasure = signal<{ text: string; width: number } | null>(null);
  const caretStale = signal(false);
  const trigger = signal<Trigger | null>(null);
  const highlighted = signal(0);
  const dismissed = signal(false);
  const focused = signal(false);
  const composing = signal(false);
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
  let pendingMention: { name: string; text: string; start: number; end: number } | null = null;
  const completedMentions = createCompletedMentions();
  let caretPending: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(caretPending));
  let pastedText: string | null = null;
  let selection = { start: draft().length, end: draft().length };
  const caretEdge = signal({ start: true, end: true });
  const moveSelection = (next: { start: number; end: number }) => {
    selection = next;
    const edge = { start: next.end === 0, end: next.start === untracked(draft).length };
    const shown = untracked(caretEdge);
    if (shown.start !== edge.start || shown.end !== edge.end) caretEdge.set(edge);
  };
  const report = reportFocus("textarea", { value: () => untracked(draft), selection: () => selection, node: () => input, keepsEscape: true });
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
    if (caretStale()) return;
    const origin = inputOrigin();
    const key = `${current.kind}:${current.start}`;
    const left = origin.x + local.origin.x;
    if (triggerStartLeft?.key !== key) {
      const typed = current.end - current.start;
      const token = untracked(draft).slice(current.start, current.end);
      const measured = typed > 1 && current.start > 0 ? tokenMeasure() : null;
      if (typed > 1 && current.start > 0 && measured?.text !== token) return;
      const width = measured ? measured.width : SIGIL_WIDTH[current.kind];
      triggerStartLeft = { key, left: current.start === 0 ? origin.x : Math.max(origin.x, left - width) };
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
  const hasContent = () => draft().trim().length > 0 || cited().length > 0 || props.hasExternalContent === true;
  const canSend = () => (!props.sendDisabled || props.sendsWhileDisabled?.(draft()) === true) && hasContent();
  const editorHeight = () => {
    const tallest = lineHeight() * (props.mobile ? PHONE_COMPOSER_MAX_LINES : COMPOSER_MAX_LINES);
    return Math.min(Math.max(textHeight(), lineHeight()), props.heightLimit?.(tallest) ?? tallest);
  };

  const commandNames = computed(() => props.autocomplete?.commandNames()
    ?? [...reservedComposerCommandNames(props.commands ?? [])]);

  const skillNames = computed(() => props.autocomplete?.skillNames() ?? (props.skills ?? []).map((skill) => skill.name.toLowerCase()));
  const snippetNames = computed(() => props.autocomplete?.snippetNames() ?? (props.snippets ?? []).map((snippet) => snippet.name.toLowerCase()));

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
      shell: untracked(shell),
      agents: (props.agents ?? []).map((a) => a.name.toLowerCase()).filter((name) => !taken.has(name)),
      mentions: untracked(mentions).filter((name) => !taken.has(name)),
      commands: untracked(commandNames),
      skills: untracked(skillNames),
      snippets: untracked(snippetNames),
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
    shell();
    pool();
    sessionLinks();
    commandNames();
    skillNames();
    snippetNames();
    fileIconRevision();
    decorate(untracked(draft), lastTypingEnd);
  });

  const showSessionLink = (session: { link: string; title: string }) => {
    sessionLinks.update((all) => [...all.filter((known) => known.link !== session.link), session]);
  };

  effect(() => {
    const text = draft();
    mentions();
    dismissedMentions();
    untracked(() => props.language?.onText(text, mentionEntries()));
  });

  const snippetsEnabled = select(useUIStore, (state) => state.snippetPickerEnabled);

  const updateTrigger = (cursor = selection.start) => {
    const next = resolveTrigger(untracked(draft), cursor, {
      inputMode: untracked(shell) ? "shell" : "normal",
      mentionsEnabled: props.mentionsEnabled !== false,
      snippetsEnabled: untracked(snippetsEnabled),
      inputSource: pastedText?.includes("@") ? "paste" : "manual",
      insertedText: pastedText ?? "",
      mentionContinuesPastSpace: props.mentionContinuesPastSpace,
      mentionIsCompleted: completedMentions.isCompleted,
    });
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
    untracked(() => updateTrigger());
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

  const write = (text: string, { over, pasted, focus, select: selected }: EditorWrite = {}) => {
    if (focus) input?.focus();
    programmatic = true;
    if (pasted !== undefined) pastedText = pasted;
    if (over) input?.setSelection(over.from, over.to);
    input?.insertText(text);
    if (selected) input?.setSelection(selected.start, selected.end);
  };
  const insertAtCaret = (text: string) => edit(() => {
    write(text);
    return "changes";
  });

  const applyCompletion = (completion: ComposerCompletion) => edit(() => {
    const current = untracked(trigger);
    if (!current && !completion.whole) return "done";
    const text = untracked(draft);
    const start = completion.whole ? 0 : current?.start ?? 0;
    const end = completion.whole ? text.length : Math.max(start, current?.kind === "command" ? current.end : selection.start);
    const name = completion.confirms;
    // Confirm after the input replaces the trigger. Painting a chip over the
    // old query first makes Chromium inherit the hidden chip source's style.
    pendingMention = name ? { name, text: text.slice(0, start) + completion.insert + text.slice(end), start, end: start + completion.insert.length - 1 } : null;
    const session = completion.session;
    if (session) showSessionLink({ link: sessionLink(session.id), title: session.title });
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

  const files = createEditorFiles({
    text: () => untracked(draft),
    selection: () => selection,
    attachments: () => untracked(pool),
    addAttachments: (added) => {
      pool.update((current) => [...current, ...added]);
      notifyAttachments();
    },
    addCited: (added) => { pool.set([...untracked(pool), ...added]); decorate(untracked(draft), lastTypingEnd); },
    edit,
    write,
    focus: () => input?.focus(),
    draftGuard: () => {
      const openedFor = attachmentDraftGeneration;
      const isSameRuntime = captureRuntimeInstance();
      return () => openedFor === attachmentDraftGeneration && isSameRuntime();
    },
    shell: () => untracked(shell),
    textOnly: () => props.textOnly === true,
    imageSaveMode: () => props.imageSaveMode?.() ?? "attach",
    setNotice: (text) => notice.set(text),
    onChoice: (choice) => props.onLargePasteOfferChange?.(choice),
    language: () => props.language,
    showSessionLink,
  });
  cleanup(cancelEdits);

  const send = (direct = false) =>
    edit(() => {
      sendNow(direct);
      return "done";
    });

  const sendNow = (direct: boolean) => {
    if (untracked(files.offered)) return;
    if (files.afterReading(() => sendNow(direct))) return;
    if (props.interceptSend?.() || !untracked(canSend)) return;
    chipPointer.hide();
    const message = { text: untracked(draft), confirmedMentions: mentionEntries(), attachments: untracked(cited) };
    const sent = props.onSend?.(message, { direct });
    if (sent === false) return;
    history.sent(message);
    restoreMentions();
    completedMentions.clear();
    files.forgetPastedIds();
    attachmentDraftGeneration += 1;
    draft.set("");
    input?.commitComposition();
    if (sent === "keep-files") notifyAttachments();
    else pool.set([]);
    files.closeOffer();
    notice.set(null);
    trigger.set(null);
    moveSelection({ start: 0, end: 0 });
    decorate("", null);
    if (untracked(expanded)) setExpanded(false);
  };

  const setExpanded = (next: boolean, focus = true) => {
    expanded.set(next);
    props.onExpandedChange?.(next);
    if (focus) input?.focus();
  };

  const recalls = createRecall({ history, draft, attachments: pool, shell, hasComments: () => props.hasComments === true, caretEdge });
  const shownDraft = () => ({ text: untracked(draft), attachments: untracked(pool) });
  const applyRecalled = (recalled: HistoryDraft | null, caret: "start" | "end") => {
    if (!recalled) return false;
    chipPointer.hide();
    const { text, attachments } = recalls.show(recalled);
    // A paste or pick still being read belongs to the draft it was made in.
    attachmentDraftGeneration += 1;
    completedMentions.clear();
    files.forgetPastedIds();
    trigger.set(null);
    draft.set(text);
    pool.set([...attachments]);
    notifyAttachments();
    const at = caret === "start" ? 0 : text.length;
    moveSelection({ start: at, end: at });
    input?.setSelection(at);
    decorate(text, null);
    props.onDraftChange?.(text, mentionEntries());
    return true;
  };
  const recallsAt = (edge: "start" | "end") => activeFocus() && !composing() && recalls.takesKey(edge);
  const recall = recallOncePromptsLoad({ history, draft, focused: activeFocus, takesUp: () => recallsAt("start"), recall: (step) => applyRecalled(history.step(step, shownDraft()), step === -1 ? "start" : "end") });
  const { enterSends, listTakesKeys, ownedChords } = bindEditorKeys({
    focused: activeFocus,
    mobile: () => props.mobile === true,
    expanded,
    shell,
    choiceOffered: files.offered,
    hostList: () => props.autocomplete,
    hostListOpen: () => externalTrigger() !== null,
    ownListOpen: () => suggestionPlacement() !== null,
    recallsUp: () => recallsAt("start"),
    recallsDown: () => recallsAt("end"),
    send,
    newline: () => insertAtCaret("\n"),
    continueLine: () => {
      const list = untracked(shell) ? null : getOrderedListContinuationEdit(untracked(draft), selection.start, selection.end);
      if (!list) return insertAtCaret("\n");
      edit(() => {
        write(list.insert, { over: list, select: { start: list.selectionStart, end: list.selectionEnd } });
        return "changes";
      });
    },
    recall: (step) => void recall(step),
    keepInline: files.keepInline,
    leaveShell: () => void props.onInputModeChange?.("normal"),
    closeOwnList: () => dismissed.set(true),
    collapse: () => setExpanded(false),
    onEscape: () => props.onEscape,
  });

  effect(() => {
    if (!activeFocus() || props.expanded !== undefined) return;
    return keymap.bind("mod+shift+e", () => setExpanded(!untracked(expanded)), { when: "always" });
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

  // React's editor takes Ctrl+P/Ctrl+N while a completion popup is open, and Escape while it closes or leaves
  // something (its preventDefault keeps them from the window dispatcher); the field owns those chords the same way.
  useShortcutChordCapture(ownedChords);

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

  // React's createComposerKeyHandler leaves shell mode on Escape, and on Backspace once the line is empty.
  effect(() => {
    if (!shell() || draft().length !== 0) return;
    return keymap.bind("backspace", () => props.onInputModeChange?.("normal"), { when: "always", forFocus: true, overFocused: true });
  });

  const footerControls: ComposerFooterControls = {
    canSend,
    hasContent,
    length: () => draft().length,
    send: () => send(),
    pickFiles: files.pickFiles,
    insertText: insertAtCaret,
    setNotice: (text) => notice.set(text),
    dragging,
  };

  props.onReady?.({
    focus: () => input?.focus(),
    blur: () => input?.blur(),
    collapseFullscreen: () => { if (untracked(expanded)) setExpanded(false, false); },
    send: () => send(),
    pickFiles: files.pickFiles,
    redirectKey: (event) => {
      const { control, alt, platform: command } = event.modifiers;
      if (!untracked(visible) || untracked(focused) || control || alt || command || [...event.key].length !== 1) return false;
      const end = untracked(draft).length;
      input?.focus();
      input?.setSelection(end, end);
      if (platform.os !== "web") insertAtCaret(event.key);
      return true;
    },
    insertText: insertAtCaret,
    historySearchQuery: () => (open() || files.offered() ? null : untracked(draft).slice(selection.start, selection.end)),
    complete,
    dismissAutocomplete: () => dismissed.set(true),
    confirmMentions: (names) => {
      const known = untracked(mentions);
      const added = names.filter((name) => !known.includes(name));
      if (added.length === 0) return;
      mentions.set([...known, ...added]);
      decorate(untracked(draft), lastTypingEnd);
    },
    showSessionLink,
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
      input?.setSelection(start, message.text.length);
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
    return measured?.text === fullPlaceholder() && editorWidth() > 0 && measured.width + 12 > editorWidth()
      ? t("chat.chatInput.placeholder.chatCompact")
      : fullPlaceholder();
  };

  return (
    <FileDropZone
      testID={props.testID ?? "composer"}
      class={props.bare ? `w-full ${expanded() ? "flex min-h-0 flex-1 flex-col" : ""}` : `w-full max-w-[45rem] self-center ${expanded() ? "flex-1" : ""}`}
      onFiles={({ files: dropped }) => {
        dragging.set(false);
        if (props.textOnly) return;
        if (dropped.rejected.length > 0) toast.error(t("chat.chatInput.toast.attachNamedFailed", { name: dropped.rejected[0] }));
        files.attach(
          dropped.items.map((file) => ({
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
        <View
          testID="chat-input"
          onTouchStart={() => { if (untracked(externalTrigger)) props.autocomplete?.onKey("Escape"); }}
          class={`relative pt-4 ${props.bare ? `min-h-[52px] ${props.mobile ? "pb-2.5" : expanded() ? "pb-4" : "pb-2"}` : "pb-[15px]"} ps-[13px] ${expanded() ? props.bare ? "flex min-h-0 flex-1 flex-col" : "flex-1" : ""}`}>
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
          <If when={draft().trim() === ""}>
            <Text class={`pointer-events-none absolute start-[13px] top-4 ${largeText() ? "text-[16px] leading-[24px]" : "text-[14px] leading-[21px]"} text-muted-foreground/60`}>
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
              if ((!programmatic || pastedText !== null) && !shell() && props.onInputModeChange && value.startsWith("!")) {
                if (props.onInputModeChange("shell") !== false) {
                  const caretAfter = Math.max(0, textChange(previous, value, selection.start).from + value.length - previous.length - 1);
                  pastedText = null;
                  trigger.set(null);
                  input?.setSelection(0, 1);
                  input?.insertText("");
                  if (caretAfter > 0) input?.setSelection(caretAfter);
                  return;
                }
              }
              const typed = selection;
              if (!programmatic && pastedText === null && !shell() && !untracked(composing) && !untracked(listTakesKeys)
                && value.length === previous.length - (typed.end - typed.start) + 1
                && value.startsWith(previous.slice(0, typed.start)) && value.endsWith(previous.slice(typed.end))) {
                const pair = getMarkdownAutoPairEdit(previous, value.charAt(typed.start), typed.start, typed.end);
                if (pair) {
                  programmatic = true;
                  input?.setSelection(typed.start, typed.start + 1);
                  input?.insertText(pair.insert);
                  input?.setSelection(pair.selectionStart, pair.selectionEnd);
                  return;
                }
              }
              if (value === "") dismissedMentions.set([]);
              const change = textChange(previous, value, selection.start);
              const changeEnd = change.from + change.inserted;
              completedMentions.change(change);
              draft.set(value);
              files.onTextChange(value, change);
              const confirmed = pendingMention;
              pendingMention = null;
              if (confirmed?.text === value) {
                const { name } = confirmed;
                completedMentions.add(confirmed.start, confirmed.end);
                dismissedMentions.update((all) => all.filter((dismissed) => dismissed !== name));
                if (!untracked(mentions).includes(name)) mentions.update((all) => [...all, name]);
              }
              decorate(value, programmatic ? null : changeEnd);
              programmatic = false;
              props.onDraftChange?.(value, mentionEntries());
              if (waiting === "settle" || waiting === "change") waitFor(waiting, 0);
              dismissed.set(false);
              updateTrigger(changeEnd);
              caretStale.set(true);
              clearTimeout(caretPending);
              caretPending = setTimeout(() => {
                caretPending = undefined;
                pastedText = null;
                caretStale.set(false);
              }, 50);
            }}
            onSelectionChange={(range) => {
              moveSelection(range);
              if (caretPending === undefined) return;
              clearTimeout(caretPending);
              caretPending = undefined;
              updateTrigger();
              pastedText = null;
            }}
            onCaretMove={(event) => {
              caret.set(event.pageBounds);
              localCaret.set(event.bounds);
              caretStale.set(false);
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
            captureKeys={listTakesKeys() ? ["ctrl+p", "ctrl+n"] : undefined}
            onKeyDown={({ key, modifiers }) => {
              if ((key !== "p" && key !== "n") || !modifiers.control || modifiers.alt || modifiers.platform || modifiers.shift) return;
              if (externalTrigger()) props.autocomplete?.onKey(key === "p" ? "ArrowUp" : "ArrowDown");
              else if (suggestionPlacement()) moveHighlight(key === "p" ? -1 : 1);
            }}
            onPaste={files.onPaste}
            class={`pe-3 ${largeText() ? "text-[16px] leading-[24px]" : "text-[14px] leading-[21px]"} ${shell() ? "font-mono" : ""} text-surface-foreground placeholder:text-surface-muted-foreground/60 caret-surface-foreground`}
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
    </FileDropZone>
  );
}
