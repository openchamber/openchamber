import { computed, effect, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";

import { useUIStore } from "@/stores/useUIStore";

import { onFieldLeave } from "../../host/focus";
import { select } from "../../state/bind";
import { dialogTextField } from "../dialog/focus-scope";
import { Icon } from "../icon";
import type { IconName } from "../icon";

export type NumberInputProps = {
  value?: number | null;
  onValueChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  fallbackValue?: number;
  onClear?: () => void;
  emptyLabel?: string;
  deferExternalValueWhileFocused?: boolean;
  disabled?: boolean;
  placeholder?: string;
  label?: string;
  mobile?: boolean;
  decreaseLabel?: string;
  increaseLabel?: string;
  onFocus?: () => void;
  onBlur?: () => void;
  onSubmit?: () => void;
  testID?: string;
  class?: string;
  inputClass?: string;
};

function clampNumber(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function stepDecimals(step: number) {
  if (!Number.isFinite(step)) return 0;
  const text = String(step);
  if (text.includes("e-")) {
    const [, exponent] = text.split("e-");
    return Number(exponent) || 0;
  }
  const parts = text.split(".");
  return parts.length === 2 ? parts[1].length : 0;
}

function normalizeToStep(value: number, step: number) {
  const decimals = stepDecimals(step);
  if (decimals <= 0) return value;
  return Number(value.toFixed(decimals));
}

const DESKTOP_STEP =
  "h-full w-7 max-[1025px]:pointer-coarse:min-h-9 shrink-0 items-center justify-center overflow-hidden text-muted-foreground transition-colors hover:bg-interactive-hover hover:text-foreground disabled:opacity-50";
const MOBILE_STEP = "h-full max-[1025px]:pointer-coarse:min-h-9 w-9 shrink-0 items-center justify-center overflow-hidden text-muted-foreground disabled:opacity-50";

function Step(props: {
  icon: IconName;
  label: string;
  disabled: boolean;
  mobile: boolean;
  side: "start" | "end";
  testID?: string;
  onPress: () => void;
}) {
  const classes = () =>
    [
      props.mobile ? MOBILE_STEP : DESKTOP_STEP,
      props.side === "start" ? "border-e border-border" : "border-s border-border",
      props.mobile && !props.disabled ? "active:bg-interactive-active" : "",
    ]
      .filter(Boolean)
      .join(" ");
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: props.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      class={classes()}
    >
      <Icon name={props.icon} class={props.mobile ? "size-4" : "size-3.5"} />
    </View>
  );
}

export function NumberInput(props: NumberInputProps) {
  const registerField = dialogTextField();
  const phone = select(useUIStore, (state) => state.isMobile);
  const mobile = () => props.mobile ?? phone();
  const min = () => props.min ?? -Infinity;
  const max = () => props.max ?? Infinity;
  const step = () => props.step ?? 1;
  const text = (value: number | null | undefined) => (value == null ? "" : String(value));

  const draft = signal(text(untracked(() => props.value)));
  let focused = false;

  effect(() => {
    const value = props.value;
    const defer = props.deferExternalValueWhileFocused === true;
    if (defer && focused) return;
    draft.set(text(value));
  });

  const baseValue = computed(() => {
    if (props.value != null) return props.value;
    if (props.fallbackValue !== undefined) return props.fallbackValue;
    if (Number.isFinite(min())) return min();
    return 0;
  });

  let committed = untracked(baseValue);
  effect(() => {
    committed = baseValue();
  });

  const commitValue = (raw: number) => {
    const normalized = normalizeToStep(clampNumber(raw, min(), max()), step());
    committed = normalized;
    props.onValueChange(normalized);
  };

  const settleDraft = () => {
    const current = draft();
    if (current.trim() === "") {
      if (!props.onClear) draft.set(text(props.value));
      return;
    }
    const parsed = Number(current);
    if (!Number.isFinite(parsed)) {
      draft.set(text(props.value));
      return;
    }
    const normalized = normalizeToStep(clampNumber(parsed, min(), max()), step());
    if (normalized !== props.value) commitValue(parsed);
    draft.set(String(normalized));
  };

  const visit = onFieldLeave(() => {
    focused = false;
    settleDraft();
    props.onBlur?.();
  });

  const change = (next: string) => {
    draft.set(next);
    if (next.trim() === "") {
      props.onClear?.();
      return;
    }
    const parsed = Number(next);
    if (!Number.isFinite(parsed)) return;
    if (props.deferExternalValueWhileFocused) return;
    commitValue(parsed);
  };

  const incrementDisabled = () => props.disabled === true || baseValue() >= max();
  const decrementDisabled = () => props.disabled === true || baseValue() <= min();

  const decrement = () => {
    if (!decrementDisabled()) commitValue(committed - step());
  };
  const increment = () => {
    if (!incrementDisabled()) commitValue(committed + step());
  };

  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const decreaseLabel = () => props.decreaseLabel ?? "Decrease value";
  const increaseLabel = () => props.increaseLabel ?? "Increase value";

  const container = () =>
    [
      "h-8 shrink-0 flex-row items-stretch overflow-hidden border border-border bg-surface-elevated text-surface-elevated-foreground antialiased",
      mobile() ? "rounded-[9px]" : "rounded-[7px]",
      props.class,
    ]
      .filter(Boolean)
      .join(" ");

  return (
    <View testID={props.testID} class={container()}>
      <Step
        icon="subtract"
        label={decreaseLabel()}
        disabled={decrementDisabled()}
        mobile={mobile()}
        side="start"
        testID={partID("decrease")}
        onPress={decrement}
      />
      {mobile() ? (
        <View
          testID={partID("value")}
          accessibilityLiveRegion="polite"
          class={`h-full max-[1025px]:pointer-coarse:min-h-9 min-w-0 flex-1 items-center justify-center px-1.5 ${props.inputClass ?? ""}`}
        >
          <Text class="text-center text-[16px] leading-[16px] text-foreground tabular-nums">
            {props.value == null ? (props.emptyLabel ?? "—") : draft()}
          </Text>
        </View>
      ) : (
        <Input
          ref={(node) => registerField({ focus: () => node.focus(), measure: () => node.measure(), available: () => props.disabled !== true })}
          testID={partID("field")}
          value={draft()}
          placeholder={props.placeholder}
          disabled={props.disabled}
          readonly={props.disabled}
          keyboardType="numeric"
          submitBehavior="submit"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          accessibilityLabel={props.label ?? props.placeholder}
          accessibilityState={{ disabled: props.disabled === true }}
          onChange={({ value }) => change(value)}
          onSubmit={() => {
            if (props.deferExternalValueWhileFocused) settleDraft();
            props.onSubmit?.();
          }}
          onFocus={() => {
            focused = true;
            visit.onFocus();
            props.onFocus?.();
          }}
          onBlur={visit.onBlur}
          class={`h-full max-[1025px]:pointer-coarse:min-h-9 w-10 min-w-0 flex-1 bg-transparent px-1.5 text-center text-[13.5px] max-[1025px]:pointer-coarse:text-[16px] text-foreground tabular-nums placeholder:text-muted-foreground selection:bg-interactive-selection ${props.inputClass ?? ""}`}
        />
      )}
      <Step
        icon="add"
        label={increaseLabel()}
        disabled={incrementDisabled()}
        mobile={mobile()}
        side="end"
        testID={partID("increase")}
        onPress={increment}
      />
    </View>
  );
}
