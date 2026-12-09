import { View } from "nsh";
import { Input } from "nsh/base";

import { Icon } from "./icon";

export type SearchFieldProps = {
  label: string;
  placeholder: string;
  value?: string;
  onChange?: (value: string) => void;
  class?: string;
};

export function SearchField(props: SearchFieldProps) {
  return (
    <View
      class={`h-7 flex-row items-center gap-1.5 rounded-[7px] bg-card pl-2 pr-1 text-muted-foreground inset-ring-[0.5px] inset-ring-foreground/16 shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] dark:inset-ring-foreground/14 focus-within:inset-ring-1 focus-within:inset-ring-foreground/26 ${props.class ?? ""}`}
    >
      <Icon name="search" class="size-3.5" />
      <Input
        value={props.value ?? ""}
        onChange={({ value }) => props.onChange?.(value)}
        placeholder={props.placeholder}
        accessibilityLabel={props.label}
        class="h-5 flex-1 text-[13.5px] text-foreground placeholder:text-muted-foreground"
      />
    </View>
  );
}
