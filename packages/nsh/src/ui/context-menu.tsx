import { cleanup, inputModality, keymap, platform, signal, View } from "nsh";
import type { JSX, ViewProps, ViewRef } from "nsh";
import { ContextMenu as BaseContextMenu } from "nsh/base";
import type { Align, Placement } from "nsh/base";

import {
  DROPDOWN_MENU_ORIGIN,
  DROPDOWN_MENU_POPUP_CLASS,
  DROPDOWN_MENU_POPUP_ENDING_CLASS,
  DROPDOWN_MENU_POPUP_STARTING_CLASS,
  DropdownMenuItem,
  DropdownMenuNavigation,
  DropdownMenuSeparator,
  DropdownMenuSub,
} from "./dropdown-menu/dropdown-menu";
import type { DropdownOpenChangeReason } from "./dropdown-menu/dropdown-menu";
import { holdAreaWhileOpen } from "./dropdown-menu/menu-held-area";
import { keepButtonFocusThroughPress } from "./press-focus";
import { MenuTooltipScope, useMenuWindowDismiss } from "./dropdown-menu/menu-window-dismiss";

export type ContextMenuOpenChangeReason = DropdownOpenChangeReason;

type MenuKeyEvents = Required<Pick<ViewProps, "onFocusIn" | "onFocusOut" | "onKeyDown">>;

export type ContextMenuProps = {
  trigger?: JSX.Element;
  renderTrigger?: (events: MenuKeyEvents) => JSX.Element;
  children?: JSX.Element;
  open?: boolean;
  onOpenChange?: (open: boolean, reason: ContextMenuOpenChangeReason) => void;
  disabled?: boolean;
  class?: string;
  popupClass?: string;
  alignOffset?: number;
  triggerClass?: string;
  triggerTestID?: string;
  triggerFocusable?: boolean;
  onPointerOpen?: () => void;
  testID?: string;
};

function MenuFocusOnKeyboardOpen(props: { fromKeyboard: () => boolean; children?: JSX.Element }) {
  const focusable = signal(false);
  let node: ViewRef | undefined;
  let settled = false;
  return (
    <View
      ref={(view) => { node = view; }}
      focusable={focusable()}
      onFocusIn={() => {
        if (settled) return;
        settled = true;
        if (!props.fromKeyboard()) return;
        focusable.set(true);
        const focusMenuOnceItemHasNotedItsFocus = () => node?.focus();
        queueMicrotask(focusMenuOnceItemHasNotedItsFocus);
      }}
      onBlur={() => focusable.set(false)}
      class="shrink-0 focus-visible:outline-none"
    >
      {props.children}
    </View>
  );
}

const KEYBOARD_INSET = 8;
const appBindsMenuKey = platform.os === "macos" || platform.os === "windows";
const arrivals: (() => void)[] = [];

function bindInnermostLast(bind: () => void): void {
  if (arrivals.push(bind) > 1) return;
  queueMicrotask(() => {
    for (const next of arrivals.splice(0).reverse()) next();
  });
}

export function ContextMenu(props: ContextMenuProps) {
  const own = signal(false);
  const open = () => props.open ?? own();
  const setOpen = (next: boolean, reason: ContextMenuOpenChangeReason) => {
    if (props.open === undefined) own.set(next);
    props.onOpenChange?.(next, reason);
  };
  const tooltipScope = useMenuWindowDismiss(open, () => setOpen(false, "windowBlur"));
  holdAreaWhileOpen(open);
  let byPointer = false;
  let opensAtMiddle = false;
  const noteKey: MenuKeyEvents["onKeyDown"] = ({ key }) => { opensAtMiddle = platform.os === "web" && key === "ContextMenu"; };
  const besidePointer = signal(true);
  const landed = signal<Align>("start");
  let unbind: (() => void) | undefined;
  let focusWithin = false;
  const focusStaysInside = () => props.triggerFocusable !== true;
  const releaseMenuKey = () => {
    focusWithin = false;
    unbind?.();
    unbind = undefined;
  };
  const bindMenuKey = () => {
    if (!appBindsMenuKey) return;
    releaseMenuKey();
    focusWithin = true;
    bindInnermostLast(() => {
      if (!focusWithin || unbind) return;
      unbind = keymap.bind("shift+f10", () => {
        if (props.disabled) return;
        besidePointer.set(false);
        setOpen(true, "contextMenu");
      }, { forFocus: true });
    });
  };
  cleanup(releaseMenuKey);
  return (
    <BaseContextMenu
      testID={props.testID}
      class={props.class}
      open={open()}
      disabled={props.disabled}
      presentation="popover"
      offset={-5}
      alignOffset={props.alignOffset ?? 2}
      anchorInset={besidePointer() ? null : KEYBOARD_INSET}
      margin={5}
      collisionSide="shift"
      collisionAlign="flip"
      onPosition={(event: { placement: Placement; align?: Align }) => landed.set(event.align ?? "start")}
      onOpenChange={({ open: next, reason }) => {
        if (next) {
          byPointer = inputModality() !== "keyboard";
          besidePointer.set(byPointer || opensAtMiddle);
          if (byPointer) props.onPointerOpen?.();
        }
        if (!next && reason === "pressOutside") keepButtonFocusThroughPress();
        setOpen(next, reason);
      }}
      onClose={() => {
        byPointer = false;
      }}
      popupClass={`${DROPDOWN_MENU_POPUP_CLASS} ${DROPDOWN_MENU_ORIGIN.bottom[landed()]} ${props.popupClass ?? ""}`}
      popupStartingClass={DROPDOWN_MENU_POPUP_STARTING_CLASS}
      popupEndingClass={DROPDOWN_MENU_POPUP_ENDING_CLASS}
      trigger={props.renderTrigger ? props.renderTrigger({ onFocusIn: bindMenuKey, onFocusOut: releaseMenuKey, onKeyDown: noteKey }) : (
        <View
          testID={props.triggerTestID}
          focusable={props.triggerFocusable === true}
          class={props.triggerClass}
          onFocus={() => { if (!focusStaysInside()) bindMenuKey(); }}
          onBlur={releaseMenuKey}
          onFocusIn={() => { if (focusStaysInside()) bindMenuKey(); }}
          onFocusOut={releaseMenuKey}
          onKeyDown={noteKey}
        >
          {props.trigger}
        </View>
      )}
    >
      <MenuTooltipScope.Provider value={tooltipScope}>
        <DropdownMenuNavigation open={open}>
          <MenuFocusOnKeyboardOpen fromKeyboard={() => !byPointer}>{props.children}</MenuFocusOnKeyboardOpen>
        </DropdownMenuNavigation>
      </MenuTooltipScope.Provider>
    </BaseContextMenu>
  );
}

export const ContextMenuItem = DropdownMenuItem;
export const ContextMenuSeparator = DropdownMenuSeparator;
export const ContextMenuSub = DropdownMenuSub;
