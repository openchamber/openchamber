import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { translate, type I18nKey } from "../lib/i18n";
import { cx } from "./class-names";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { rowTooltip } from "./row-tooltip";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

type PanelView<Id extends string> = { id: Id; icon: IconName; labelKey: I18nKey };

export type PanelViewHeaderProps<Id extends string> = {
  tabs: readonly PanelView<Id>[];
  selected: Id;
  onSelect: (id: Id) => void;
  label: string;
  title?: string;
  children?: JSX.Element;
  testID?: string;
};

const TITLE_WIDTH = 544;
const LABELS_WIDTH = 260;

export function PanelViewHeader<Id extends string>(props: PanelViewHeaderProps<Id>) {
  const width = signal(Number.POSITIVE_INFINITY);
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  return (
    <View testID={props.testID} class="min-w-0 flex-1 flex-row items-center gap-1.5 overflow-hidden px-1"
      onLayout={({ bounds }) => width.set(bounds.size.width)}>
      <If when={width() >= TITLE_WIDTH ? props.title : undefined}>
        {(title) => (
          <Text testID={id("title")} tooltip={rowTooltip(title())} class="min-w-24 max-w-[40%] shrink truncate text-[12.5px] leading-[18px] font-medium text-foreground" style={{ writingDirection: "auto" }}>
            {title()}
          </Text>
        )}
      </If>
      <View role="navigation" accessibilityLabel={props.label} class="shrink-0 flex-row items-center gap-1">
        {props.tabs.map((entry) => (
          <Tooltip side="bottom" sideOffset={6} content={<Text>{translate(entry.labelKey)}</Text>}>
            <TooltipPressable
              testID={id(entry.id)}
              role="button"
              accessibilityLabel={translate(entry.labelKey)}
              accessibilityState={{ selected: entry.id === props.selected }}
              class={cx(
                "h-7 shrink-0 flex-row items-center gap-1.5 rounded-md px-2 transition-colors focus-visible:bg-interactive-hover max-[1025px]:pointer-coarse:h-9",
                entry.id === props.selected ? "bg-interactive-selection text-interactive-selection-foreground" : "text-muted-foreground hover:text-foreground",
              )}
              onPress={() => props.onSelect(entry.id)}
            >
              <Icon name={entry.icon} class="size-3.5 shrink-0" />
              <If when={width() >= LABELS_WIDTH}>
                <Text class="whitespace-nowrap text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[20px]">{translate(entry.labelKey)}</Text>
              </If>
            </TooltipPressable>
          </Tooltip>
        ))}
      </View>
      <View class="min-w-0 flex-1" accessibilityElementsHidden />
      {props.children}
    </View>
  );
}
