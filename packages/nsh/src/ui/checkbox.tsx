import { cleanup, colorScheme, keymap, signal, View } from "nsh";
import { Checkbox as BaseCheckbox } from "nsh/base";

import { Icon } from "./icon";

export type CheckboxProps = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  indeterminate?: boolean;
  ariaLabel?: string;
  class?: string;
  iconClass?: string;
  testID?: string;
  variant?: "default" | "native";
};

const BOX =
  "relative shrink-0 self-center size-3.5 min-h-3.5 min-w-3.5 items-center justify-center rounded-[4px] border bg-transparent border-choice-border hover:bg-interactive-hover checked:bg-transparent indeterminate:bg-transparent checked:border-choice-border-on indeterminate:border-choice-border-on transition-colors duration-200 ease-out focus-visible:ring-2 focus-visible:ring-interactive-focus-ring focus-visible:ring-offset-1 focus-visible:ring-offset-transparent";

export function Checkbox(props: CheckboxProps) {
  const on = () => props.checked || props.indeterminate === true;
  const native = props.variant === "native";
  const armed = signal(false);
  const armedColors = () => {
    if (colorScheme() === "dark") return { fill: "#d1e6ff", border: "#d1e6ff" };
    return { fill: "#005cc8", border: "#005cc8" };
  };
  let unbind: (() => void) | undefined;
  const release = () => { unbind?.(); unbind = undefined; };
  cleanup(release);
  return (
    <View class="self-center shrink-0" onFocusIn={() => {
      release();
      unbind = keymap.bind("enter", () => {}, { forFocus: true, when: "always", overFocused: true });
    }} onFocusOut={() => {
      release();
      if (native) armed.set(false);
    }} onMouseUp={native ? () => armed.set(true) : undefined} onMouseLeave={native ? () => armed.set(false) : undefined}>
    <BaseCheckbox
      testID={props.testID}
      checked={props.checked}
      indeterminate={props.indeterminate}
      disabled={props.disabled}
      accessibilityLabel={props.ariaLabel}
      onChange={({ checked }) => props.onChange(checked)}
      class={native
        ? `relative items-center justify-center size-[13px] min-h-[13px] min-w-[13px] shrink-0 rounded-[2px] border border-machine-capability-border bg-machine-capability-bg checked:border-machine-capability-accent checked:bg-machine-capability-accent checked:active:border-[#3793ff] checked:active:bg-[#3793ff] dark:checked:active:border-[#61a9ff] dark:checked:active:bg-[#61a9ff] ${props.class ?? ""}`
        : `${BOX} ${props.class ?? ""}`}
      style={native && armed() && on() ? { backgroundColor: armedColors().fill, borderColor: armedColors().border } : undefined}
      indicatorClass={native
        ? `items-center justify-center ${on() ? "flex" : "hidden"} ${props.iconClass ?? ""}`
        : `items-center justify-center text-foreground ${on() ? "flex" : "hidden"} ${props.iconClass ?? ""}`}
      indicator={
        <View testID={props.testID && on() ? `${props.testID}-mark` : undefined}>
          {native
            ? <View class="relative -top-[2px] h-[5px] w-[9px] -rotate-45 border-s-2 border-b-2 border-machine-capability-mark" />
            : <Icon name={props.indeterminate ? "subtract" : "check"} class="size-2.5 min-h-2.5 min-w-2.5" />}
        </View>
      }
    />
    </View>
  );
}
