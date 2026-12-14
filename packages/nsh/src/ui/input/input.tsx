import { context, effect, keymap, signal, split, View } from "nsh";
import type { InputRef } from "nsh";
import { Input as BaseInput } from "nsh/base";
import type { InputProps as BaseInputProps } from "nsh/base";

import { reportFocus } from "../../host/focus";
import { dialogTextField } from "../dialog/focus-scope";
import { Edge, TopLight } from "../edge";

export type InputSize = "default" | "compact";
export const InputEscapeAction = context<(() => void) | null>(null);

export type InputProps = {
  value?: string;
  placeholder?: string;
  size?: InputSize;
  disabled?: boolean;
  invalid?: boolean;
  bare?: boolean;
  masked?: boolean;
  label?: string;
  autoFocus?: boolean;
  onChange?: (value: string) => void;
  onSubmit?: (value: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  onEscape?: () => void;
  testID?: string;
  class?: string;
  inputClass?: string;
  inputRef?: (node: InputRef) => void;
  onKeyPress?: (event: { key: string }) => void;
};

const SIZE = {
  default: "h-8",
  compact: "h-7",
} satisfies Record<InputSize, string>;

export const FIELD_SURFACE =
  "group relative rounded-[7px] bg-field-bg text-surface-elevated-foreground shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)] hover:bg-field-bg-hover focus-within:hover:bg-field-bg";

export function fieldEdgeClass(invalid: boolean | undefined) {
  return invalid
    ? "border border-status-error"
    : "border-foreground/16 dark:border-foreground/14 group-focus-within:border group-focus-within:border-foreground/26";
}

export function FieldEdges(props: { radius: number; invalid?: boolean }) {
  return (
    <>
      <Edge radius={props.radius} class={fieldEdgeClass(props.invalid)} />
      <TopLight radius={props.radius} class="hidden dark:flex h-[0.5px] bg-foreground/8" />
    </>
  );
}

export function NativeInput(props: BaseInputProps & { onEscape?: () => void }) {
  const [keys, native] = split(props, ["onEscape", "onFocus", "onBlur", "onCompositionChange", "ref"]);
  const escapeAction = InputEscapeAction();
  const registerField = dialogTextField();
  const focused = signal(false);
  const composing = signal(false);
  effect(() => {
    if (!focused() || composing()) return;
    const action = keys.onEscape ?? escapeAction;
    if (action) return keymap.bind("escape", action, { when: "always", forFocus: true, overFocused: true });
  });
  return (
    <BaseInput
      {...native}
      ref={(node: InputRef) => {
        registerField({ focus: () => node.focus(), available: () => native.disabled !== true });
        const ref = keys.ref;
        if (typeof ref === "function") ref(node);
      }}
      onFocus={() => {
        focused.set(true);
        keys.onFocus?.();
      }}
      onBlur={() => {
        focused.set(false);
        composing.set(false);
        keys.onBlur?.();
      }}
      onCompositionChange={(event) => {
        composing.set(event.composing);
        keys.onCompositionChange?.(event);
      }}
    />
  );
}

export function Input(props: InputProps) {
  const report = reportFocus("input", { value: () => props.value ?? "" });
  const classes = () =>
    [props.bare ? "" : FIELD_SURFACE, "w-full min-w-0 flex-row items-center px-2.5", SIZE[props.size ?? "default"], props.disabled ? "opacity-50" : "", props.class]
      .filter(Boolean)
      .join(" ");
  return (
    <View testID={props.testID} class={classes()}>
      {props.bare ? null : <FieldEdges radius={7} invalid={props.invalid} />}
      <NativeInput
        ref={(node) => {
          report.ref(node);
          props.inputRef?.(node);
        }}
        value={props.value ?? ""}
        placeholder={props.placeholder}
        masked={props.masked}
        readonly={props.disabled}
        disabled={props.disabled}
        autoFocus={props.autoFocus}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        accessibilityLabel={props.label ?? props.placeholder}
        accessibilityState={{ disabled: props.disabled === true, invalid: props.invalid === true }}
        onChange={({ value }) => props.onChange?.(value)}
        onSubmit={({ text }) => props.onSubmit?.(text)}
        onKeyPress={(event) => props.onKeyPress?.(event)}
        onFocus={() => {
          report.onFocus();
          props.onFocus?.();
        }}
        onBlur={() => {
          report.onBlur();
          props.onBlur?.();
        }}
        onEscape={props.onEscape}
        class={`h-[21px] flex-1 bg-transparent text-[14px] text-foreground placeholder:text-muted-foreground selection:bg-interactive-selection ${props.inputClass ?? ""}`}
      />
    </View>
  );
}
