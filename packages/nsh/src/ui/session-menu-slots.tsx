import { cleanup, context, signal, View } from "nsh";
import type { JSX, ViewProps } from "nsh";
import { MenuSeparator, Submenu } from "nsh/base";
import type { SubmenuProps } from "nsh/base";

import { ContextMenuItem } from "./context-menu";
import {
  DROPDOWN_MENU_SUB_ALIGN_OFFSET,
  DROPDOWN_MENU_SUB_POPUP_CLASS,
  DROPDOWN_MENU_SUB_TRIGGER_CLASS,
  DropdownMenuItem,
  DropdownMenuNavigation,
} from "./dropdown-menu/dropdown-menu";
import type { DropdownMenuItemProps } from "./dropdown-menu/dropdown-menu";
import { useMenuDisabledReason } from "./dropdown-menu/menu-availability";
import { Icon } from "./icon";
import { useSessionMenuItemHint } from "./session-menu-item-hint";

type SlotProps = {
  children?: JSX.Element;
  className?: string;
  class?: string;
  testID?: string;
  "data-testid"?: string;
};

type ItemProps = SlotProps & Omit<DropdownMenuItemProps, keyof SlotProps> & {
  "aria-label"?: string;
  closeOnClick?: boolean;
  onClick?: () => void;
};

type RootProps = {
  children?: JSX.Element;
  trigger?: JSX.Element;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean, details: Parameters<NonNullable<SubmenuProps["onOpenChange"]>>[0]) => void;
};

type TriggerProps = SlotProps & {
  disabled?: boolean;
  inset?: boolean;
  "aria-label"?: string;
  /** The item's hint, on the trigger itself: `Submenu` makes the trigger's root the menu item. */
  hint?: string | null;
  ref?: ViewProps["ref"];
};

type ContentProps = SlotProps & Pick<ViewProps, "style" | "ref">;
type SeparatorProps = Omit<ContentProps, "children">;

export type SessionMenuSlots = {
  Item: (props: ItemProps) => JSX.Element;
  Separator: (props: SeparatorProps) => JSX.Element;
  Sub: (props: RootProps) => JSX.Element;
  SubTrigger: (props: TriggerProps) => JSX.Element;
  SubContent: (props: ContentProps) => JSX.Element;
};

const slotClass = (props: SlotProps) => [props.className, props.class].filter(Boolean).join(" ");
const slotID = (props: SlotProps) => props.testID ?? props["data-testid"];

function itemSlot(Item: typeof DropdownMenuItem, dropdown: boolean): SessionMenuSlots["Item"] {
  return (props) => (
    <Item
      testID={slotID(props)}
      class={slotClass(props)}
      label={props.children === undefined ? props.label : undefined}
      icon={props.icon}
      variant={dropdown ? props.variant ?? "default" : "default"}
      inset={dropdown && props.inset}
      disabled={props.disabled}
      closeOnSelect={props.closeOnClick ?? props.closeOnSelect}
      accessibilityLabel={props["aria-label"] ?? props.accessibilityLabel}
      onSelect={() => {
        props.onClick?.();
        if (dropdown || !props.onClick) props.onSelect?.();
      }}
    >
      {props.children}
    </Item>
  );
}

function Separator(props: SeparatorProps) {
  return <MenuSeparator testID={slotID(props)} ref={props.ref} style={props.style} class={`-mx-1 my-0.5 h-px bg-border ${slotClass(props)}`} />;
}

type SubParts = {
  open: () => boolean;
  setDisabled: (read: () => boolean) => void;
  setContent: (content: ContentProps | null) => void;
};

const Parts = context<SubParts | null>(null);

function ContentView(props: ContentProps) {
  const focused = signal(false);
  return (
    <View
      testID={slotID(props)}
      style={props.style}
      ref={props.ref}
      onFocusIn={() => focused.set(true)}
      onFocusOut={() => focused.set(false)}
    >
      <DropdownMenuNavigation open={focused}>{props.children}</DropdownMenuNavigation>
    </View>
  );
}

function Sub(props: RootProps) {
  const initiallyOpen = props.defaultOpen === true;
  const opened = signal(initiallyOpen);
  const disabled = signal<() => boolean>(() => false);
  const content = signal<ContentProps | null>(null);
  const contentClass = () => {
    const slot = content();
    return slot ? slotClass(slot) : "";
  };
  const parts: SubParts = {
    open: () => props.open ?? opened(),
    setDisabled: (read) => disabled.set(read),
    setContent: (next) => content.set(next),
  };
  return (
    <Parts.Provider value={parts}>
      <Submenu
        open={props.open ?? (initiallyOpen ? opened() : undefined)}
        disabled={disabled()()}
        offset={-4}
        alignOffset={DROPDOWN_MENU_SUB_ALIGN_OFFSET}
        popupClass={`${DROPDOWN_MENU_SUB_POPUP_CLASS} ${contentClass()}`}
        onOpenChange={(details) => {
          opened.set(details.open);
          props.onOpenChange?.(details.open, details);
        }}
        trigger={props.trigger === undefined ? props.children : <>{props.trigger}{props.children}</>}
      >
        {() => {
          const slot = content();
          return slot && <ContentView {...slot} />;
        }}
      </Submenu>
    </Parts.Provider>
  );
}

function SubTrigger(props: TriggerProps, dropdown: boolean) {
  const parts = Parts();
  const reason = useMenuDisabledReason();
  const disabled = () => Boolean(reason()) || props.disabled === true;
  parts?.setDisabled(disabled);
  cleanup(() => parts?.setDisabled(() => false));
  const hint = useSessionMenuItemHint(() => props.hint ?? "");
  return (
    <View
      ref={props.ref}
      testID={slotID(props)}
      class={`${DROPDOWN_MENU_SUB_TRIGGER_CLASS} ${dropdown && props.inset ? "ps-8" : ""} ${slotClass(props)}`}
      role="menuitem"
      accessibilityLabel={props["aria-label"]}
      accessibilityState={{ disabled: disabled(), expanded: parts?.open() ?? false }}
      delayLongPress={props.hint ? hint.delayLongPress : undefined}
      onLongPress={props.hint ? hint.onLongPress() : undefined}
      tooltip={props.hint ? hint.tooltip() : undefined}
    >
      {props.children}
      <Icon name="arrow-right-s" class={`ms-auto size-3.5 text-muted-foreground rtl:-scale-x-100 ${slotClass(props).includes("[&>svg]:me-1") ? "me-1" : ""}`} />
    </View>
  );
}

function SubContent(props: ContentProps) {
  const parts = Parts();
  parts?.setContent(props);
  cleanup(() => parts?.setContent(null));
  return null;
}

export const dropdownSessionMenuSlots: SessionMenuSlots = {
  Item: itemSlot(DropdownMenuItem, true),
  Separator,
  Sub,
  SubTrigger: (props) => SubTrigger(props, true),
  SubContent,
};

export const contextSessionMenuSlots: SessionMenuSlots = {
  Item: itemSlot(ContextMenuItem, false),
  Separator,
  Sub,
  SubTrigger: (props) => SubTrigger(props, false),
  SubContent,
};
