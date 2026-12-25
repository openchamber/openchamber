import { cleanup, keymap, platform, signal, Text, View, windowSize } from "nsh";
import type { JSX } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { ContextMenu, ContextMenuItem } from "./context-menu";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import type { IconName } from "./icon";

export interface SettingsSidebarItemAction {
  label: string;
  icon?: IconName;
  onClick: () => void;
  destructive?: boolean;
}

export interface SettingsSidebarItemProps {
  title: JSX.Element;
  metadata?: JSX.Element;
  selected?: boolean;
  onSelect: () => void;
  icon?: JSX.Element;
  actions?: SettingsSidebarItemAction[];
  className?: string;
  testID?: string;
  pointerFine?: boolean;
  defaultActionsOpen?: boolean;
}

const touchDevice = platform.idiom === "phone" || platform.idiom === "pad";
const MENU_CLASS = "w-fit min-w-20";

export function SettingsSidebarItem(props: SettingsSidebarItemProps) {
  const contextOpen = signal(false);
  const hasActions = () => Boolean(props.actions?.length);
  const id = (part: string) => props.testID && `${props.testID}-${part}`;
  const rowClass = () => `group relative rounded-[7px] px-1.5 py-0.5 transition-colors duration-200 ${
    props.selected ? "bg-oc-selected text-interactive-selection-foreground" : "hover:bg-interactive-hover"
  } ${props.className ?? ""}`;
  const touch = () => !(props.pointerFine ?? !touchDevice);

  let unbind: (() => void) | undefined;
  const releaseContextKey = () => {
    unbind?.();
    unbind = undefined;
  };
  cleanup(releaseContextKey);

  const actionItems = (Item: typeof DropdownMenuItem, menu: "context" | "dropdown") =>
    props.actions?.map((action, index) => (
      <Item
        testID={id(`${menu}-action-${index}`)}
        accessibilityLabel={action.label}
        onSelect={action.onClick}
        class={action.destructive ? "text-destructive" : undefined}
      >
        {action.icon && (
          <Icon name={action.icon} class={`size-3.5 me-px ${action.destructive ? "text-destructive" : "text-muted-foreground"}`} />
        )}
        <Text>{action.label}</Text>
      </Item>
    ));

  const content = () => (
    <View class="min-w-0 flex-row items-center">
      <View
        testID={id("select")}
        role="button"
        focusable
        onPress={props.onSelect}
        onFocus={() => {
          releaseContextKey();
          if (hasActions()) {
            unbind = keymap.bind("shift+f10", () => {
              if (hasActions()) contextOpen.set(true);
            }, { forFocus: true, overFocused: true });
          }
        }}
        onBlur={releaseContextKey}
        class="min-w-0 max-[1025px]:pointer-coarse:min-h-9 flex-1 rounded-[4px] text-start focus-visible:bg-interactive-hover"
      >
        <View class="min-w-0 flex-row items-center gap-1.5">
          {props.icon}
          {props.title != null && props.title !== "" && props.title !== false ? (
            <Text testID={id("title")} class={`min-w-0 shrink truncate text-start text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-normal ${
              props.selected ? "text-interactive-selection-foreground" : "text-foreground"
            }`}>{props.title}</Text>
          ) : null}
        </View>
        {props.metadata ? (
          <Text testID={id("metadata")} class="min-w-0 truncate py-[3px] -my-[3px] text-start text-[12px] leading-[15px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[20px] text-muted-foreground">
            {props.metadata}
          </Text>
        ) : null}
      </View>
      {hasActions() && touch() ? (
        <DropdownMenu
          testID={id("dropdown")}
          defaultOpen={props.defaultActionsOpen}
          align="end"
          contentClass={MENU_CLASS}
          trigger={
            <Button
              testID={id("more")}
              size="icon"
              variant="ghost"
              accessibilityLabel={t("chat.messageBody.actions.moreActions")}
              class={`size-6 -me-1 transition-opacity focus-visible:bg-interactive-hover ${
                windowSize().width >= 768 ? "opacity-0 transition-opacity group-hover:opacity-100" : "opacity-100"
              }`}
            >
              <Icon name="more" class="size-4" />
            </Button>
          }
        >
          {actionItems(DropdownMenuItem, "dropdown")}
        </DropdownMenu>
      ) : null}
    </View>
  );

  return () => hasActions() ? (
    <ContextMenu
      triggerTestID={props.testID}
      triggerClass={rowClass()}
      trigger={content()}
      testID={id("context")}
      popupClass={MENU_CLASS}
      open={contextOpen()}
      onOpenChange={contextOpen.set}
    >
      {actionItems(ContextMenuItem, "context")}
    </ContextMenu>
  ) : (
    <View testID={props.testID} class={rowClass()}>{content()}</View>
  );
}
