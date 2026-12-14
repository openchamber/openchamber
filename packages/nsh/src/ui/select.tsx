import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";
import { Select as BaseSelect } from "nsh/base";

import { MenuTooltipScope, useMenuTooltipScope } from "./dropdown-menu/menu-window-dismiss";
import { FLOATING_SHADOW } from "./elevation";
import { Icon } from "./icon";
import { SelectTrigger } from "./select-trigger";
import type { SelectOption } from "./select.states";

export type { SelectOption };

export type SelectProps = {
  options: SelectOption[];
  value?: string | null;
  defaultValue?: string | null;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  label: string;
  disabled?: boolean;
  invalid?: boolean;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  side?: "top" | "bottom";
  align?: "start" | "center" | "end";
  sideOffset?: number;
  fitContent?: boolean;
  renderValue?: (option: SelectOption | undefined) => JSX.Element;
  renderOption?: (option: SelectOption) => JSX.Element;
  triggerClass?: string;
  popupClass?: string;
  testID?: string;
};

export function Select(props: SelectProps) {
  const own = signal<string | null>(props.defaultValue ?? null);
  const ownOpen = signal(props.defaultOpen ?? false);
  const tooltipScope = useMenuTooltipScope(() => props.open ?? ownOpen());
  const value = () => (props.value !== undefined ? props.value : own());
  const triggerWidth = signal(0);
  const chosen = () => props.options.find((option) => option.value === value());
  const groups = () => [...new Set(props.options.map((option) => option.group ?? ""))];
  const optionOf = (entryValue: string) => props.options.find((option) => option.value === entryValue);

  return (
    <BaseSelect
      items={props.options.map((option) => ({
        value: option.value,
        title: option.title,
        disabled: option.disabled,
        group: option.group,
      }))}
      value={value()}
      open={props.open}
      defaultOpen={props.defaultOpen}
      disabled={props.disabled}
      accessibilityLabel={props.label}
      placeholder={props.placeholder}
      placement={props.side ?? "bottom"}
      align={props.align ?? "center"}
      offset={props.sideOffset ?? 4}
      cover={false}
      onChange={({ value: next }) => {
        if (next === null) return;
        own.set(next);
        props.onValueChange?.(next);
      }}
      onOpenChange={({ open }) => {
        ownOpen.set(open);
        props.onOpenChange?.(open);
      }}
      popupClass={`relative rounded-xl bg-oc-glass-popover pr-1.5 text-surface-elevated-foreground antialiased backdrop-blur-[22px] dark:backdrop-blur-[26px] transition duration-[251ms] ease-out ${FLOATING_SHADOW} ${props.popupClass ?? ""}`}
      popupStyle={props.fitContent ? undefined : { minWidth: triggerWidth() + 6 }}
      popupStartingClass="opacity-0 scale-95"
      popupEndingClass="opacity-0 scale-95 duration-[110ms] ease-in"
      listClass={`p-1 ${props.fitContent ? "" : "w-full"}`}
      listStyle={props.fitContent ? undefined : { minWidth: triggerWidth() }}
      itemClass="group relative w-full flex-row rounded-[9px] text-[13.5px] leading-[20px] text-surface-elevated-foreground"
      groupClass="w-full"
      renderGroup={(group) => (
        <View class="w-full">
          {groups().indexOf(group.title) > 0 ? (
            <View testID={props.testID ? `${props.testID}-separator-${groups().indexOf(group.title)}` : undefined} class="-mx-1 my-1 h-px bg-border" />
          ) : null}
          <View testID={props.testID ? `${props.testID}-group-${groups().indexOf(group.title)}` : undefined} class="px-2 py-1.5">
            <Text class="self-start text-[12.5px] leading-[18px] text-muted-foreground">{group.title}</Text>
          </View>
        </View>
      )}
      renderItem={(entry) => {
        const option = optionOf(entry.value);
        return (
          <View testID={props.testID ? `${props.testID}-item-${entry.value}` : undefined} class="relative flex-1 flex-row items-center gap-2 rounded-[9px] py-1.5 pe-8 ps-2 group-hover:bg-interactive-hover group-focus:bg-interactive-hover group-disabled:opacity-50">
            <MenuTooltipScope.Provider value={tooltipScope}>
              {option && props.renderOption ? props.renderOption(option) : <Text class="shrink">{entry.title}</Text>}
            </MenuTooltipScope.Provider>
            <View class="absolute end-2 size-3.5 items-center justify-center opacity-0 group-selected:opacity-100">
              <Icon name="check" class="text-foreground" />
            </View>
          </View>
        );
      }}
      trigger={
        <SelectTrigger
          testID={props.testID}
          value={chosen()?.title ?? props.placeholder ?? ""}
          placeholder={chosen() === undefined}
          label={props.label}
          disabled={props.disabled}
          invalid={props.invalid}
          onWidth={(width) => triggerWidth.set(width)}
          class={props.triggerClass}
        >
          {props.renderValue ? props.renderValue(chosen()) : undefined}
        </SelectTrigger>
      }
    />
  );
}
