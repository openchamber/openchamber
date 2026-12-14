import { effect, signal, untracked, View } from "nsh";
import type { InputRef } from "nsh";
import { Input } from "nsh/base";

import { t } from "../lib/i18n";
import { TopLight } from "./edge";

export type PinFieldProps = {
  onComplete: (pin: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  resetKey?: number;
  testID?: string;
};

const LENGTH = 6;
const positions = Array.from({ length: LENGTH }, (_, index) => index);
const emptyDigits = () => positions.map(() => "");

export function PinField(props: PinFieldProps) {
  const digits = signal(emptyDigits());
  const edited = signal(false);
  const inputs: (InputRef | undefined)[] = [];
  let lastReset = untracked(() => props.resetKey);
  const startFocused = lastReset !== undefined && !untracked(() => props.disabled);

  effect(() => {
    const resetKey = props.resetKey;
    if (Object.is(resetKey, lastReset)) return;
    lastReset = resetKey;
    if (resetKey === undefined) return;
    digits.set(emptyDigits());
    edited.set(false);
    if (!untracked(() => props.disabled)) inputs[0]?.focus();
  });

  const invalid = () => props.invalid === true && !edited();
  const complete = (pin: string[]) => {
    if (pin.every(Boolean)) props.onComplete(pin.join(""));
  };
  const clearDigit = (index: number) => {
    const next = [...digits()];
    next[index] = "";
    digits.set(next);
  };
  const fill = (typed: string, from: number) => {
    const next = [...digits()];
    for (let offset = 0; offset < typed.length && from + offset < LENGTH; offset += 1) {
      next[from + offset] = typed[offset];
    }
    digits.set(next);
    edited.set(true);
    inputs[Math.min(from + typed.length, LENGTH - 1)]?.focus();
    complete(next);
  };

  return (
    <View
      testID={props.testID}
      style={{ direction: "ltr" }}
      class="flex-row items-center gap-1"
      role="group"
      accessibilityLabel={t("chat.sharedPage.pin.label")}
    >
      {positions.map((index) => (
        <View class="group relative h-7 w-6 shrink-0 rounded-[7px] pointer-coarse:h-9 pointer-coarse:w-8">
          <Input
            ref={(input) => { inputs[index] = input; }}
            testID={props.testID ? `${props.testID}-digit-${index + 1}` : undefined}
            class="h-full w-full rounded-[7px] bg-field-bg p-0 text-center font-mono text-sm leading-5 text-foreground outline-none disabled:opacity-50 shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)]"
            role="textbox"
            accessibilityLabel={t("chat.sharedPage.pin.digit", { n: index + 1 })}
            accessibilityState={{ disabled: props.disabled, invalid: invalid() || undefined }}
            disabled={props.disabled}
            readonly={props.disabled}
            value={digits()[index]}
            keyboardType="numeric"
            autoComplete={index === 0 ? "one-time-code" : "off"}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={LENGTH}
            autoFocus={index === 0 && startFocused}
            selectTextOnFocus
            submitBehavior="submit"
            pasteBehavior="report"
            onChange={({ value }) => {
              if (props.disabled) return;
              const typed = value.replace(/\D/g, "");
              if (typed) fill(typed.slice(digits()[index] && typed.length > 1 ? 1 : 0), index);
              else clearDigit(index);
            }}
            onKeyPress={({ key }) => {
              if (props.disabled || key !== "Backspace" || index === 0 || digits()[index]) return;
              clearDigit(index - 1);
              inputs[index - 1]?.focus();
            }}
            onSubmit={() => {
              if (!props.disabled) complete(digits());
            }}
            onPaste={({ text }) => {
              if (props.disabled) return;
              const typed = text.replace(/\D/g, "");
              if (typed) fill(typed, index);
              else if (text) inputs[index]?.insertText(text);
            }}
          />
          <View
            class={`pointer-events-none absolute inset-0 rounded-[7px] ${props.disabled ? "opacity-50" : ""} ${invalid()
              ? "border border-status-error"
              : "border-[0.5px] border-foreground/16 dark:border-foreground/14 group-focus-within:border group-focus-within:border-foreground/26 dark:group-focus-within:border-foreground/26"}`}
          />
          <TopLight radius={7} class={`hidden dark:flex h-[0.5px] bg-foreground/8 ${props.disabled ? "opacity-50" : ""}`} />
        </View>
      ))}
    </View>
  );
}
