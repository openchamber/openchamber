import { Text, View, windowSize } from "nsh";
import type { JSX } from "nsh";

import { formatEffortLabel } from "@/components/chat/mobileControlsUtils";

import { t } from "../lib/i18n";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import type { DropdownMenuProps } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { PICKER_SECTION_HEADER_CLASS } from "./mobile-sheet-list/mobile-sheet-list";
import { Tooltip } from "./tooltip";

export type ThinkingLevelMenuProps = {
  variants: string[];
  value: string | undefined;
  onSelect: (variant: string | undefined) => void;
  trigger: JSX.Element;
  triggerIsButton?: boolean;
  contentProps?: Pick<DropdownMenuProps, "side" | "align"> & { alignOffset?: number; portalToBody?: boolean };
  tooltip?: JSX.Element;
  keyHints?: { shortcut?: string };
  defaultOpen?: boolean;
  testID?: string;
};

export function ThinkingLevelMenu(props: ThinkingLevelMenuProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const menu = () => (
    <DropdownMenu
      testID={id("popup")}
      trigger={props.trigger}
      defaultOpen={props.defaultOpen}
      side={props.contentProps?.side}
      align={props.contentProps?.align ?? "start"}
      alignOffset={props.contentProps?.alignOffset}
      portalToBody={props.contentProps?.portalToBody}
      contentClass={`w-max min-w-[10rem] max-w-[${Math.max(160, windowSize().width - 32)}px]`}
    >
      <View testID={id("heading")} class={PICKER_SECTION_HEADER_CLASS}>
        <Text>{t("chat.modelControls.thinking")}</Text>
      </View>
      {[undefined, ...props.variants].map((option, index) => {
        const label = () => option ? formatEffortLabel(option) : t("chat.modelControls.default");
        return (
          <DropdownMenuItem
            testID={id(`option-${index}`)}
            class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]"
            accessibilityLabel={label()}
            onSelect={() => props.onSelect(option)}
          >
            <Text class="min-w-0 flex-1 truncate font-medium lowercase text-surface-elevated-foreground">
              {label()}
            </Text>
            {option === props.value ? <Icon testID={id(`check-${index}`)} name="check" class="size-4 shrink-0 text-inherit" /> : null}
          </DropdownMenuItem>
        );
      })}
      {props.keyHints ? (
        <View
          testID={id("hints")}
          class="-mx-1 -mb-1 mt-1 flex-row items-center gap-4 overflow-hidden whitespace-nowrap border-t border-oc-edge-muted px-3 pt-1 pb-1.5 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground"
        >
          <Text class="shrink-0">{t("chat.modelControls.keyboardHintNavigate")}</Text>
          {props.keyHints.shortcut ? (
            <Text class="shrink-0">{t("chat.modelControls.keyboardHintSwitchThinking", { shortcut: props.keyHints.shortcut })}</Text>
          ) : null}
        </View>
      ) : null}
    </DropdownMenu>
  );

  return () => props.tooltip ? (
    <Tooltip testID={id("tooltip")} side="top" delay={600} content={props.tooltip}>
      {menu}
    </Tooltip>
  ) : menu();
}
