import { effect, keymap, Overlay, Scroll, signal, Text, untracked, View } from "nsh";
import type { Bounds, InputHostProps, InputRef, ViewRef } from "nsh";
import { Emoji } from "openchamber-native";

const RESULT_LIMIT = 40;

type FieldRef = { readonly current: InputRef | null };
type Selection = { start: number; end: number };
type Match = { from: number; to: number; query: string };
type Choice = ReturnType<typeof Emoji.search>[number];
type Bindings = Pick<InputHostProps, "onChange" | "onSelectionChange" | "onCaretMove" | "onPaste" | "onCompositionChange"> & {
  onFocus: () => void;
  onBlur: () => void;
};
type Options = {
  value?: () => string;
  replaceRange?: (from: number, to: number, insertion: string) => void;
  search?: typeof Emoji.search;
  testID?: string;
};

function matchAt(value: string, { start, end }: Selection): Match | null {
  if (start !== end || start < 0 || end > value.length) return null;
  const match = /(?:^|\s):([a-z0-9_+-]{2,})$/i.exec(value.slice(0, end));
  return match ? { from: end - match[1].length - 1, to: end, query: match[1].toLowerCase() } : null;
}

function caretAfterEdit(previous: string, next: string, selection: Selection): number {
  const suffix = previous.slice(selection.end);
  const end = next.length - suffix.length;
  if (end >= selection.start && next.startsWith(previous.slice(0, selection.start)) && next.endsWith(suffix)) return end;
  let previousEnd = previous.length;
  let nextEnd = next.length;
  while (previousEnd > 0 && nextEnd > 0 && previous[previousEnd - 1] === next[nextEnd - 1]) {
    previousEnd -= 1;
    nextEnd -= 1;
  }
  return nextEnd;
}

export function useEmojiPicker(fieldRef: FieldRef, enabled: boolean | (() => boolean) = true, options: Options = {}) {
  const focused = signal(false);
  const composing = signal(false);
  const anchor = signal<Bounds | null>(null);
  const results = signal<Choice[]>([]);
  const highlighted = signal(0);
  const rows = new Map<string, ViewRef>();
  const allowed = () => enabled === true || (enabled !== false && enabled());
  let value = "";
  let selection: Selection = { start: 0, end: 0 };
  let match: Match | null = null;
  let pasted = false;

  const close = () => {
    match = null;
    if (untracked(results).length) results.set([]);
  };
  const sync = (typed: boolean) => {
    const next = allowed() && untracked(focused) && (typed || match) ? matchAt(value, selection) : null;
    if (!next) {
      close();
      return;
    }
    if (match?.query === next.query) {
      match = next;
      return;
    }
    const found = (options.search ?? Emoji.search)(next.query, RESULT_LIMIT);
    if (!found.length) {
      close();
      return;
    }
    match = next;
    highlighted.set(0);
    results.set(found);
  };
  const select = (choice: Choice | undefined) => {
    if (!choice || !match || !allowed() || untracked(composing)) return;
    const current = matchAt(options.value?.() ?? value, selection);
    close();
    if (!current) return;
    const insertion = `${choice.emoji} `;
    if (options.replaceRange) options.replaceRange(current.from, current.to, insertion);
    else if (fieldRef.current) {
      fieldRef.current.focus();
      fieldRef.current.setSelection(current.from, current.to);
      fieldRef.current.insertText(insertion);
    }
  };
  const move = (delta: number) => {
    const choices = untracked(results);
    if (!choices.length) return;
    const index = (untracked(highlighted) + delta + choices.length) % choices.length;
    highlighted.set(index);
    rows.get(choices[index].emoji)?.reveal({ vertical: "nearest", animated: false });
  };
  const selectHighlighted = () => select(untracked(results)[untracked(highlighted)]);

  effect(() => {
    if (!allowed()) close();
  });
  effect(() => {
    if (!allowed() || !focused() || composing() || !anchor() || !results().length) return;
    return keymap.bind(
      { up: () => move(-1), down: () => move(1), enter: selectHighlighted, tab: selectHighlighted, escape: close },
      { when: "always", repeat: true, forFocus: true, overFocused: true },
    );
  });

  const input: Bindings = {
    onFocus: () => {
      value = options.value?.() ?? value;
      selection = { start: value.length, end: value.length };
      focused.set(true);
    },
    onBlur: () => { focused.set(false); pasted = false; close(); },
    onChange: ({ value: next }) => {
      const end = caretAfterEdit(value, next, selection);
      const typed = !pasted;
      pasted = false;
      value = next;
      selection = { start: end, end };
      sync(typed);
    },
    onPaste: ({ text }) => { pasted = text.length > 0; },
    onSelectionChange: (next) => { selection = next; sync(false); },
    onCaretMove: ({ pageBounds }) => anchor.set(pageBounds),
    onCompositionChange: ({ composing: next }) => composing.set(next),
  };

  const picker = () => allowed() && focused() && anchor() && results().length ? (
    <Overlay anchor={anchor()} placement="top" align="start" offset={8} margin={8} onPressOutside={close} onCancel={composing() ? undefined : close}>
      <View testID={options.testID} role="listbox" class="w-[280px] max-w-full max-h-64 min-h-0 overflow-hidden rounded-xl border border-border bg-popover shadow-lg">
        <Scroll class="min-h-0" contentClass="p-1">
          <Each of={results()} key={(choice: Choice) => choice.emoji}>
            {(choice: () => Choice, index: () => number) => (
              <View
                ref={(ref) => { if (ref) rows.set(choice().emoji, ref); else rows.delete(choice().emoji); }}
                role="option"
                focusable={false}
                accessibilityLabel={`:${choice().name}:`}
                accessibilityState={{ selected: index() === highlighted() }}
                class={`flex-row items-center gap-2 rounded-lg px-2 py-1.5 ${index() === highlighted() ? "bg-interactive-selection" : ""}`}
                onPress={() => select(choice())}
                onMouseEnter={() => highlighted.set(index())}
              >
                <Text class="w-5 shrink-0 text-center text-[16px] leading-none">{choice().emoji}</Text>
                <Text class="min-w-0 truncate text-[13.5px] leading-5 text-foreground">{`:${choice().name}:`}</Text>
              </View>
            )}
          </Each>
        </Scroll>
      </View>
    </Overlay>
  ) : null;
  return { input, picker };
}
