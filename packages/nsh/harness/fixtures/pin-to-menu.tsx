import { host, signal, Text, View } from "nsh";
import { Submenu } from "nsh/base";

import { showLocale, t } from "../../src/lib/i18n";
import {
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DROPDOWN_MENU_SUB_TRIGGER_CLASS,
} from "../../src/ui/dropdown-menu/dropdown-menu";
import { Icon } from "../../src/ui/icon";
import { PinToMenu, type PinToMenuSlots } from "../../src/ui/pin-to-menu";
import { pinListsForFixture, pinToMenuKeys, visiblePinToMenuStates, type PinToMenuState } from "../../src/ui/pin-to-menu.states";
import { probe } from "../probe";

function MenuState({ state }: { state: PinToMenuState }) {
  const { id, group, width, x, y, direction, iconSpacing } = state;
  const parentOpen = signal(state.parentOpen ?? false);
  const submenuOpen = signal(state.open ?? false);
  const pinLists = pinListsForFixture(group);
  const slots: PinToMenuSlots = {
    Sub: (props) => (
      <Submenu
        disabled={state.disabled}
        open={state.open ? submenuOpen() : undefined}
        onOpenChange={state.open ? ({ open }) => submenuOpen.set(open) : undefined}
        offset={-4}
        trigger={props.trigger}
      >
        {props.children}
      </Submenu>
    ),
    SubTrigger: (props) => (
      <View
        testID={props.testID}
        accessibilityLabel={props.accessibilityLabel}
        disabled={state.disabled}
        class={`${DROPDOWN_MENU_SUB_TRIGGER_CLASS} ${props.className ?? ""}`}
      >
        {props.children}
        <Icon name="arrow-right-s" class={`ms-auto size-3.5 text-muted-foreground rtl:-scale-x-100 ${iconSpacing ? "me-1" : ""}`} />
      </View>
    ),
    SubContent: (props) => props.children,
    Item: (props) => (
      <DropdownMenuItem
        testID={props.testID}
        class={props.className}
        accessibilityLabel={props.accessibilityLabel}
        onSelect={props.onClick}
      >
        {props.children}
      </DropdownMenuItem>
    ),
    Separator: DropdownMenuSeparator,
  };
  const recordPin = (list: string | null) => {
    probe(`${id}:pin`)();
    probe(`${id}:pin:${list ?? "null"}`)();
  };

  return (
    <View testID={`${id}-frame`} class="absolute h-7 items-stretch" style={{ width, left: x, top: y, direction }}>
      <DropdownMenu
        open={parentOpen()}
        onOpenChange={(next) => {
          if (!next) submenuOpen.set(false);
          parentOpen.set(next);
        }}
        contentClass="min-w-[180px]"
        trigger={
          <View
            testID={`${id}-parent`}
            role="button"
            accessibilityLabel={t(pinToMenuKeys.parent)}
            style={{ width }}
            class="h-7 items-center justify-center rounded-md text-[13.5px] leading-[20px]"
          >
            <Text>{t(pinToMenuKeys.parent)}</Text>
          </View>
        }
      >
        <PinToMenu
          slots={slots}
          testID={id}
          current={state.current}
          pinLists={group === "empty" ? undefined : pinLists}
          canCreateList={group === "empty" ? undefined : group !== "section-limit" && group !== "list-limit"}
          triggerClassName={iconSpacing ? "[&>svg]:me-1" : undefined}
          itemClassName={iconSpacing ? "[&>svg]:me-1" : undefined}
          onPin={recordPin}
          onUnpin={probe(`${id}:unpin`)}
          requestNewPinList={(pin) => {
            probe(`${id}:request`)();
            if (host.params.creation === "complete") pin("created");
          }}
        />
      </DropdownMenu>
    </View>
  );
}

export function PinToMenuFixture() {
  const unit = String(host.params.unit ?? "");
  const states = visiblePinToMenuStates(unit).filter((state) => !host.params.state || state.id === host.params.state);
  const translated = unit === "pin-to-menu-arabic";
  const ready = signal(!translated);
  if (translated) void showLocale("ar").then((loaded) => ready.set(loaded));
  return (
    <View testID="fixture" class="self-start w-[1080px] h-[768px] bg-background text-foreground antialiased">
      {ready() ? states.map((state) => <MenuState state={state} />) : null}
    </View>
  );
}
