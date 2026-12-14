import { View } from "nsh";
import { Radio as BaseRadio } from "nsh/base";

import { FOCUS_FILL } from "./focus";

export type RadioProps = {
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  deselectable?: boolean;
  class?: string;
  dotClass?: string;
  testID?: string;
};

export function Radio(props: RadioProps) {
  return (
    <BaseRadio
      testID={props.testID}
      checked={props.checked}
      disabled={props.disabled}
      accessibilityLabel={props.accessibilityLabel}
      onChange={() => {
        if (!props.disabled && (props.deselectable || !props.checked)) props.onChange();
      }}
      class={`group relative size-3.5 shrink-0 self-center items-center justify-center rounded-full border border-choice-border bg-surface-muted transition-colors duration-200 ease-out hover:bg-interactive-hover checked:border-choice-border-on checked:bg-transparent checked:hover:bg-interactive-hover ${FOCUS_FILL} disabled:opacity-50 ${props.class ?? ""}`}
    >
      <View class={`size-1.5 rounded-full bg-foreground opacity-0 group-checked:opacity-100 ${props.dotClass ?? ""}`} />
    </BaseRadio>
  );
}
