import { colorScheme, computed, effect, keymap, Overlay, Picker, platform, signal, Text, untracked, View } from "nsh";
import type { Bounds, InputRef, KeyEvent, PasteEvent } from "nsh";
import { Input } from "nsh/base";
import type { DecorationHoverEvent, DecorationPressEvent, InputDecoration } from "nsh/base";
import { ComposerLanguage, FileDropZone } from "openchamber-native";
import type { Chip } from "openchamber-native";

import { reportFocus } from "../../host/focus";
import { Icon } from "../icon";
import type { IconName } from "../icon";
import { assignFilenames, citationOf, citationsIn, isImage, mimeTypeOf } from "./attachments";
import type { Attachment, IncomingFile } from "./attachments";
import { chipKey, chipLabel, decorationsFor } from "./decorations";
import { DraftHistory } from "./history";
import { isLargePaste } from "./largePaste";
import { sessionLink, suggestionsFor } from "./suggestions";
import type { CommandEntry, NamedEntry, SessionEntry, Suggestion } from "./suggestions";
import { resolveTrigger } from "./triggers";
import type { Trigger } from "./triggers";

export const COMPOSER_LINE_HEIGHT = 21;
export const COMPOSER_FONT_SIZE = 14;
export const COMPOSER_MAX_LINES = 8;
const COMMIT_WAIT_MS = 300;
const COMMIT_SETTLE_MS = 50;
const CHANGE_WAIT_MS = 150;
const CHIP_TIP_DELAY_MS = 500;
const MAX_INLINE_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const AUTO_CORRECT = platform.os === "windows" || platform.os === "ios" || platform.os === "android";

export type ComposerMessage = { text: string; attachments: Attachment[] };

export type Dictation = {
  active: () => boolean;
  start: (insert: (text: string) => void) => void;
  stop: () => void;
};

export type ComposerApi = {
  focus: () => void;
  redirectKey: (event: KeyEvent) => boolean;
  insertText: (text: string) => void;
  setText: (text: string) => void;
  setDraft: (message: ComposerMessage) => void;
  setNotice: (text: string | null) => void;
  resetDraft: () => void;
  text: () => string;
  attachments: () => Attachment[];
};

export type ComposerProps = {
  placeholder?: string;
  files?: readonly string[];
  commands?: readonly CommandEntry[];
  skills?: readonly NamedEntry[];
  snippets?: readonly NamedEntry[];
  agents?: readonly NamedEntry[];
  sessions?: readonly SessionEntry[];
  history?: readonly string[];
  onExpandedChange?: (expanded: boolean) => void;
  onDecorations?: (decorations: InputDecoration[]) => void;
  enterToSend?: boolean;
  sendDisabled?: boolean;
  textOnly?: boolean;
  autoFocus?: boolean;
  initialText?: string;
  dictation?: Dictation;
  missingAttachments?: readonly string[];
  onOpenAttachment?: (attachment: Attachment) => void;
  onSend?: (message: ComposerMessage) => void;
  onDraftChange?: (text: string) => void;
  onAttachmentsChange?: (attachments: Attachment[]) => void;
  onCompositionChange?: (composing: string | null) => void;
  onReady?: (api: ComposerApi) => void;
  testID?: string;
};

type PasteOffer = { from: number; to: number; text: string; expected: string };

type PendingPaste = { text: string; before: string; at: number };

type Edit = () => "changes" | "done";

type Waiting = "composition" | "settle" | "change" | null;

function commonPrefix(a: string, b: string): number {
  const end = Math.min(a.length, b.length);
  let index = 0;
  while (index < end && a.charCodeAt(index) === b.charCodeAt(index)) index += 1;
  return index;
}

const RAISED =
  "inset-ring-[0.5px] inset-ring-black/14 shadow-[0_1px_2px_-0.5px_rgba(0,0,0,0.06),0_4px_10px_-2px_rgba(0,0,0,0.07)] dark:inset-ring-white/8 dark:shadow-[0_0_0_0.5px_rgba(0,0,0,0.55),0_2px_4px_0_rgba(0,0,0,0.25)]";
