import { cleanup, colorScheme, computed, effect, safeAreaInsets, signal, untracked, type Bounds, type InputRef, type ScrollRef } from "nsh";
import type { InputDecoration } from "nsh/base";
import { ComposerLanguage } from "openchamber-native";
import type { Chip } from "openchamber-native";

import { isMentionEntryInText } from "@/components/chat/composer/language/mentions";
import { reservedComposerCommandNames } from "@/components/chat/composer/submit/guestCommands";
import { hasRightToLeftText, proseTextDirection } from "@/lib/i18n/textDirection";
import { useUIStore } from "@/stores/useUIStore";

import { reportFocus } from "../../host/focus";
import { touchType } from "../../host/touch-type";
import { select } from "../../state/bind";
import { captureRuntimeInstance } from "../../state/runtime-switch";
import { KeepAliveVisible } from "../keep-alive/keep-alive";
import { createSizeMorph } from "../size-morph";
import { citationsIn, type Attachment } from "./attachments";
import { autocompleteOverlay } from "./autocomplete-overlay";
import { chipInteraction } from "./chipInteraction";
import type { ComposerProps } from "./Composer";
import {
  CHANGE_WAIT_MS,
  COMMIT_WAIT_MS,
  COMPOSER_MAX_LINES,
  PHONE_COMPOSER_MAX_LINES,
  type ComposerCompletion,
  type Edit,
  type Waiting,
} from "./composer-model";
import { SIGIL_WIDTH } from "./composer-parts";
import { chipFontSize, composerLineHeight } from "./composer-text";
import { decorationsFor, fileIconRevision } from "./decorations";
import { createEditorFiles, type EditorWrite, type LinkChip } from "./editor-files";
import { DraftHistory } from "./history";
import { sessionLink, suggestionsFor, type Suggestion } from "./suggestions";
import { createCompletedMentions, resolveTrigger, type Trigger } from "./triggers";

const FIELD_END = 0x7fffffff;

