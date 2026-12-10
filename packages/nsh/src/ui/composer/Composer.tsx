import { effect, Image, keymap, Overlay, Picker, platform, signal, Text, untracked, View } from "nsh";
import type { Bounds, InputRef, KeyEvent, PasteEvent } from "nsh";
import { Input } from "nsh/base";

import addCircleIcon from "../icons/add-circle.svg";
import arrowUpIcon from "../icons/arrow-up.svg";
import closeIcon from "../icons/close.svg";
import fileIcon from "../icons/file-text.svg";
import folderIcon from "../icons/folder.svg";
import imageIcon from "../icons/image.svg";
import micIcon from "../icons/mic.svg";
import commandIcon from "../icons/slash-commands-2.svg";
import {
  assignFilenames,
  basename,
  citationOf,
  citationsIn,
  isImage,
  mimeTypeOf,
  pathOfFileUri,
} from "./attachments";
import type { Attachment, IncomingFile } from "./attachments";
import { isLargePaste } from "./largePaste";
import { suggestionsFor } from "./suggestions";
import type { CommandEntry, Suggestion } from "./suggestions";
import { resolveTrigger } from "./triggers";
import type { Trigger } from "./triggers";

export const COMPOSER_LINE_HEIGHT = 21;
export const COMPOSER_MAX_LINES = 8;
const COMMIT_WAIT_MS = 300;
const COMMIT_SETTLE_MS = 50;
const CHANGE_WAIT_MS = 150;
const PICK_MAX_BYTES = 50 * 1024 * 1024;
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
  text: () => string;
};

export type ComposerProps = {
  placeholder?: string;
  files?: readonly string[];
  commands?: readonly CommandEntry[];
  enterToSend?: boolean;
  autoFocus?: boolean;
  initialText?: string;
  dictation?: Dictation;
  onSend?: (message: ComposerMessage) => void;
  onDraftChange?: (text: string) => void;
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

const ICON = { width: 16, height: 16 };

const RAISED =
  "inset-ring-[0.5px] inset-ring-black/14 shadow-[0_1px_2px_-0.5px_rgba(0,0,0,0.06),0_4px_10px_-2px_rgba(0,0,0,0.07)] dark:inset-ring-white/8 dark:shadow-[0_0_0_0.5px_rgba(0,0,0,0.55),0_2px_4px_0_rgba(0,0,0,0.25)]";
const DRAG_RING = "inset-ring-2 inset-ring-primary";

function Icon(props: { source: typeof addCircleIcon; tint: "muted" | "foreground" | "background" }) {
  const tint = {
    muted: "tint-surface-muted-foreground",
    foreground: "tint-surface-foreground",
    background: "tint-surface-background",
  }[props.tint];
  return <Image src={props.source} class={tint} style={ICON} />;
}

function FooterButton(props: { label: string; testID: string; icon: typeof addCircleIcon; onPress: () => void; on?: boolean }) {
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
      <Icon source={props.icon} tint={props.on ? "foreground" : "muted"} />
    </View>
  );
}

