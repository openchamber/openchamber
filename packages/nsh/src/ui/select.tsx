import { Keyboard, platform, signal, Text, View } from "nsh";
import type { JSX } from "nsh";
import { Popover, Select as BaseSelect } from "nsh/base";

import { DialogCollisionBoundary } from "./dialog/collision-boundary";
import { DROPDOWN_MENU_ORIGIN } from "./dropdown-menu/dropdown-menu";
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
  fitMaxWidth?: number;
  testID?: string;
  popover?: boolean;
  portalToBody?: boolean;
};

// React's SelectContent is at least 8rem wide (min-w-[8rem]) as well as at least its trigger, unless it fits its content.
const POPUP_MIN_WIDTH = 128;
export const COLLISION_PADDING = { top: 4, right: 8, bottom: 4, left: 8 };
// With fitContent React's popup is as wide as its widest row (w-max min-w-0), whatever its trigger. The host sizes a
// popup by its trigger unless told, so it is pinned to the widest row content measured: + the row's ps-2 / pe-8, the
// list's p-1 on both sides and the popup's pr-1.5. A caller's min-w class still wins over it.
const FIT_CONTENT_CHROME = 8 + 32 + 8 + 6;
const MOST_ROWS_ALL_MADE = 12;

export function closeKeyboardFor(open: boolean): void {
  if (open && (platform.os === "ios" || platform.os === "android")) Keyboard.dismiss();
}