export function createComposerEditing(props: ComposerProps) {
  let input: InputRef | undefined;
  const draft = signal(props.initialText ?? "");
  const shell = () => props.inputMode === "shell";
  const pool = signal<Attachment[]>([]);
  const largeText = () => props.mobile === true || touchType() || shell();
  const lineHeight = () => composerLineHeight(largeText());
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
  const linkChips = signal<LinkChip[]>([]);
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
  let pendingMention: { name: string; text: string; start: number; end: number; asTyped?: boolean } | null = null;
  const completedMentions = createCompletedMentions();
  let caretPending: ReturnType<typeof setTimeout> | undefined;
  let caretStays: ReturnType<typeof setTimeout> | undefined;
  let caretBefore: number | undefined;
  cleanup(() => clearTimeout(caretPending));
  cleanup(() => clearTimeout(caretStays));
  let pastedText: string | null = null;
  let written: { text: string; selection: { start: number; end: number } } | null = null;
  let selection = { start: draft().length, end: draft().length };
  const caretEdge = signal({ start: true, end: true });
  const moveSelection = (next: { start: number; end: number }) => {
    selection = next;
    const edge = { start: next.end === 0, end: next.start === untracked(draft).length };
    const shown = untracked(caretEdge);
    if (shown.start !== edge.start || shown.end !== edge.end) caretEdge.set(edge);
  };
  const report = reportFocus("textarea", { value: () => untracked(draft), selection: () => selection, node: () => input, keepsEscape: true, messageField: true });
  let generation = 0;
  let attachmentDraftGeneration = 0;
  let edits: Edit[] = [];
  let waiting: Waiting = null;
  let changeHeard = false;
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
    const text = untracked(draft);
    const lineEnd = text.indexOf("\n", current.start);
    const line = text.slice(text.lastIndexOf("\n", current.start - 1) + 1, lineEnd < 0 ? undefined : lineEnd);
    const rightToLeft = proseTextDirection(line) === "rtl";
    const edge = rightToLeft ? origin.x + inputWidth() - 12 : origin.x + 1;
    const left = origin.x + local.origin.x;
    if (triggerStartLeft?.key !== key) {
      const typed = current.end - current.start;
      const token = text.slice(current.start, current.end);
      const measured = typed > 1 && current.start > 0 ? tokenMeasure() : null;
      if (typed > 1 && current.start > 0 && measured?.text !== token) return;
      const width = measured && !(rightToLeft && local.origin.x === caretBefore) ? measured.width : SIGIL_WIDTH[current.kind];
      const start = rightToLeft ? Math.min(0, left + width - edge) : Math.max(0, left - width - edge);
      triggerStartLeft = { key, left: current.start === 0 ? 0 : start };
    }
    const top = origin.y + local.origin.y;
    untracked(() => host.onChange({
      kind: current.kind,
      query: current.query,
      caret: { top, localTop: local.origin.y, startLeft: edge + triggerStartLeft!.left },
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
    if (untracked(shell) && hasRightToLeftText(text)) {
      plainPrefix = "";
      chipPointer.replaceChips([]);
      decorations.set([{ start: 0, end: text.length, ltr: true }]);
      props.onDecorations?.(untracked(decorations));
      return;
    }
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
      sessions: untracked(linkChips).map(({ link, title }) => ({ link, title })),
      typingEnd: typingEnd ?? undefined,
    });
    chipPointer.replaceChips(reading.chips);
    const list = decorationsFor(reading, text, {
      fontSize: untracked(() => chipFontSize(largeText())),
      light: colorScheme() === "light",
      linkIcon: (chip) => linkChipOf(chip, text)?.icon,
      pressable: (chip) => (chip.kind === "attachment" && props.onOpenAttachment !== undefined)
        || (linkChipOf(chip, text)?.icon !== undefined && props.onOpenLink !== undefined),
    });
    decorations.set(list);
    props.onDecorations?.(list);
  };

  const chipPointer = chipInteraction({
    text: () => untracked(draft),
    attachments: () => untracked(pool),
    openAttachment: (attachment) => props.onOpenAttachment?.(attachment),
    linkOf: (chip) => linkChipOf(chip, untracked(draft)),
    openLink: (link) => props.onOpenLink?.(link),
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
    linkChips();
    commandNames();
    skillNames();
    snippetNames();
    fileIconRevision();
    chipFontSize(largeText());
    decorate(untracked(draft), lastTypingEnd);
  });

  const showLinkChip = (chip: LinkChip) => {
    const known = untracked(linkChips).find(({ link }) => link === chip.link);
    if (known && known.title === chip.title && known.icon === chip.icon && known.hint === chip.hint) return;
    linkChips.update((all) => [...all.filter(({ link }) => link !== chip.link), chip]);
  };
  const linkChipOf = (chip: Chip, text: string) => {
    if (chip.kind !== "session") return undefined;
    const link = text.slice(chip.start, chip.end);
    return untracked(linkChips).find((known) => known.link === link);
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
      changeHeard = false;
      if (edit() === "changes" && !changeHeard) {
        waitFor("change", CHANGE_WAIT_MS);
        return;
      }
    }
  };

  const hearChange = () => {
    changeHeard = true;
    if (waiting === "settle") waitFor("settle", 0);
    if (waiting !== "change") return;
    const wait = waitTimer;
    void Promise.resolve().then(() => { if (waiting === "change" && waitTimer === wait) runEdits(); });
  };

  const edit = (action: Edit) => {
    const at = generation;
    edits.push(() => (at === generation ? action() : "done"));
    if (waiting === null) runEdits();
  };

  const notifyAttachments = () => props.onAttachmentsChange?.(untracked(pool));

  const hasInput = () => input !== undefined && input !== null && untracked(() => props.inputShown) !== false;
  const insertionRange = () => {
    if (hasInput()) return selection;
    const end = untracked(draft).length;
    return { start: end, end };
  };

  const writeWithoutInput = (text: string, over: { from: number; to: number }, selected?: { start: number; end: number }) => {
    const before = untracked(draft);
    const next = before.slice(0, over.from) + text + before.slice(over.to);
    const end = over.from + text.length;
    draft.set(next);
    moveSelection(selected ?? { start: end, end });
    decorate(next, null);
    props.onDraftChange?.(next, mentionEntries());
    hearChange();
  };

  const write = (text: string, { over, before = untracked(draft), pasted, focus, select: selected }: EditorWrite = {}) => {
    if (!input || !hasInput()) {
      const { start, end } = insertionRange();
      writeWithoutInput(text, over ?? { from: start, to: end }, selected);
      return;
    }
    if (focus) input.focus();
    programmatic = true;
    if (pasted !== undefined) pastedText = pasted;
    const { from, to } = over ?? { from: selection.start, to: selection.end };
    const end = from + text.length;
    written = { text: before.slice(0, from) + text + before.slice(to), selection: selected ?? { start: end, end } };
    if (over) input.setSelection(over.from, over.to);
    input.insertText(text);
    if (selected) input.setSelection(selected.start, selected.end);
  };
  let firstTyped: string | null = null;
  const typeFirst = (text: string, removed: string, focus: boolean, waits = false) => edit(() => {
    const told = untracked(draft);
    const before = firstTyped ?? told;
    const kept = told.startsWith(before) ? told : before;
    const from = before.endsWith(removed) ? before.length - removed.length : before.length;
    firstTyped = before.slice(0, from) + text;
    if (waits && hasInput()) input?.setSelection(FIELD_END, FIELD_END);
    if (!text && !removed) return "done";
    const end = firstTyped.length + kept.length - before.length;
    write(text, { over: { from, to: before.length }, before: kept, focus, select: { start: end, end } });
    if (hasInput()) input?.setSelection(FIELD_END, FIELD_END);
    return "changes";
  });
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
    if (session) showLinkChip({ link: sessionLink(session.id), title: session.title });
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
    selection: insertionRange,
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
    showLinkChip,
  });
  cleanup(cancelEdits);

  return {
    edit, files, canSend, chipPointer, draft, mentionEntries, cited, history, restoreMentions, completedMentions, notifyAttachments,
    pool, notice, trigger, moveSelection, decorate, expanded, shell, caretEdge, activeFocus, composing, externalTrigger,
    suggestionPlacement, insertAtCaret, typeFirst, write, dismissed, suggestions, highlighted, applyCompletion, pick, hasContent, dragging,
    visible, focused, open, mentions, showLinkChip, editorHeight, cancelEdits, suggestionHeight, largeText, tokenMeasure,
    decorations, textHeight, dismissedMentions, waitFor, hearChange, updateTrigger, caretStale, caret, localCaret, inputOrigin, inputWidth, report,
    get attachmentDraftGeneration() { return attachmentDraftGeneration; },
    set attachmentDraftGeneration(value: typeof attachmentDraftGeneration) { attachmentDraftGeneration = value; },
    get input() { return input; },
    set input(value: typeof input) { input = value; },
    get selection() { return selection; },
    set selection(value: typeof selection) { selection = value; },
    get suggestionScroll() { return suggestionScroll; },
    set suggestionScroll(value: typeof suggestionScroll) { suggestionScroll = value; },
    forgetFirstTyped() { firstTyped = null; },
    get lastTypingEnd() { return lastTypingEnd; },
    set lastTypingEnd(value: typeof lastTypingEnd) { lastTypingEnd = value; },
    get programmatic() { return programmatic; },
    set programmatic(value: typeof programmatic) { programmatic = value; },
    get pastedText() { return pastedText; },
    set pastedText(value: typeof pastedText) { pastedText = value; },
    settleWritten(value: string) {
      if (written?.text === value) moveSelection(written.selection);
      written = null;
    },
    get pendingMention() { return pendingMention; },
    set pendingMention(value: typeof pendingMention) { pendingMention = value; },
    get waiting() { return waiting; },
    set waiting(value: typeof waiting) { waiting = value; },
    get caretPending() { return caretPending; },
    get caretStays() { return caretStays; },
    set caretPending(value: typeof caretPending) { caretPending = value; },
    set caretStays(value: typeof caretStays) { caretStays = value; },
    set caretBefore(value: typeof caretBefore) { caretBefore = value; },
  };
}

export type ComposerEditing = ReturnType<typeof createComposerEditing>;