function SuggestionRow(props: { item: Suggestion; selected: boolean; onPick: () => void; onHover: () => void }) {
  const icon = { file: fileIcon, folder: folderIcon, command: commandIcon }[props.item.kind];
  return (
    <View
      testID={`suggestion-${props.item.key}`}
      role="option"
      accessibilityState={{ selected: props.selected }}
      onPress={props.onPick}
      onMouseEnter={props.onHover}
      class={`h-8 flex-row items-center gap-2 rounded-[6px] px-2 ${props.selected ? "bg-interactive-selection" : ""}`}
    >
      <Icon source={icon} tint="muted" />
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
  let selection = { start: draft().length, end: draft().length };
  let nextId = 1;
  let edits: Edit[] = [];
  let waiting: Waiting = null;
  let waitTimer: ReturnType<typeof setTimeout> | undefined;
  let pendingPaste: PendingPaste | null = null;

  const suggestions = () => {
    const current = trigger();
    if (!current || dismissed() || composing()) return [];
    return suggestionsFor(current, { files: props.files ?? [], commands: props.commands ?? [] });
  };
  const open = () => focused() && suggestions().length > 0;
  const cited = () => citationsIn(draft(), pool());
  const canSend = () => draft().trim().length > 0 || cited().length > 0;
  const editorHeight = () =>
    Math.min(Math.max(textHeight(), COMPOSER_LINE_HEIGHT), COMPOSER_LINE_HEIGHT * COMPOSER_MAX_LINES);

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

  const waitFor = (state: Exclude<Waiting, null>, ms: number) => {
    clearTimeout(waitTimer);
    waiting = state;
    waitTimer = setTimeout(() => {
      if (state === "composition") composing.set(false);
      runEdits();
    }, ms);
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
    edits.push(action);
    if (waiting === null) runEdits();
  };

  const insertAtCaret = (text: string) =>
    edit(() => {
      input?.insertText(text);
      return "changes";
    });

  const pick = (item: Suggestion | undefined) => {
    if (!item) return;
    edit(() => {
      const current = untracked(trigger);
      if (!current) return "done";
      input?.setSelection(current.start, current.end);
      input?.insertText(`${item.insert} `);
      return "changes";
    });
  };

  const attach = (incoming: IncomingFile[]) => {
    if (incoming.length === 0) return;
    edit(() => {
      const names = assignFilenames(
        incoming,
        untracked(pool).map((a) => a.filename),
      );
      const added = incoming.map((file, index) => ({
        id: nextId++,
        filename: names[index],
        mimeType: file.mimeType,
        size: file.size,
        source: "paste" as const,
        uri: file.uri,
        file: file.file,
        text: file.text,
      }));
      pool.update((current) => [...current, ...added]);
      const before = untracked(draft).slice(0, selection.start);
      const lead = before.length > 0 && !/\s$/.test(before) ? " " : "";
      input?.focus();
      input?.insertText(`${lead}${added.map((a) => citationOf(a.filename)).join(" ")} `);
      return "changes";
    });
  };

  const pickFiles = async () => {
    const picked = await Picker.pickFiles({ multiple: true, maxSize: PICK_MAX_BYTES }).catch(() => []);
    const tooLarge = picked.filter((file) => file.status === "tooLarge");
    if (tooLarge.length > 0) notice.set(`${tooLarge[0].name} is too large to attach`);
    attach(
      picked
        .filter((file) => file.status === "read")
        .map((file) => ({ name: file.name, mimeType: file.type, size: file.size, file: file.file ?? undefined })),
    );
  };

  const removeAttachment = (attachment: Attachment) =>
    edit(() => {
      pool.update((current) => current.filter((a) => a.id !== attachment.id));
      const text = untracked(draft);
      const citation = citationOf(attachment.filename);
      const at = text.indexOf(citation);
      if (at === -1) return "done";
      const end = text.charCodeAt(at + citation.length) === 32 ? at + citation.length + 1 : at + citation.length;
      input?.setSelection(at, end);
      input?.insertText("");
      return "changes";
    });

  const onPaste = (event: PasteEvent) => {
    notice.set(event.tooLarge.length > 0 ? `${event.tooLarge[0].name} is too large to attach` : null);
    const files: IncomingFile[] = [
      ...event.files.map((file) => ({
        name: file.name || "image.png",
        mimeType: file.type || mimeTypeOf(file.name),
        size: file.size,
        file,
      })),
      ...event.uris.map((uri) => {
        const path = pathOfFileUri(uri);
        const name = basename(path);
        return { name, mimeType: mimeTypeOf(name), size: 0, uri };
      }),
    ];
    if (files.length > 0) {
      attach(files);
      return;
    }
    if (event.tooLarge.length > 0 || !event.text) return;
    const text = event.text;
    edit(() => {
      pendingPaste = isLargePaste(text) ? { text, before: untracked(draft), at: selection.start } : null;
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
      input?.focus();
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
    draft.set("");
    input?.commitComposition();
    pool.set([]);
    offer.set(null);
    notice.set(null);
    trigger.set(null);
    selection = { start: 0, end: 0 };
    props.onSend?.(message);
  };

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
    setText: (text) => draft.set(text),
    text: () => untracked(draft),
  });

  const dictation = props.dictation;

  return (
    <View testID={props.testID ?? "composer"} class="w-full max-w-[720px] self-center">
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
      <View
        testID="composer-box"
        class={`rounded-[12px] bg-composer-bg ${dragging() ? DRAG_RING : RAISED}`}
        onFileDragEnter={() => dragging.set(true)}
        onFileDragLeave={() => dragging.set(false)}
        onFileDrop={(event) => {
          dragging.set(false);
          attach(
            event.uris.map((uri, index) => {
              const path = pathOfFileUri(uri);
              const name = basename(path);
              const read = event.files[index];
              return {
                name,
                mimeType: event.mimeTypes[index] || mimeTypeOf(name),
                size: read?.size ?? 0,
                uri,
                file: read?.file ?? undefined,
              };
            }),
          );
        }}
      >
        <If when={cited().length > 0}>
          <View testID="attachments" class="flex-row flex-wrap gap-1.5 px-3 pt-3">
            <Each of={cited()} key={(a) => a.id}>
              {(attachment) => (
                <View
                  testID={`attachment-${attachment().filename}`}
                  class="h-7 flex-row items-center gap-1.5 rounded-[7px] bg-muted pl-2 pr-1"
                >
                  <Icon source={isImage(attachment()) ? imageIcon : fileIcon} tint="muted" />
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
                    <Icon source={closeIcon} tint="muted" />
                  </View>
                </View>
              )}
            </Each>
          </View>
        </If>
        <View testID="chat-input" class="pt-4 pb-[15px] pl-[13px]">
          <Input
            ref={(ref) => (input = ref)}
            testID="composer-input"
            multiline
            value={draft()}
            placeholder={props.placeholder ?? "Plan, build, or ask. @ to mention, $ for skills, / for commands"}
            accessibilityLabel={props.placeholder ?? "Plan, build, or ask. @ to mention, $ for skills, / for commands"}
            autoFocus={props.autoFocus}
            autoCorrect={AUTO_CORRECT}
            autoCapitalize="none"
            submitBehavior={props.enterToSend === false ? "newline" : "submit"}
            returnKeyType="send"
            pasteBehavior="report"
            pasteMaxSize={PICK_MAX_BYTES}
            scrollbar={textHeight() > editorHeight()}
            onChange={({ value }) => {
              draft.set(value);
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
            onFocus={() => focused.set(true)}
            onBlur={() => focused.set(false)}
            onSubmit={() => send()}
            onPaste={onPaste}
            class="pr-3 text-[14px] leading-[21px] text-surface-foreground placeholder:text-surface-muted-foreground/60 caret-surface-foreground"
            style={{ height: editorHeight() }}
          />
        </View>
        <If when={offer()}>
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
          <FooterButton testID="attach" label="Add attachment" icon={addCircleIcon} onPress={() => void pickFiles()} />
          <View class="flex-1" />
          {dictation ? (
            <FooterButton
              testID="dictation"
              label={dictation.active() ? "Stop dictation" : "Start dictation"}
              icon={micIcon}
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
            class={`ml-0.5 size-7 items-center justify-center rounded-full ${canSend() ? "bg-surface-foreground" : "bg-send-idle"}`}
          >
            <Icon source={arrowUpIcon} tint={canSend() ? "background" : "muted"} />
          </View>
        </View>
      </View>
    </View>
  );
}
