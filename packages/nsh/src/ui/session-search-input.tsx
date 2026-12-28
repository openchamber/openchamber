import { cleanup, computed, effect, signal, untracked, View } from "nsh";
import type { InputRef, JSX } from "nsh";

import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { FieldEdges, Input } from "./input/input";

export type SessionSearchInputProps = {
  value: string;
  onSearch: (query: string) => void;
  placeholder: string;
  label?: string;
  clearLabel: string;
  inputRef?: { current: InputRef | null };
  onClose?: () => void;
  active?: boolean;
  mobile?: boolean;
  debounceMs?: number;
  trailing?: JSX.Element;
  quiet?: boolean;
  class?: string;
  testID?: string;
};

const FIELD_CLASS =
  "group rounded-[7px] border border-border dark:bg-session-search-field-bg shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)]";
const QUIET_REST_CLASS = "rounded-[7px] border border-transparent hover:bg-interactive-hover";
const BARE_INPUT_CLASS = "h-6 min-w-0 flex-1 rounded-none ps-0 pe-0";
const BARE_INPUT_TEXT_CLASS = "text-[13.5px] max-[1025px]:pointer-coarse:h-9 max-[1025px]:pointer-coarse:text-[16px] text-foreground";
const MOBILE_INPUT_CLASS = "h-7 min-w-0 flex-1 rounded-none ps-0 pe-0 max-[1025px]:pointer-coarse:h-9";
const MOBILE_INPUT_TEXT_CLASS = "h-[1.4375rem] text-[16px] max-[1025px]:pointer-coarse:h-9";

export function SessionSearchInput(props: SessionSearchInputProps) {
  const draft = signal(untracked(() => props.value));
  const focused = signal(false);
  const focusWithin = signal(false);
  let timer: number | null = null;
  let input: InputRef | null = null;

  const active = computed(() => props.active ?? true);
  const cancelPendingSearch = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  effect(() => {
    const value = props.value;
    active();
    untracked(() => {
      if (draft().trim() !== value) draft.set(value);
      cancelPendingSearch();
    });
  });
  cleanup(cancelPendingSearch);

  const commit = (text: string) => {
    cancelPendingSearch();
    const query = text.trim();
    if (query !== props.value) props.onSearch(query);
  };
  const clearSearch = () => {
    if (!active()) return;
    draft.set("");
    cancelPendingSearch();
    if (props.value !== "") props.onSearch("");
  };
  const scheduleSearch = (next: string) => {
    cancelPendingSearch();
    if (!active()) return;
    const query = next.trim();
    if (query.length === 0) {
      if (props.value !== "") props.onSearch("");
      return;
    }
    const delay = props.debounceMs ?? 100;
    timer = setTimeout(() => {
      timer = null;
      props.onSearch(query);
    }, delay);
  };

  const filled = computed(() => draft().length > 0 || props.value.length > 0);
  const atRest = computed(() => (props.quiet ?? false) && !focused() && !filled());
  const handlesEscape = computed(() => active() && (filled() || props.onClose !== undefined));
  // The field's own Escape, as React's onKeyDown with stopPropagation: Input binds it
  // over the app's bindings while it has the focus and no composition. A plain
  // keymap binding never fires there, since Escape edits text by the keymap's rule.
  const escape = () => {
    if (filled()) clearSearch();
    else props.onClose?.();
  };
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  const mobile = () => props.mobile ?? false;
  const quiet = () => props.quiet ?? false;

  return (
    <View
      testID={props.testID}
      style={{ cursor: "text" }}
      onFocusIn={() => focusWithin.set(true)}
      onFocusOut={() => focusWithin.set(false)}
      class={cx(
        "relative min-w-0 flex-row items-center gap-0.5",
        mobile() ? "border-b border-oc-edge-muted py-1 ps-8" : cx(
          "h-8 pe-1",
          quiet() ? "ps-7" : "ps-8",
          atRest() ? QUIET_REST_CLASS : cx(FIELD_CLASS, !focusWithin() && !focused() && "hover:bg-interactive-hover dark:hover:bg-interactive-hover"),
        ),
        props.class,
      )}
    >
      {!mobile() && !atRest() ? (
        <FieldEdges radius={7} class={quiet() ? "dark:group-focus-within:inset-ring-foreground/26" : undefined} />
      ) : null}
      <Icon
        name="search"
        class={cx(
          "pointer-events-none absolute top-1/2 -translate-y-1/2 text-muted-foreground",
          mobile() ? "start-2.5 size-3.5" : cx("size-4", quiet() ? "start-1.5" : "start-2"),
        )}
      />
      <Input
        bare
        testID={part("input")}
        value={draft()}
        label={props.label ?? props.placeholder}
        placeholder={props.placeholder}
        class={mobile() ? MOBILE_INPUT_CLASS : BARE_INPUT_CLASS}
        inputClass={mobile() ? cx("text-start", MOBILE_INPUT_TEXT_CLASS) : cx("text-start", quiet() ? "h-6" : "h-5", BARE_INPUT_TEXT_CLASS)}
        inputRef={(node) => {
          input = node;
          if (props.inputRef) props.inputRef.current = node;
        }}
        onFocus={() => focused.set(true)}
        onBlur={() => focused.set(false)}
        onEscape={handlesEscape() ? escape : undefined}
        onChange={(next) => {
          draft.set(next);
          scheduleSearch(next);
        }}
        onSubmit={(text) => {
          if (active()) commit(text);
        }}
      />
      {props.trailing}
      {filled() ? (
        <Button
          testID={part("clear")}
          variant="ghost"
          size="icon"
          accessibilityLabel={props.clearLabel}
          class="size-6 shrink-0 text-muted-foreground"
          onPress={() => {
            clearSearch();
            input?.focus();
          }}
        >
          <Icon name="close" class="size-3.5" />
        </Button>
      ) : null}
    </View>
  );
}