export function Select(props: SelectProps) {
  const dialog = DialogCollisionBoundary();
  const boundary = () => props.portalToBody ? null : dialog?.();
  const own = signal<string | null>(props.defaultValue ?? null);
  const ownOpen = signal(props.defaultOpen ?? false);
  const tooltipScope = useMenuTooltipScope(() => props.open ?? ownOpen());
  const value = () => (props.value !== undefined ? props.value : own());
  const triggerWidth = signal(0);
  const fitPopup = () => props.fitContent === true;
  // Widest row content (its max-content width: the measured view never shrinks) for the current options; it only grows.
  const contentWidth = signal(0);
  // Keyed on what the rows show, not the array: hosts rebuild their options on every render.
  let measuredFor = "";
  const measure = (width: number) => {
    const key = props.options.map((option) => `${option.value}\u0000${option.title}`).join("\u0001");
    if (measuredFor !== key) { measuredFor = key; contentWidth.set(0); }
    if (width > contentWidth()) contentWidth.set(width);
  };
  const fitWidth = () => Math.ceil(contentWidth()) + FIT_CONTENT_CHROME;
  const contentLimit = () => props.fitMaxWidth === undefined ? undefined : { maxWidth: props.fitMaxWidth - FIT_CONTENT_CHROME };
  const measuresWidest = () => !props.fitContent || props.options.length > MOST_ROWS_ALL_MADE;
  const rowLength = (option: SelectOption) => (option.rowText ?? option.title).length;
  const widthCandidates = () => [...props.options].sort((a, b) => rowLength(b) - rowLength(a)).slice(0, MOST_ROWS_ALL_MADE);
  const popupStyle = () => {
    if (props.fitContent) return fitPopup() && contentWidth() > 0 ? { width: fitWidth(), maxWidth: fitWidth() } : undefined;
    const minWidth = Math.max(POPUP_MIN_WIDTH, triggerWidth() + 6);
    return contentWidth() > 0 ? { minWidth, width: Math.max(minWidth, fitWidth()) } : { minWidth };
  };
  const chosen = () => props.options.find((option) => option.value === value());
  const groups = () => [...new Set(props.options.map((option) => option.group ?? ""))];
  const optionOf = (entryValue: string) => props.options.find((option) => option.value === entryValue);
  const opened = () => (props.open !== undefined ? props.open : ownOpen());
  const setOpened = (next: boolean) => {
    if (props.open === undefined) ownOpen.set(next);
    props.onOpenChange?.(next);
  };

  if (props.popover) {
    return (
      <Popover
        open={opened()}
        onOpenChange={({ open }) => setOpened(open)}
        placement={props.side ?? "bottom"}
        align={props.align ?? "start"}
        offset={props.sideOffset ?? 4}
        collisionPadding={COLLISION_PADDING}
        collisionBoundary={boundary() ?? undefined}
        popupClass={`relative rounded-xl bg-oc-glass-popover pr-1.5 text-surface-elevated-foreground antialiased backdrop-blur-[22px] dark:backdrop-blur-[26px] transition duration-[251ms] ease-[cubic-bezier(0.26,0.2,0.13,1)] motion-reduce:transition-opacity ${FLOATING_SHADOW} ${DROPDOWN_MENU_ORIGIN[props.side ?? "bottom"][props.align ?? "start"]} ${props.popupClass ?? ""}`}
        popupStyle={{ minWidth: Math.max(155, triggerWidth() + 30) }}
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
      >
        <View role="listbox" class="w-full p-1">
          {props.options.map((option) => {
            const selected = option.value === value();
            return (
              <View
                role="option"
                accessibilityLabel={option.title}
                accessibilityState={{ selected, disabled: option.disabled === true }}
                onPress={() => {
                  if (option.disabled) return;
                  own.set(option.value);
                  props.onValueChange?.(option.value);
                  setOpened(false);
                }}
                class="group relative w-full flex-row items-center rounded-[9px] text-[16px] leading-[23px] text-surface-elevated-foreground"
              >
                <View class={`relative min-w-0 flex-1 flex-row items-center gap-2 rounded-[9px] py-1.5 pe-8 ps-2 ${selected ? "bg-interactive-hover" : "hover:bg-interactive-hover"}`}>
                  {props.renderOption ? props.renderOption(option) : <Text class="min-w-0 shrink">{option.title}</Text>}
                  <View class={`absolute end-2 size-3.5 items-center justify-center ${selected ? "" : "opacity-0"}`}>
                    <Icon name="check" class="text-foreground" />
                  </View>
                </View>
              </View>
            );
          })}
        </View>
      </Popover>
    );
  }

  return (
    <>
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
        presentation="popover"
        placement={props.side ?? "bottom"}
        align={props.align ?? "center"}
        offset={props.sideOffset ?? 4}
        collisionPadding={COLLISION_PADDING}
        collisionBoundary={boundary() ?? undefined}
        cover={false}
        onChange={({ value: next }) => {
          if (next === null) return;
          own.set(next);
          props.onValueChange?.(next);
        }}
        onOpenChange={({ open }) => {
          closeKeyboardFor(open);
          ownOpen.set(open);
          props.onOpenChange?.(open);
        }}
        popupClass={`relative rounded-xl bg-oc-glass-popover pr-1.5 text-surface-elevated-foreground antialiased backdrop-blur-[22px] dark:backdrop-blur-[26px] transition duration-[251ms] ease-[cubic-bezier(0.26,0.2,0.13,1)] motion-reduce:transition-opacity ${FLOATING_SHADOW} ${DROPDOWN_MENU_ORIGIN[props.side ?? "bottom"][props.align ?? "center"]} ${props.popupClass ?? ""}`}
        popupStyle={popupStyle()}
        popupStartingClass="opacity-0 scale-95"
        popupEndingClass="opacity-0 scale-95 duration-[110ms] ease-in"
        listClass={`p-1 ${props.fitContent ? "" : "w-full"}`}
        listStyle={props.fitContent ? undefined : { minWidth: triggerWidth() }}
        itemClass="group relative w-full flex-row rounded-[9px] text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-surface-elevated-foreground"
        groupClass="w-full"
        renderGroup={(group) => (
          <View class="w-full">
            {groups().indexOf(group.title) > 0 ? (
              <View testID={props.testID ? `${props.testID}-separator-${groups().indexOf(group.title)}` : undefined} class="-mx-1 my-1 h-px bg-border" />
            ) : null}
            <View testID={props.testID ? `${props.testID}-group-${groups().indexOf(group.title)}` : undefined} class="px-2 py-1.5">
              <Text class="self-start text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{group.title}</Text>
            </View>
          </View>
        )}
        renderItem={(entry) => {
          const option = optionOf(entry.value);
          return (
            <View testID={props.testID ? `${props.testID}-item-${entry.value}` : undefined} class={`relative flex-1 flex-row items-center gap-2 rounded-[9px] py-1.5 pe-[1.9375rem] ps-2 ${option?.separated ? "mt-[calc(0.5rem+1px)]" : ""} group-hover:bg-interactive-hover group-focus:bg-interactive-hover group-focus-visible:bg-linear-to-b group-focus-visible:from-interactive-hover group-focus-visible:to-interactive-hover group-disabled:opacity-50`}>
              {option?.separated ? <View class="absolute -inset-x-2 -top-[0.3125rem] h-px bg-border" /> : null}
              <MenuTooltipScope.Provider value={tooltipScope}>
                {fitPopup() ? (
                  <View class="shrink-0 flex-row items-center gap-2" style={contentLimit()} onLayout={({ bounds }) => measure(bounds.size.width)}>
                    {option && props.renderOption ? props.renderOption(option) : <Text class="shrink">{entry.title}</Text>}
                  </View>
                ) : option && props.renderOption ? props.renderOption(option) : <Text class="shrink">{entry.title}</Text>}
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
      {() => measuresWidest() && opened() ? (
        <View accessibilityElementsHidden class="absolute size-0 flex-row overflow-hidden opacity-0 pointer-events-none">
          {widthCandidates().map((option) => (
            <View class="shrink-0 flex-row items-center gap-2 text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]" style={contentLimit()} onLayout={({ bounds }) => measure(bounds.size.width)}>
              {props.renderOption ? props.renderOption(option) : <Text class="shrink-0 whitespace-nowrap">{option.title}</Text>}
            </View>
          ))}
        </View>
      ) : null}
    </>
  );
}
