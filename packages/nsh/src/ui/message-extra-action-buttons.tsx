import { cleanup, computed, effect, inputModality, keymap, platform, signal, Text, View } from "nsh";
import type { JSX, PointerType } from "nsh";

import { t } from "../lib/i18n";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { TooltipContent } from "./tooltip";

export type MessageExtraAction = {
  id: string;
  label: string;
  icon: JSX.Element;
  onSelect: () => void;
};

export type MessageExtraActionButtonsProps = {
  actions?: MessageExtraAction[];
  defaultOpen?: boolean;
  testID?: string;
};

function ActionMenu(props: MessageExtraActionButtonsProps) {
  const open = signal(props.defaultOpen ?? false);
  const hint = signal<"native" | "keyboard" | "touch" | null>(null);
  const pointer = signal<PointerType | null>(null);
  const label = () => t("chat.messageBody.actions.moreActions");
  let hintTimer: ReturnType<typeof setTimeout> | undefined;

  cleanup(() => clearTimeout(hintTimer));
  const dismissHint = () => {
    clearTimeout(hintTimer);
    hint.set(null);
  };
  const canLongPress = () => {
    const type = pointer();
    return type ? type !== "mouse" : platform.idiom === "phone" || platform.idiom === "pad";
  };
  const showTouchHint = () => {
    if (!open()) hint.set("touch");
  };
  const endTouch = () => {
    if (hint() !== "touch") return;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(dismissHint, 1600);
  };

  effect(() => {
    if (hint()) return keymap.bind("escape", dismissHint);
  });

  return (
    <DropdownMenu
      align="end"
      open={open()}
      onOpenChange={(next) => {
        open.set(next);
        if (next) dismissHint();
      }}
      trigger={
        <View
          testID={props.testID}
          role="button"
          accessibilityLabel={label()}
          accessibilityState={{ expanded: open() }}
          class={`size-6 shrink-0 items-center justify-center rounded-[7px] bg-transparent text-muted-foreground hover:text-foreground ${FOCUS_FILL}`}
          onFocus={() => {
            if (inputModality() === "keyboard" && !open()) hint.set("keyboard");
          }}
          onBlur={() => {
            if (hint() === "keyboard") hint.set(null);
          }}
          onTouchStart={(event) => {
            event.stopPropagation();
            pointer.set(event.pointerType);
            dismissHint();
          }}
          onTouchCancel={endTouch}
          onPressUp={endTouch}
          delayLongPress={600}
          onLongPress={canLongPress() ? showTouchHint : undefined}
          tooltip={
            <TooltipContent
              testID={props.testID ? `${props.testID}-tooltip` : undefined}
              sideOffset={6}
              open={hint() !== null}
              disabled={open()}
              onOpenChange={(shown) => {
                if (!open() && (hint() === null || hint() === "native")) hint.set(shown ? "native" : null);
              }}
            >
              <Text>{label()}</Text>
            </TooltipContent>
          }
        >
          <Icon name="apps" class="size-4" />
        </View>
      }
    >
      {props.actions?.map((action) => (
        <DropdownMenuItem
          testID={props.testID ? `${props.testID}-action-${action.id}` : undefined}
          accessibilityLabel={action.label}
          class="text-[12.5px] leading-[18px]"
          onSelect={() => action.onSelect()}
        >
          <View class="min-w-0 shrink flex-row items-center gap-2">
            <View class="size-4 shrink-0 items-center justify-center">{action.icon}</View>
            <Text class="min-w-0 shrink truncate">{action.label}</Text>
          </View>
        </DropdownMenuItem>
      ))}
    </DropdownMenu>
  );
}

export function MessageExtraActionButtons(props: MessageExtraActionButtonsProps) {
  const hasActions = computed(() => Boolean(props.actions?.length));
  return () => (hasActions() ? <ActionMenu {...props} /> : null);
}
