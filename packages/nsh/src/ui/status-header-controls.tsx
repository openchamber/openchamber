import type { GuestStatusControl } from "@openchamber/sdk";
import { cleanup, computed, inputModality, signal, Text, View } from "nsh";
import type { GestureResponderEvent } from "nsh";

import { Button } from "./button";
import { DropdownMenu, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { longPressTooltip } from "./row-tooltip";
import { TooltipContent } from "./tooltip";
import { registerWorkStatusPopup } from "./work-status-toggles";

type Props = {
  controls: readonly GuestStatusControl[];
  layout: "inline" | "below";
  touch: boolean;
  onActivate: (id: string, value?: string) => void;
  testID?: string;
};

function HeaderControl(props: Pick<Props, "onActivate" | "touch" | "testID"> & { control: GuestStatusControl }) {
  const select = computed(() => props.control.kind === "select" ? props.control : undefined);
  const isSelect = computed(() => select() !== undefined);
  const hasMenu = computed(() => isSelect() && !props.control.disabled);
  const menuOpen = signal(false);
  // The menu is a popup the card opened: a press anywhere in its box keeps the card open.
  const popup = registerWorkStatusPopup(menuOpen);
  cleanup(popup.remove);
  const keyboardHint = signal(false);
  const held = longPressTooltip();
  const holding = signal(false);
  let holdTimer: number | undefined;
  let startX = 0;
  let startY = 0;
  let suppressPress = false;
  cleanup(() => clearTimeout(holdTimer));
  const showHeld = () => {
    holding.set(true);
    suppressPress = true;
  };
  const beginHold = (event: GestureResponderEvent) => {
    clearTimeout(holdTimer);
    suppressPress = false;
    startX = event.pageX;
    startY = event.pageY;
    holdTimer = setTimeout(showHeld, 600);
  };
  const endHold = () => {
    clearTimeout(holdTimer);
    if (holding()) held.onLongPress();
    holding.set(false);
  };
  const label = computed(() => {
    const control = select();
    return control ? control.options.find(option => option.value === control.value)?.label ?? control.value : props.control.label;
  });
  const id = () => props.testID && `${props.testID}-${props.control.id}`;
  const trigger = () => (
    <Button
      testID={id()}
      variant="ghost"
      size="xs"
      disabled={props.control.disabled}
      accessibilityLabel={isSelect() ? `${props.control.label}: ${label()}` : props.control.label}
      onPress={isSelect() ? undefined : () => {
        keyboardHint.set(false);
        if (!suppressPress) props.onActivate(props.control.id);
        suppressPress = false;
      }}
      class={`focus-visible:bg-btn-ghost-bg-hover ${props.touch ? "h-9 max-w-[8rem] px-3" : "max-w-[5rem]"} ${isSelect() ? "px-1.5" : ""}`}
    >
      <Text testID={id() && `${id()}-label`} class="min-w-0 shrink overflow-hidden" style={{ numberOfLines: 1, textOverflow: "ellipsis", writingDirection: "auto" }}>
        {label()}
      </Text>
      {isSelect() ? <Icon name="arrow-down-s" testID={id() && `${id()}-arrow`} class="size-3" /> : null}
    </Button>
  );
  return (
    <View class={`min-w-0 items-start ${props.touch ? "" : "pt-[0.09375rem]"}`}>
      <View
        testID={id() && `${id()}-anchor`}
        class="self-start max-w-full"
        onFocusIn={() => keyboardHint.set(inputModality() === "keyboard")}
        onFocusOut={() => keyboardHint.set(false)}
        delayLongPress={600}
        onTouchStartCapture={props.touch ? beginHold : undefined}
        onTouchMoveCapture={props.touch ? event => {
          if (Math.abs(event.pageX - startX) > 10 || Math.abs(event.pageY - startY) > 10) clearTimeout(holdTimer);
        } : undefined}
        onTouchEndCapture={props.touch ? endHold : undefined}
        onTouchCancelCapture={props.touch ? endHold : undefined}
        onLongPress={props.touch ? () => {
          suppressPress = true;
          held.onLongPress();
        } : undefined}
        tooltip={
          <TooltipContent
            side="top"
            sideOffset={6}
            testID={props.testID && `${props.testID}-tooltip`}
            open={menuOpen() ? false : (keyboardHint() && inputModality() === "keyboard") || holding() || held.open()}
          >
            <Text>{props.control.label}</Text>
          </TooltipContent>
        }
      >
        {hasMenu() ? (
          <DropdownMenu
            align="end"
            open={menuOpen()}
            onOpenChange={open => {
              if (!open || !suppressPress) menuOpen.set(open);
              suppressPress = false;
            }}
            trigger={trigger()}
            onPosition={({ bounds }) => popup.setBounds(bounds)}
          >
            <DropdownMenuRadioGroup
              value={select()?.value ?? null}
              onValueChange={value => props.onActivate(props.control.id, value)}
            >
              <Each of={select()?.options ?? []} key={option => option.value}>
                {option => (
                  <DropdownMenuRadioItem
                    testID={id() && `${id()}-option-${option().value}`}
                    value={option().value}
                    label={option().label}
                    truncate
                  />
                )}
              </Each>
            </DropdownMenuRadioGroup>
          </DropdownMenu>
        ) : trigger()}
      </View>
    </View>
  );
}

export function StatusHeaderControls(props: Props) {
  return (
    <View testID={props.testID} class={props.layout === "below" ? "self-stretch grid grid-cols-2 gap-1 px-1 pb-1" : "shrink-0 flex-row items-center gap-1"}>
      <Each of={props.controls} key={control => control.id}>
        {control => <HeaderControl control={control()} testID={props.testID} touch={props.touch} onActivate={props.onActivate} />}
      </Each>
    </View>
  );
}
