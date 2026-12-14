import { cleanup, keymap, View } from "nsh";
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
};

const BOX =
  "relative shrink-0 self-center size-3.5 min-h-3.5 min-w-3.5 items-center justify-center rounded-[4px] border bg-transparent border-choice-border hover:bg-interactive-hover checked:bg-transparent indeterminate:bg-transparent checked:border-choice-border-on indeterminate:border-choice-border-on transition-colors duration-200 ease-out focus-visible:ring-2 focus-visible:ring-interactive-focus-ring focus-visible:ring-offset-1 focus-visible:ring-offset-transparent";

export function Checkbox(props: CheckboxProps) {
  const on = () => props.checked || props.indeterminate === true;
  let unbind: (() => void) | undefined;
  const release = () => { unbind?.(); unbind = undefined; };
  cleanup(release);
  return (
    <View class="self-center shrink-0" onFocusIn={() => {
      release();
      unbind = keymap.bind("enter", () => {}, { forFocus: true, when: "always", overFocused: true });
    }} onFocusOut={release}>
    <BaseCheckbox
      testID={props.testID}
      checked={props.checked}
      indeterminate={props.indeterminate}
      disabled={props.disabled}
      accessibilityLabel={props.ariaLabel}
      onChange={({ checked }) => props.onChange(checked)}
      class={`${BOX} ${props.class ?? ""}`}
      indicatorClass={`items-center justify-center text-foreground ${on() ? "flex" : "hidden"} ${props.iconClass ?? ""}`}
      indicator={
        <View testID={props.testID && on() ? `${props.testID}-mark` : undefined}>
          <Icon name={props.indeterminate ? "subtract" : "check"} class="size-2.5 min-h-2.5 min-w-2.5" />
        </View>
      }
    />
    </View>
  );
}
