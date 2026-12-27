import { computed, effect, keymap, signal, untracked, View } from "nsh";
import type { InputRef } from "nsh";

import { useSnippetsStore } from "@/stores/useSnippetsStore";
import { useUIStore } from "@/stores/useUIStore";

import { select } from "../state/bind";
import { CommandAutocomplete } from "./command-autocomplete";
import { textChange } from "./composer/triggers";
import { FileMentionAutocomplete } from "./file-mention-autocomplete";
import { liveProps } from "./live-props";
import type { ScheduledTaskPromptData } from "./scheduled-task-editor-sources";
import { SnippetAutocomplete } from "./snippet-autocomplete";

type ListKind = "command" | "mention" | "snippet";
type OpenList = { kind: ListKind; query: string };
type ListKey = "ArrowUp" | "ArrowDown" | "Enter" | "Tab";
type ListHandle = { handleKeyDown: (key: string) => boolean | void; takesTab?: () => boolean };

const LIST_STYLE = { left: 0, top: "auto", bottom: "100%", marginBottom: 6, maxWidth: "100%" } as const;
const KEY_OPTIONS = { when: "always", forFocus: true, overFocused: true, repeat: true } as const;
const MODIFIERS = ["", "shift+", "ctrl+", "alt+", "cmd+"];
const CARET_SETTLE_MS = 50;
const NO_PROPS = {};

const loadSnippets = () => void useSnippetsStore.getState().loadSnippets();
export function promptListAt(value: string, caret: number, snippets: boolean): OpenList | null {
  if (value.startsWith("/") && !value.includes(" ")) {
    const newline = value.indexOf("\n");
    const end = newline === -1 ? value.length : newline;
    if (caret <= end) return { kind: "command", query: value.substring(1, end) };
  }
  const before = value.substring(0, caret);
  const queryAfter = (symbol: string) => {
    const at = before.lastIndexOf(symbol);
    if (at === -1 || (at > 0 && !/\s/.test(before[at - 1]))) return null;
    const query = before.substring(at + 1);
    return query.includes(" ") || query.includes("\n") ? null : query;
  };
  const snippet = snippets ? queryAfter("#") : null;
  if (snippet !== null) return { kind: "snippet", query: snippet };
  const mention = queryAfter("@");
  return mention === null ? null : { kind: "mention", query: mention };
}

export type PromptLists = ReturnType<typeof createPromptLists>;
export function createPromptLists(options: { value: () => string; setValue: (value: string) => void; data: () => ScheduledTaskPromptData | undefined; testID?: string }) {
  const open = signal<OpenList | null>(null);
  const list = signal<ListHandle | null>(null);
  const focused = signal(false);
  const composing = signal(false);
  const snippetsEnabled = select(useUIStore, (state) => state.snippetPickerEnabled);
  const snippets = select(useSnippetsStore, (state) => state.snippets);
  const kind = computed(() => open()?.kind ?? null);
  const query = () => open()?.query ?? "";
  let input: InputRef | undefined;
  let selection = { start: 0, end: 0 };
  let writtenCaret: number | null = null;
  let pressedList = false;
  let settling: ReturnType<typeof setTimeout> | undefined;

  const close = () => open.set(null);
  const sync = (value: string) => {
    const next = promptListAt(value, selection.start, untracked(snippetsEnabled));
    const current = untracked(open);
    if (next?.kind === current?.kind && next?.query === current?.query) return;
    open.set(next);
  };

  const change = (value: string) => {
    const edit = textChange(untracked(options.value), value, selection.start);
    const caret = writtenCaret ?? edit.from + edit.inserted;
    writtenCaret = null;
    selection = { start: caret, end: caret };
    options.setValue(value);
    sync(value);
    clearTimeout(settling);
    settling = setTimeout(() => { settling = undefined; }, CARET_SETTLE_MS);
  };
  const moveCaret = (range: { start: number; end: number }) => {
    selection = range;
    if (settling === undefined) return;
    clearTimeout(settling);
    settling = undefined;
    sync(untracked(options.value));
  };

  const write = (from: number, to: number, text: string) => {
    close();
    if (!input) return;
    input.focus();
    input.setSelection(from, to);
    selection = { start: from, end: to };
    writtenCaret = from + text.length;
    input.insertText(text);
  };
  const writeAt = (symbol: "@" | "#", name: string) => {
    const caret = selection.start;
    const at = untracked(options.value).substring(0, caret).lastIndexOf(symbol);
    write(at === -1 ? caret : at, caret, `${symbol}${name} `);
  };

  const send = (key: ListKey) => {
    if (untracked(list)?.handleKeyDown(key) === false && key === "Enter") input?.insertText("\n");
  };
  const passesTab = computed(() => kind() === "snippet" && list()?.takesTab?.() === false);
  effect(() => {
    if (kind() === null || !focused() || composing()) return;
    const table: Record<string, () => void> = {};
    for (const modifier of MODIFIERS) {
      table[`${modifier}up`] = () => send("ArrowUp");
      table[`${modifier}down`] = () => send("ArrowDown");
      table[`${modifier}enter`] = () => send("Enter");
    }
    return keymap.bind(table, KEY_OPTIONS);
  });
  effect(() => {
    if (kind() === null || !focused() || composing()) return;
    const tab = () => send("Tab");
    return keymap.bind({ tab, "shift+tab": tab }, { ...KEY_OPTIONS, passThrough: passesTab() });
  });

  const ref = (handle: ListHandle | null) => list.set(handle);
  const part = (name: string) => (options.testID ? `${options.testID}-${name}` : undefined);
  const popup = (shown: ListKind) => {
    switch (shown) {
      case "command":
        return (
          <CommandAutocomplete
            {...liveProps(() => options.data()?.commands() ?? NO_PROPS)}
            inline
            testID={part("commands")}
            ref={ref}
            searchQuery={query()}
            onCommandSelect={(command) => write(0, untracked(options.value).length, `/${command.name} `)}
            onClose={close}
            style={LIST_STYLE}
          />
        );
      case "mention":
        return (
          <FileMentionAutocomplete
            {...liveProps(() => options.data()?.mentions() ?? NO_PROPS)}
            testID={part("mentions")}
            ref={ref}
            searchQuery={query()}
            onFileSelect={(file) => writeAt("@", file.relativePath?.trim() || file.path || file.name)}
            onAgentSelect={(name) => writeAt("@", name)}
            onClose={close}
            style={LIST_STYLE}
          />
        );
      case "snippet":
        return (
          <SnippetAutocomplete
            testID={part("snippets")}
            ref={ref}
            searchQuery={query()}
            snippets={snippets()}
            loadSnippets={loadSnippets}
            openQuickCreate={useSnippetsStore.getState().openQuickCreate}
            onSnippetSelect={(_snippet, trigger) => writeAt("#", trigger)}
            onClose={close}
            style={LIST_STYLE}
          />
        );
    }
  };

  return {
    close,
    onPressStart: () => {
      if (!pressedList) close();
      pressedList = false;
    },
    field: {
      fieldRef: (node: InputRef) => { input = node; },
      onChange: change,
      onSelectionChange: moveCaret,
      onComposingChange: (next: boolean) => composing.set(next),
      onFocusChange: (next: boolean) => focused.set(next),
    },
    popups: () => {
      const shown = kind();
      if (shown === null) return null;
      return (
        <View class="absolute inset-x-0 top-0 z-[100] h-0" onTouchStart={() => { pressedList = true; }}>
          {untracked(() => popup(shown))}
        </View>
      );
    },
  };
}
