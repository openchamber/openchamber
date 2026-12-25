import { View } from "nsh";
import { Input } from "nsh/base";

import { reportFocus } from "../host/focus";
import { HairlineRing } from "./edge";
import { Icon } from "./icon";

export type SearchFieldProps = {
  label: string;
  placeholder: string;
  value?: string;
  onChange?: (value: string) => void;
  class?: string;
};

export function SearchField(props: SearchFieldProps) {
  const report = reportFocus("input", { value: () => props.value ?? "" });
  return (
    <View
      class={`group relative h-7 flex-row items-center gap-1.5 rounded-[7px] bg-card pl-2 pr-1 text-muted-foreground shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] ${props.class ?? ""}`}
    >
      <HairlineRing radius={7} class="inset-ring-foreground/16 dark:inset-ring-foreground/14 group-focus-within:inset-ring-[1px] group-focus-within:inset-ring-foreground/26 dark:group-focus-within:inset-ring-foreground/26" />
      <Icon name="search" class="size-3.5" />
      <Input
        value={props.value ?? ""}
        onChange={({ value }) => props.onChange?.(value)}
        ref={report.ref}
        onFocus={report.onFocus}
        onBlur={report.onBlur}
        placeholder={props.placeholder}
        accessibilityLabel={props.label}
        submitBehavior="submit"
        class="h-5 flex-1 text-[13.5px] text-foreground placeholder:text-muted-foreground"
      />
    </View>
  );
}
