import { cleanup, colorScheme, Image, keymap, signal, View, type ViewRef } from "nsh";
import { Checkbox as BaseCheckbox } from "nsh/base";

import { FOCUS_FILL } from "./focus";
import { icons } from "./icons";
import { takesTooltipPress } from "./tooltip-hold";

export type CheckboxProps = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  indeterminate?: boolean;
  ariaLabel?: string;
  class?: string;
  wrapperClass?: string;
  iconClass?: string;
  testID?: string;
  variant?: "default" | "native";
  ref?: (view: ViewRef) => void;
};

const BOX =
  "relative shrink-0 self-center size-3.5 min-h-3.5 min-w-3.5 items-center justify-center rounded-[4px] border bg-transparent border-choice-border hover:bg-interactive-hover checked:bg-transparent indeterminate:bg-transparent checked:border-choice-border-on indeterminate:border-choice-border-on transition-colors duration-200 ease-out";

const NATIVE_CHECK_MARK = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 13 13"><path d="M2.6 6.5L5.2 9.1L10.4 2.6" fill="none" stroke="#000" stroke-width="2.08"/></svg>')}`;

export const NATIVE_CHECKBOX =
  "size-[13px] items-center justify-center rounded-[2.5px] border border-machine-capability-border bg-machine-capability-bg checked:rounded-[2px] checked:border-transparent checked:bg-machine-capability-accent";

export function NativeCheckMark(props: { testID?: string }) {
  return <Image testID={props.testID} src={NATIVE_CHECK_MARK} fadeDuration={0} accessibilityElementsHidden class="size-[13px] shrink-0 text-machine-capability-mark tint-current" />;
}

export function Checkbox(props: CheckboxProps) {
  const on = () => props.checked || props.indeterminate === true;
  const native = props.variant === "native";
  const mark = () => props.testID ? `${props.testID}-mark` : undefined;
  const armed = signal(false);
  const armedFill = () => (colorScheme() === "dark" ? "#d1e6ff" : "#005cc8");
  let unbind: (() => void) | undefined;
  const release = () => { unbind?.(); unbind = undefined; };
  cleanup(release);
  return (
    <View class={`shrink-0 ${props.wrapperClass ?? "self-center"}`} onFocusIn={() => {
      release();
      unbind = keymap.bind("enter", () => {}, { forFocus: true, when: "always", overFocused: true });
    }} onFocusOut={() => {
      release();
      if (native) armed.set(false);
    }} onMouseUp={native ? () => armed.set(true) : undefined} onMouseLeave={native ? () => armed.set(false) : undefined}>
    <BaseCheckbox
      ref={props.ref}
      testID={props.testID}
      checked={props.checked}
      indeterminate={props.indeterminate}
      disabled={props.disabled}
      accessibilityLabel={props.ariaLabel}
      onChange={({ checked }) => {
        if (!takesTooltipPress()) props.onChange(checked);
      }}
      class={native
        ? `relative ${NATIVE_CHECKBOX} min-h-[13px] min-w-[13px] shrink-0 checked:active:bg-[#3793ff] dark:checked:active:bg-[#61a9ff] ${props.class ?? ""}`
        : `${BOX} ${FOCUS_FILL} ${props.class ?? ""}`}
      style={native && armed() && on() ? { backgroundColor: armedFill() } : undefined}
      indicatorClass={native
        ? `items-center justify-center ${on() ? "flex" : "hidden"} ${props.iconClass ?? ""}`
        : `items-center justify-center text-foreground ${on() ? "flex" : "hidden"} ${props.iconClass ?? ""}`}
      indicator={() => !on() ? null : native
        ? <NativeCheckMark testID={mark()} />
        : <Image testID={mark()} src={icons[props.indeterminate ? "subtract" : "check"]} fadeDuration={0} class="shrink-0 size-2.5 min-h-2.5 min-w-2.5 tint-current" />}
    />
    </View>
  );
}
