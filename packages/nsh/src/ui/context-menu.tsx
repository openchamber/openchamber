import { cleanup, keymap, signal, Text, View } from "nsh";
import type { JSX } from "nsh";
import { ContextMenu as BaseContextMenu, MenuItem, MenuSeparator, Submenu } from "nsh/base";

import { FLOATING_SHADOW, FloatingEdges } from "./elevation";
import { Icon } from "./icon";
import type { IconName } from "./icon";

export const MENU_POPUP_CLASS = `relative translate-x-[2px] min-w-[128px] overflow-visible rounded-[12px] text-surface-elevated-foreground antialiased backdrop-blur-[22px] dark:backdrop-blur-[26px] ${FLOATING_SHADOW} transition duration-[150ms] ease-out`;
export const MENU_POPUP_STARTING_CLASS = "opacity-0 scale-95";
export const MENU_POPUP_ENDING_CLASS = "opacity-0 scale-95";
export const MENU_POPUP_STYLE = { maskImage: "linear-gradient(#000, #000)" };

export const MENU_ITEM_CLASS =
  "relative mx-1 flex-row items-center gap-2 rounded-[9px] px-2 py-1 text-[13.5px] leading-[20px] focus:bg-interactive-hover hover:bg-interactive-hover data-destructive:text-destructive data-destructive:hover:bg-menu-destructive-hover disabled:opacity-50";

export function MenuSurface(props: { testID?: string }) {
  return (
    <>
      <View testID={props.testID} class="pointer-events-none absolute inset-0 rounded-[12px] bg-oc-glass-popover" />
      <FloatingEdges radius={12} />
      <View class="h-1" />
    </>
  );
}

export function MenuEnd() {
  return <View class="h-1" />;
}

export const MENU_SEPARATOR_CLASS = "my-0.5 h-px bg-border";

export type ContextMenuProps = {
  trigger: JSX.Element;
  children?: JSX.Element;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
  class?: string;
  popupClass?: string;
  triggerClass?: string;
  triggerTestID?: string;
  testID?: string;
};

export function ContextMenu(props: ContextMenuProps) {
  const own = signal(false);
  const open = () => props.open ?? own();
  let unbind: (() => void) | undefined;
  cleanup(() => unbind?.());
  const setOpen = (next: boolean) => {
    if (props.open === undefined) own.set(next);
    props.onOpenChange?.(next);
  };
  return (
    <BaseContextMenu
      open={open()}
      disabled={props.disabled}
      offset={-5}
      onOpenChange={({ open: next }) => setOpen(next)}
      popupClass={`${MENU_POPUP_CLASS} ${props.popupClass ?? ""}`}
      popupStyle={MENU_POPUP_STYLE}
      popupStartingClass={MENU_POPUP_STARTING_CLASS}
      popupEndingClass={MENU_POPUP_ENDING_CLASS}
      trigger={
        <View
          testID={props.triggerTestID}
          focusable
          class={props.triggerClass}
          onFocus={() => {
            unbind?.();
            unbind = keymap.bind("shift+f10", () => {
              if (!props.disabled) setOpen(true);
            }, { forFocus: true });
          }}
          onBlur={() => {
            unbind?.();
            unbind = undefined;
          }}
        >
          {props.trigger}
        </View>
      }
    >
      <MenuSurface testID={props.testID} />
      {props.children}
      <MenuEnd />
    </BaseContextMenu>
  );
}

export type ContextMenuItemProps = {
  label: string;
  icon?: IconName;
  iconClass?: string;
  onSelect?: () => void;
  disabled?: boolean;
  destructive?: boolean;
  trailing?: JSX.Element;
  testID?: string;
};

function ItemContent(props: { label: string; icon?: IconName; iconClass?: string; destructive?: boolean; testID?: string }) {
  return (
    <>
      {props.icon ? (
        <Icon
          name={props.icon}
          class={`size-3.5 ${props.destructive ? "text-destructive" : props.iconClass ?? "text-muted-foreground"}`}
        />
      ) : null}
      <Text testID={props.testID ? `${props.testID}-label` : undefined}>{props.label}</Text>
    </>
  );
}

export function ContextMenuItem(props: ContextMenuItemProps) {
  return (
    <MenuItem
      testID={props.testID}
      disabled={props.disabled}
      destructive={props.destructive}
      onSelect={() => props.onSelect?.()}
      class={MENU_ITEM_CLASS}
    >
      <ItemContent {...props} />
      {props.trailing}
    </MenuItem>
  );
}

export function ContextMenuSeparator(props: { testID?: string }) {
  return <MenuSeparator testID={props.testID} class={MENU_SEPARATOR_CLASS} />;
}

export type ContextMenuSubProps = {
  label: string;
  icon?: IconName;
  disabled?: boolean;
  children?: JSX.Element;
  testID?: string;
};

export function ContextMenuSub(props: ContextMenuSubProps) {
  return (
    <Submenu
      disabled={props.disabled}
      trigger={
        <View testID={props.testID} class={`${MENU_ITEM_CLASS} ${props.disabled ? "opacity-50" : ""}`}>
          <ItemContent label={props.label} icon={props.icon} testID={props.testID} />
          <Icon name="arrow-right-s" class="ms-auto size-3.5 text-muted-foreground" />
        </View>
      }
    >
      <MenuSurface />
      {props.children}
      <MenuEnd />
    </Submenu>
  );
}
