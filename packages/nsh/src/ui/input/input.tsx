import { context, effect, keymap, signal, split, View } from "nsh";
import type { InputRef, StyleProp, TextStyle, ViewStyle } from "nsh";
import { Input as BaseInput } from "nsh/base";
import type { InputProps as BaseInputProps } from "nsh/base";

import { onFieldLeave, reportFocus } from "../../host/focus";
import { dialogTextField } from "../dialog/focus-scope";
import { HairlineLight } from "../edge";

export type InputSize = "default" | "compact";
export const InputEscapeAction = context<(() => void) | null>(null);

export type InputProps = {
  value?: string;
  placeholder?: string;
  size?: InputSize;
  disabled?: boolean;
  readOnly?: boolean;
  invalid?: boolean;
  bare?: boolean;
  masked?: boolean;
  maxLength?: number;
  label?: string;
  autoFocus?: boolean;
  selectOnOpen?: boolean;
  onChange?: (value: string) => void;
  onSubmit?: (value: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  onComposingChange?: (composing: boolean) => void;
  onEscape?: () => void;
  testID?: string;
  class?: string;
  inputClass?: string;
  style?: StyleProp<ViewStyle>;
  inputStyle?: StyleProp<TextStyle>;
  inputRef?: (node: InputRef) => void;
  onKeyPress?: (event: { key: string }) => void;
  captureKeys?: BaseInputProps["captureKeys"];
  onKeyDown?: BaseInputProps["onKeyDown"];
  submitBehavior?: BaseInputProps["submitBehavior"];
};

const SIZE = {
  default: "h-8 max-[1025px]:pointer-coarse:min-h-9",
  compact: "h-7 max-[1025px]:pointer-coarse:min-h-9",
} satisfies Record<InputSize, string>;

// React paints --surface-elevated and, in dark, half the canvas over it (design-system.css, .dark .oc-raised.oc-field).
// field-bg is that result.
export const FIELD_SURFACE =
  "group relative rounded-[7px] bg-field-bg text-surface-elevated-foreground shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)] hover:bg-field-bg-hover focus-within:hover:bg-field-bg";

function fieldEdgeClass(invalid: boolean | undefined) {
  return invalid
    ? "inset-ring-[1px] inset-ring-status-error"
    : "inset-ring-[0.5px] inset-ring-foreground/16 dark:inset-ring-foreground/14 group-focus-within:inset-ring-[1px] group-focus-within:inset-ring-foreground/26 dark:group-focus-within:inset-ring-foreground/26";
}

export function FieldEdges(props: { radius: number; invalid?: boolean; class?: string }) {
  return (
    <>
      <View
        class={`pointer-events-none absolute ${fieldEdgeClass(props.invalid)} ${props.class ?? ""}`}
        style={{ top: 0, left: 0, right: 0, bottom: 0, borderRadius: props.radius }}
      />
      <HairlineLight radius={props.radius} />
    </>
  );
}

export function useFieldEscape(own: () => (() => void) | undefined = () => undefined) {
  const surface = InputEscapeAction();
  const focused = signal(false);
  const composing = signal(false);
  effect(() => {
    if (!focused() || composing()) return;
    const action = own() ?? surface;
    if (action) return keymap.bind("escape", action, { when: "always", forFocus: true, overFocused: true });
  });
  return {
    composing,
    onFocus: () => focused.set(true),
    onBlur: () => {
      focused.set(false);
      composing.set(false);
    },
    onCompositionChange: (event: { composing: boolean }) => composing.set(event.composing),
  };
}

export function NativeInput(props: BaseInputProps & { onEscape?: () => void }) {
  const [keys, native] = split(props, ["onEscape", "onFocus", "onBlur", "onCompositionChange", "onSubmit", "ref"]);
  const escape = useFieldEscape(() => keys.onEscape);
  const registerField = dialogTextField();
  return (
    <BaseInput
      {...native}
      submitBehavior={native.submitBehavior ?? (native.multiline ? undefined : "submit")}
      ref={(node: InputRef) => {
        registerField({ focus: () => node.focus(), measure: () => node.measure(), available: () => native.disabled !== true });
        const ref = keys.ref;
        if (typeof ref === "function") ref(node);
      }}
      onFocus={() => {
        escape.onFocus();
        keys.onFocus?.();
      }}
      onBlur={() => {
        escape.onBlur();
        keys.onBlur?.();
      }}
      onCompositionChange={(event) => {
        escape.onCompositionChange(event);
        keys.onCompositionChange?.(event);
      }}
      onSubmit={keys.onSubmit && ((event) => {
        if (!escape.composing()) keys.onSubmit?.(event);
      })}
    />
  );
}

export function Input(props: InputProps) {
  const report = reportFocus("input", { value: () => props.value ?? "" });
  const opened = signal(false);
  const visit = onFieldLeave(() => {
    opened.set(true);
    report.onBlur();
    props.onBlur?.();
  });
  const classes = () =>
    [props.bare ? "" : FIELD_SURFACE, "w-full min-w-0 flex-row items-center px-2.5", SIZE[props.size ?? "default"], props.disabled ? "opacity-50" : "", props.class]
      .filter(Boolean)
      .join(" ");
  return (
    <View testID={props.testID} class={classes()} style={props.style}>
      {props.bare ? null : <FieldEdges radius={7} invalid={props.invalid} />}
      <NativeInput
        style={props.inputStyle}
        ref={(node) => {
          report.ref(node);
          props.inputRef?.(node);
        }}
        value={props.value ?? ""}
        placeholder={props.placeholder}
        masked={props.masked}
        maxLength={props.maxLength}
        readonly={props.disabled || props.readOnly}
        disabled={props.disabled}
        autoFocus={props.autoFocus}
        selectTextOnFocus={props.selectOnOpen === true && !opened()}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        accessibilityLabel={props.label ?? props.placeholder}
        accessibilityState={{ disabled: props.disabled === true, invalid: props.invalid === true }}
        onChange={({ value }) => props.onChange?.(value)}
        onSubmit={({ text }) => props.onSubmit?.(text)}
        onKeyPress={(event) => props.onKeyPress?.(event)}
        captureKeys={props.captureKeys}
        onKeyDown={props.onKeyDown}
        submitBehavior={props.submitBehavior}
        onFocus={() => {
          report.onFocus();
          visit.onFocus();
          props.onFocus?.();
        }}
        onBlur={visit.onBlur}
        onCompositionChange={({ composing }) => props.onComposingChange?.(composing)}
        onEscape={props.onEscape}
        class={`h-[1.3125rem] flex-1 bg-transparent text-[14px] max-[1025px]:pointer-coarse:h-[23px] max-[1025px]:pointer-coarse:text-[16px] text-foreground placeholder:text-muted-foreground selection:bg-interactive-selection ${props.inputClass ?? ""}`}
      />
    </View>
  );
}
