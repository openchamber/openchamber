import { effect, Image, inputModality, keymap, signal, Text, View } from "nsh";

import { NumberFormat } from "../lib/i18n/intl";
import { cx } from "./class-names";
import { FOCUS_FILL } from "./focus";
import { icons } from "./icons";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

export type ChangesGroupHeaderProps = {
  title: string;
  count: number;
  actionSymbol: "+" | "-";
  actionAllLabel: string;
  collapsed: boolean;
  isFirst: boolean;
  alwaysTree: boolean;
  nestedInRepositories: boolean;
  isMobile?: boolean;
  headerBackgroundClassName: string;
  rowPaddingClassName: string;
  onActionAll: () => void;
  onToggleCollapsed: () => void;
  treeViewportWidth?: number;
  testID?: string;
};

const MICRO = "text-[12px] leading-[17px]";
const PHONE_TEXT = "text-[16px] leading-[23px]";
const countFormat = new NumberFormat("en-US", { useGrouping: false, maximumSignificantDigits: 21 });

export function ChangesGroupHeader(props: ChangesGroupHeaderProps) {
  const nested = () => props.nestedInRepositories;
  const iconAction = () => nested() || props.alwaysTree;
  const count = () => countFormat.format(props.count);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const tooltipShowing = signal(false);
  const keyboardTooltip = signal(false);
  const tooltipDismissed = signal(false);
  effect(() => {
    if ((tooltipShowing() || keyboardTooltip()) && !tooltipDismissed()) {
      return keymap.bind("escape", () => {
        keyboardTooltip.set(false);
        tooltipDismissed.set(true);
      }, { when: "always" });
    }
  });

  return (
    <View
      testID={props.testID}
      class={cx(
        "flex-row items-center",
        nested()
          ? "gap-1.5 py-1 ps-4 pe-2"
          : ["sticky top-0 z-10 gap-2 py-2", props.headerBackgroundClassName, props.rowPaddingClassName, !props.isFirst && "mt-1 border-t border-oc-edge-muted"],
        props.alwaysTree && "sticky start-0",
      )}
      style={props.alwaysTree ? { width: props.treeViewportWidth ?? "100%" } : undefined}
    >
      <Tooltip
        testID={id("tooltip")}
        sideOffset={8}
        triggerClass="shrink-0"
        content={<Text>{props.actionAllLabel}</Text>}
        open={tooltipDismissed() ? false : keyboardTooltip() ? true : undefined}
        onOpenChange={tooltipShowing.set}
      >
        <TooltipPressable
          testID={id("action")}
          role="button"
          accessibilityLabel={props.actionAllLabel}
          onPress={() => {
            keyboardTooltip.set(false);
            props.onActionAll();
          }}
          onFocus={() => {
            if (inputModality() === "keyboard") {
              tooltipDismissed.set(false);
              keyboardTooltip.set(true);
            }
          }}
          onBlur={() => keyboardTooltip.set(false)}
          onMouseLeave={() => tooltipDismissed.set(false)}
          class={cx(
            "shrink-0 items-center justify-center rounded-[4px] text-muted-foreground hover:text-foreground",
            FOCUS_FILL,
            nested() && "focus-visible:bg-interactive-hover",
            props.isMobile ? "size-9" : !nested() && props.alwaysTree ? "size-6" : "size-5",
          )}
        >
          {iconAction() ? (
            <Image
              testID={id("action-icon")}
              src={icons[props.actionSymbol === "+" ? "add" : "subtract"]}
              class="size-3.5 shrink-0 tint-current"
              accessibilityElementsHidden
            />
          ) : (
            <Text class={`${props.isMobile ? PHONE_TEXT : MICRO} font-semibold`}>{props.actionSymbol}</Text>
          )}
        </TooltipPressable>
      </Tooltip>
      <View
        testID={id("toggle")}
        role="button"
        accessibilityLabel={`${props.title} ${count()}`}
        accessibilityState={{ expanded: !props.collapsed }}
        onPress={() => props.onToggleCollapsed()}
        class={cx(
          "min-w-0 flex-1 flex-row items-center rounded-[4px] text-start",
          FOCUS_FILL,
          nested() ? "gap-1.5 text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover" : "gap-2",
        )}
      >
        <Text
          testID={id("title")}
          role="header"
          accessibilityLevel={3}
          class={cx("min-w-0 shrink truncate", nested() ? `${MICRO} font-medium` : props.isMobile ? `${PHONE_TEXT} font-semibold text-foreground` : "text-[14px] leading-[20px] font-semibold text-foreground")}
        >
          {props.title}
        </Text>
        <Text
          testID={id("count")}
          class={cx("shrink-0 whitespace-nowrap", nested() ? `${MICRO} tabular-nums` : props.isMobile ? `${PHONE_TEXT} text-muted-foreground` : "text-[12.5px] leading-[18px] text-muted-foreground")}
        >
          {count()}
        </Text>
        <Image
          testID={id("chevron")}
          src={icons["arrow-down-s"]}
          accessibilityElementsHidden
          class={cx(
            "shrink-0 tint-current transition-transform",
            nested() ? "size-3" : "size-3.5 text-muted-foreground",
            props.collapsed && "-rotate-90 rtl:rotate-90",
          )}
        />
      </View>
    </View>
  );
}