const DRAG_RING = "inset-ring-2 inset-ring-primary";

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
  const pool = signal<Attachment[]>([]);
  const textHeight = signal(COMPOSER_LINE_HEIGHT);
  const caret = signal<Bounds | null>(null);
  const trigger = signal<Trigger | null>(null);
  const highlighted = signal(0);
  const dismissed = signal(false);
  const focused = signal(false);
  const composing = signal(false);
  const offer = signal<PasteOffer | null>(null);
  const notice = signal<string | null>(null);
  const dragging = signal(false);
  const expanded = signal(false);
  const mentions = signal<string[]>([]);
  const dismissedMentions = signal<string[]>([]);
  const chipTip = signal<{ anchor: Bounds; text: string } | null>(null);
  let chips: Chip[] = [];
  let chipTipTimer: ReturnType<typeof setTimeout> | undefined;
  const sessionLinks = signal<{ link: string; title: string }[]>([]);
  const decorations = signal<InputDecoration[]>([]);
  const history = new DraftHistory(props.history ?? []);
  let plainPrefix = "";
  let programmatic = false;
  let selection = { start: draft().length, end: draft().length };
  const report = reportFocus("textarea", { value: () => untracked(draft), selection: () => selection, node: () => input });
  let nextId = 1;
  let generation = 0;
  let edits: Edit[] = [];
  let waiting: Waiting = null;
  let waitTimer: ReturnType<typeof setTimeout> | undefined;
  let pendingPaste: PendingPaste | null = null;

  const suggestions = () => {
    const current = trigger();
    if (!current || dismissed() || composing()) return [];
    return suggestionsFor(current, {
      files: props.files ?? [],
      commands: props.commands ?? [],
      skills: props.skills ?? [],
      snippets: props.snippets ?? [],
      agents: props.agents ?? [],
      sessions: props.sessions ?? [],
    });
  };
  const open = () => focused() && suggestions().length > 0;
  const cited = () => citationsIn(draft(), pool());
  const canSend = () => !props.sendDisabled && (draft().trim().length > 0 || cited().length > 0);
  const editorHeight = () =>
    Math.min(Math.max(textHeight(), COMPOSER_LINE_HEIGHT), COMPOSER_LINE_HEIGHT * COMPOSER_MAX_LINES);

  const decorate = (text: string, typingEnd: number | null) => {
    const scanFrom = text.startsWith(plainPrefix) ? Math.max(0, plainPrefix.length - 1) : 0;
    if (!/[@`\[*_!#>~$¥￥＄+/-]|[0-9][.)]/.test(text.slice(scanFrom))) {
      plainPrefix = text;
      chips = [];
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
      commands: (props.commands ?? []).map((c) => c.name.toLowerCase()),
      skills: (props.skills ?? []).map((s) => s.name.toLowerCase()),
      snippets: (props.snippets ?? []).map((s) => s.name.toLowerCase()),
      attachments: untracked(pool).map((a) => a.filename),
      missing: [...(props.missingAttachments ?? [])],
      sessions: untracked(sessionLinks),
      typingEnd: typingEnd ?? undefined,
    });
    chips = reading.chips;
    const list = decorationsFor(reading, text, {
      fontSize: COMPOSER_FONT_SIZE,
      light: colorScheme() === "light",
      pressable: (chip) => chip.kind === "attachment" && props.onOpenAttachment !== undefined,
    });
    decorations.set(list);
    props.onDecorations?.(list);
  };

  effect(() => {
    mentions();
    pool();
    sessionLinks();
    decorate(untracked(draft), null);
  });

  const updateTrigger = () => {
    if (selection.start !== selection.end) {
      trigger.set(null);
      return;
    }
    const next = resolveTrigger(untracked(draft), selection.end);
    const previous = untracked(trigger);
    if (!next || !previous || next.kind !== previous.kind || next.start !== previous.start || next.query !== previous.query) {
      highlighted.set(0);
    }
    trigger.set(next);
  };

  const chipOf = (key: string | null) => chips.find((_, index) => chipKey(index) === key);

  const isMention = (chip: Chip) => chip.kind === "agent" || chip.kind === "file" || chip.kind === "folder";

  const hideChipTip = () => {
    clearTimeout(chipTipTimer);
    chipTip.set(null);
  };

  const chipTitle = (chip: Chip) => {
    const text = untracked(draft);
    const label = chipLabel(chip, text);
    if (chip.kind === "missing") {
      return `${label}\nNot attached: the file was lost when the app reloaded. Attach it again or delete this chip.`;
    }
    if (chip.kind === "attachment" || chip.kind === "session") return label;
    const named = text.slice(chip.start, chip.end);
    return isMention(chip) ? `${named}\nDouble-click to edit as text` : named;
  };

  const onChipHover = ({ key, pageBounds }: DecorationHoverEvent) => {
    hideChipTip();
    const chip = chipOf(key);
    if (!chip || !pageBounds) return;
    chipTipTimer = setTimeout(() => chipTip.set({ anchor: pageBounds, text: chipTitle(chip) }), CHIP_TIP_DELAY_MS);
  };

  const onChipPress = ({ key, clicks }: DecorationPressEvent) => {
    hideChipTip();
    const chip = chipOf(key);
    if (!chip) return;
    const text = untracked(draft);
    if (clicks === 1 && chip.kind === "attachment") {
      const name = chipLabel(chip, text).toLowerCase();
      const attachment = untracked(pool).find((a) => a.filename.trim().toLowerCase() === name);
      if (attachment) props.onOpenAttachment?.(attachment);
    }
    if (clicks === 2 && isMention(chip)) {
      const named = text.slice(chip.start + 1, chip.end);
      const name = chip.kind === "agent" ? named.toLowerCase() : named;
      dismissedMentions.update((all) => [...all, name]);
      decorate(text, null);
      input?.setSelection(chip.end);
    }
  };

  const waitFor = (state: Exclude<Waiting, null>, ms: number) => {
    clearTimeout(waitTimer);
    waiting = state;
    waitTimer = setTimeout(() => {
      if (state === "composition") composing.set(false);
      runEdits();
    }, ms);
  };

  const cancelEdits = () => {
    generation += 1;
    edits = [];
    waiting = null;
    clearTimeout(waitTimer);
    pendingPaste = null;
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

  const pick = (item: Suggestion | undefined) => {
    if (!item) return;
    edit(() => {
      const current = untracked(trigger);
      if (!current) return "done";
      if (item.confirms) dismissedMentions.update((all) => all.filter((name) => name !== item.confirms));
      if (item.confirms && !untracked(mentions).includes(item.confirms)) {
        mentions.update((all) => [...all, item.confirms!]);
      }
      const session = item.session;
      if (session) sessionLinks.update((all) => [...all, { link: sessionLink(session.id), title: session.title }]);
      programmatic = true;
      input?.setSelection(current.start, current.end);
      input?.insertText(`${item.insert} `);
      return "changes";
    });
  };

  const attach = (incoming: IncomingFile[], source: Attachment["source"] = "paste") => {
    const accepted = incoming.filter((file) => file.size <= MAX_INLINE_ATTACHMENT_BYTES);
    if (accepted.length < incoming.length) {
      const refused = incoming.find((file) => file.size > MAX_INLINE_ATTACHMENT_BYTES);
      if (refused) notice.set(`${refused.name} is too large to attach`);
    }
    if (accepted.length === 0) return;
    edit(() => {
      const names = assignFilenames(
        accepted,
        untracked(pool).map((a) => a.filename),
      );
      const added = accepted.map((file, index) => ({
        id: nextId++,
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

  const pickFiles = async () => {
    const picked = await Picker.pickFiles({ multiple: true, maxSize: MAX_ATTACHMENT_BYTES }).catch(() => []);
    const tooLarge = picked.filter((file) => file.status === "tooLarge");
    if (tooLarge.length > 0) notice.set(`${tooLarge[0].name} is too large to attach`);
    attach(
      picked
        .filter((file) => file.status === "read")
        .map((file) => ({ name: file.name, mimeType: file.type, size: file.size, file: file.file ?? undefined })),
      "pick",
    );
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
        pendingPaste = null;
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
    if (files.length > 0) {
      attach(files);
      return;
    }
    if (event.uris.length > 0) {
      notice.set("Copied file paths are not read by this platform; use Add attachment");
      return;
    }
    if (event.tooLarge.length > 0 || !event.text) return;
    const text = event.text;
    edit(() => {
      pendingPaste = isLargePaste(text) ? { text, before: untracked(draft), at: selection.start } : null;
      programmatic = true;
      input?.insertText(text);
      return "changes";
    });
  };

  const offerFor = (paste: PendingPaste, value: string): PasteOffer | null => {
    const fits = (from: number) => value.slice(from, from + paste.text.length) === paste.text;
    const restores = (from: number) =>
      value.length === paste.before.length + paste.text.length &&
      value.slice(0, from) + value.slice(from + paste.text.length) === paste.before;
    const candidates = [paste.at, commonPrefix(paste.before, value)].filter(fits);
    const from = candidates.find(restores) ?? candidates[0];
    return from === undefined ? null : { from, to: from + paste.text.length, text: paste.text, expected: value };
  };

  const acceptOffer = () => {
    const current = untracked(offer);
    offer.set(null);
    if (!current) return;
    edit(() => {
      if (untracked(draft).slice(current.from, current.to) !== current.text) return "done";
      const [filename] = assignFilenames(
        [{ name: "pasted-text.txt" }],
        untracked(pool).map((a) => a.filename),
      );
      pool.update((all) => [
        ...all,
        { id: nextId++, filename, mimeType: "text/plain", size: current.text.length, source: "large-paste", text: current.text },
      ]);
      notifyAttachments();
      input?.focus();
      programmatic = true;
      input?.setSelection(current.from, current.to);
      input?.insertText(citationOf(filename));
      notice.set(`${current.text.split("\n").length} lines attached as ${filename}`);
      return "changes";
    });
  };

  const send = () =>
    edit(() => {
      sendNow();
      return "done";
    });

  const sendNow = () => {
    if (!untracked(canSend)) return;
    const message = { text: untracked(draft), attachments: untracked(cited) };
    history.sent(message);
    draft.set("");
    input?.commitComposition();
    pool.set([]);
    offer.set(null);
    notice.set(null);
    trigger.set(null);
    selection = { start: 0, end: 0 };
    decorate("", null);
    if (untracked(expanded)) setExpanded(false);
    props.onSend?.(message);
  };

  const setExpanded = (next: boolean) => {
    expanded.set(next);
    props.onExpandedChange?.(next);
    input?.focus();
  };

  const recall = (step: -1 | 1) => {
    const recalled = history.step(step, { text: untracked(draft), attachments: untracked(pool) });
    if (!recalled) return;
    const { text, attachments } = recalled;
    draft.set(text);
    pool.set(attachments);
    notifyAttachments();
    selection = { start: text.length, end: text.length };
    input?.setSelection(text.length);
    decorate(text, null);
    props.onDraftChange?.(text);
  };

  const canRecall = computed(() => focused() && !open() && !composing() && history.canStep(draft()));

  effect(() => {
    if (!canRecall()) return;
    return keymap.bind({ up: () => recall(-1), down: () => recall(1) }, { when: "always" });
  });

  effect(() => {
    if (!focused()) return;
    return keymap.bind("mod+shift+e", () => setExpanded(!untracked(expanded)), { when: "always" });
  });

  effect(() => {
    if (!expanded() || open()) return;
    return keymap.bind("escape", () => setExpanded(false), { when: "always" });
  });

  const highlightedItem = () => {
    const items = untracked(suggestions);
    return items[Math.min(untracked(highlighted), items.length - 1)];
  };

  const moveHighlight = (delta: number) => {
    const count = untracked(suggestions).length;
    if (count > 0) highlighted.set((untracked(highlighted) + delta + count) % count);
  };

  effect(() => {
    if (!open()) return;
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
    if (!focused()) return;
    return keymap.bind("mod+enter", () => send(), { when: "always" });
  });

  props.onReady?.({
    focus: () => input?.focus(),
    redirectKey: (event) => {
      const { control, alt, platform: command } = event.modifiers;
      if (untracked(focused) || control || alt || command || [...event.key].length !== 1) return false;
      input?.focus();
      insertAtCaret(event.key);
      return true;
    },
    insertText: insertAtCaret,
    setText: (text) => {
      draft.set(text);
      decorate(text, null);
    },
    setDraft: (message) => {
      cancelEdits();
      for (const attachment of message.attachments) nextId = Math.max(nextId, attachment.id + 1);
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
      cancelEdits();
      history.clear();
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
  });

  const dictation = props.dictation;

  return (
    <FileDropZone
      testID={props.testID ?? "composer"}
      class={`w-full max-w-[720px] self-center ${expanded() ? "flex-1" : ""}`}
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
      <If when={open() ? caret() : null}>
        {(anchor) => (
          <Overlay anchor={anchor()} placement="top" align="start" offset={6}>
            <View
              testID="suggestions"
              role="listbox"
              class="w-[360px] gap-0.5 rounded-[10px] bg-popover p-1 shadow-[0_8px_24px_rgba(0,0,0,0.12)] border border-border"
            >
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
            </View>
          </Overlay>
        )}
      </If>
      <If when={chipTip()}>
        {(tip) => (
          <Overlay anchor={tip().anchor} placement="top" align="center" offset={4}>
            <View
              testID="chip-tip"
              class="pointer-events-none max-w-[320px] rounded-xl border border-oc-edge bg-oc-glass-tooltip px-3 py-1.5"
            >
              <Text class="text-[12.5px] leading-[18px] text-surface-elevated-foreground">{tip().text}</Text>
            </View>
          </Overlay>
        )}
      </If>
      <View
        testID="composer-box"
        accessibilityState={{ expanded: expanded() }}
        class={`rounded-[12px] bg-oc-composer-background ${dragging() ? DRAG_RING : RAISED} ${expanded() ? "flex-1" : ""}`}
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
        <View testID="chat-input" class={`pt-4 pb-[15px] pl-[13px] ${expanded() ? "flex-1" : ""}`}>
          <Input
            ref={(ref) => (input = ref)}
            testID="composer-input"
            multiline
            value={draft()}
            decorations={decorations()}
            placeholder={props.placeholder ?? "Plan, build, or ask. @ to mention, $ for skills, / for commands"}
            accessibilityLabel={props.placeholder ?? "Plan, build, or ask. @ to mention, $ for skills, / for commands"}
            autoFocus={props.autoFocus}
            autoCorrect={AUTO_CORRECT}
            autoCapitalize="none"
            submitBehavior={props.enterToSend === false || expanded() ? "newline" : "submit"}
            returnKeyType="send"
            pasteBehavior="report"
            pasteMaxSize={MAX_ATTACHMENT_BYTES}
            scrollbar={textHeight() > editorHeight()}
            onDecorationPress={onChipPress}
            onDecorationHover={onChipHover}
            onChange={({ value }) => {
              hideChipTip();
              if (value === "") dismissedMentions.set([]);
              const inserted = value.length > untracked(draft).length;
              draft.set(value);
              history.edited(value);
              decorate(value, inserted && !programmatic ? selection.end : null);
              programmatic = false;
              props.onDraftChange?.(value);
              if (waiting === "settle" || waiting === "change") waitFor(waiting, 0);
              dismissed.set(false);
              const paste = pendingPaste;
              pendingPaste = null;
              const pending = paste ? offerFor(paste, value) : untracked(offer);
              offer.set(pending && pending.expected === value ? pending : null);
              updateTrigger();
            }}
            onSelectionChange={(range) => {
              selection = range;
              updateTrigger();
            }}
            onCaretMove={(event) => caret.set(event.pageBounds)}
            onCompositionChange={(event) => {
              composing.set(event.composing);
              props.onCompositionChange?.(event.composing ? event.text : null);
              if (!event.composing && waiting === "composition") waitFor("settle", COMMIT_SETTLE_MS);
            }}
            onContentSizeChange={({ size }) => textHeight.set(Math.ceil(size.height))}
            onFocus={() => {
              focused.set(true);
              report.onFocus();
            }}
            onBlur={() => {
              focused.set(false);
              report.onBlur();
            }}
            onSubmit={() => send()}
            onPaste={onPaste}
            class="pr-3 text-[14px] leading-[21px] text-surface-foreground placeholder:text-surface-muted-foreground/60 caret-surface-foreground"
            style={expanded() ? { flexGrow: 1 } : { height: editorHeight() }}
          />
        </View>
        <If when={!props.textOnly && offer()}>
          <View testID="paste-offer" class="flex-row items-center gap-2 px-3 pb-1">
            <Text class="text-[12.5px] leading-[18px] text-surface-muted-foreground">Large paste</Text>
            <View
              testID="paste-attach"
              role="button"
              onPress={acceptOffer}
              class="h-7 justify-center rounded-full px-3.5 hover:bg-interactive-hover"
            >
              <Text class="text-[13px] font-medium text-surface-foreground">Attach as file</Text>
            </View>
            <View
              testID="paste-inline"
              role="button"
              onPress={() => offer.set(null)}
              class="h-7 justify-center rounded-full px-3.5 hover:bg-interactive-hover"
            >
              <Text class="text-[13px] font-medium text-surface-foreground">Keep in text</Text>
            </View>
          </View>
        </If>
        <If when={notice()}>
          {(text) => (
            <Text testID="composer-notice" class="px-3 pb-1 text-[12px] leading-[17px] text-surface-muted-foreground">
              {text()}
            </Text>
          )}
        </If>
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
            onPress={send}
            class={`ml-0.5 size-7 items-center justify-center rounded-full ${canSend() ? "bg-surface-foreground" : "bg-oc-action-disc-idle"}`}
          >
            <Icon name="arrow-up" class={canSend() ? TINT.background : TINT.muted} />
          </View>
        </View>
      </View>
    </FileDropZone>
  );
}
