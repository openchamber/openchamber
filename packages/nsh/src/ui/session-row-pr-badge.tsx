import { Text, View } from "nsh";

import { cx } from "./class-names";
import { Icon } from "./icon";
import { createHintReach } from "./hint-reach";
import { useMarkOverRowPreview } from "./row-preview";
import { SIDEBAR_REF_TOOLTIP_CLOSE_DELAY_MS, SidebarRefLinks } from "./sidebar-ref-links";
import type { SidebarRefLink } from "./sidebar-ref-links";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

export type SessionRefLine = SidebarRefLink;

export type SessionRowPrBadgeProps = {
  primaryRef: SessionRefLine;
  refLines: readonly SessionRefLine[];
  moreRefCount: number;
  isOneLineTimelineRow: boolean;
  trackerDirectory: string | null;
  openTrackerItem?: (url: string, directory: string | null) => void;
  testID?: string;
};

const prTint = (color: string) => {
  switch (color) {
    case "var(--pr-draft)":
      return "text-pr-draft";
    case "var(--pr-open)":
      return "text-pr-open";
    case "var(--pr-blocked)":
      return "text-pr-blocked";
    case "var(--pr-merged)":
      return "text-pr-merged";
    case "var(--pr-closed)":
      return "text-pr-closed";
    default:
      return null;
  }
};

const tint = (color: string | null | undefined) => (color ? prTint(color) : null);

export function SessionRowPrBadge(props: SessionRowPrBadgeProps) {
  const label = () => props.refLines.map((line: SessionRefLine) => line.text).join(", ");
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const open = () => {
    const url = props.primaryRef.url;
    if (url) props.openTrackerItem?.(url, props.trackerDirectory);
  };
  const overPreview = useMarkOverRowPreview();
  const reach = createHintReach({ closeDelay: SIDEBAR_REF_TOOLTIP_CLOSE_DELAY_MS });
  return (
    <Tooltip
      reach={reach}
      side="top"
      sideOffset={6}
      class="max-w-xs"
      testID={part("tooltip")}
      content={<SidebarRefLinks items={props.refLines} directory={props.trackerDirectory} />}
    >
      <TooltipPressable
        {...overPreview}
        testID={props.testID}
        role="button"
        accessibilityLabel={label()}
        accessibilityState={{ disabled: !props.primaryRef.url }}
        disabled={!props.primaryRef.url}
        focusable={Boolean(props.primaryRef.url)}
        onPress={open}
        class="shrink-0 flex-row items-center gap-1 rounded text-[12px] leading-[17px] text-muted-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring disabled:no-underline"
      >
        <View class={cx("h-3 w-3", tint(props.primaryRef.color))}>
          <Icon name={props.primaryRef.icon} class="h-3 w-3" />
        </View>
        {props.isOneLineTimelineRow ? null : (
          <>
            <Text class="leading-none tabular-nums">{props.primaryRef.label}</Text>
            {props.moreRefCount > 0 ? (
              <TooltipPressable testID={part("more")} onPress={() => undefined}>
                <Text class="leading-none tabular-nums text-muted-foreground">{`+${props.moreRefCount}`}</Text>
              </TooltipPressable>
            ) : null}
          </>
        )}
      </TooltipPressable>
    </Tooltip>
  );
}
