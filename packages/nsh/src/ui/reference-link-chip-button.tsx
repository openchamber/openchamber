import { Text, View } from "nsh";

import type { TrackerItemEvent } from "@/components/sourceBoard/openTrackerItem";
import type { ReferenceLinkChip } from "@/lib/messages/referenceLinkChip";

import { openUrl } from "../host/open-url";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { icons } from "./icons";
import { trackerItemEvent } from "./tracker-item-event";

export type ReferenceLinkChipButtonProps = {
  chip: ReferenceLinkChip;
  url: string;
  effectiveDirectory?: string;
  openTrackerItem?: (url: string, directory: string | undefined, event: TrackerItemEvent) => void;
  linkColor?: boolean;
  fontSize?: number;
  testID?: string;
};

function isRegisteredIcon(name: string): name is keyof typeof icons {
  return Object.hasOwn(icons, name);
}

export function ReferenceLinkChipButton(props: ReferenceLinkChipButtonProps) {
  const label = () => props.chip.label;
  const title = () => props.chip.title;
  const em = (count: number) => (props.fontSize === undefined ? undefined : props.fontSize * 0.875 * count);
  const tooltip = () => title() ? (
    <View class="rounded-md border border-oc-edge bg-popover px-2 py-1 text-[12px] leading-[17px] text-popover-foreground">
      <Text>{title()}</Text>
    </View>
  ) : undefined;

  return (
    <View
      testID={props.testID}
      role="button"
      accessible
      accessibilityLabel={label().trim() || title()}
      accessibilityDescription={label().trim() ? title() || undefined : undefined}
      style={{ direction: "ltr", verticalAlign: "middle", height: em(1.3), marginVertical: em(-0.2) }}
      class={`mx-px -my-[0.153125rem] h-[0.9953125rem] min-h-0 min-w-0 max-w-full shrink flex-row items-center gap-1 whitespace-nowrap rounded-[7px] border border-oc-edge bg-background/50 px-1.5 text-[12.25px] leading-none ${props.linkColor ? "text-primary" : "text-foreground"} cursor-pointer transition-colors hover:border-foreground/40 ${FOCUS_FILL}`}
      tooltip={tooltip()}
      onPress={(event) => {
        if (props.openTrackerItem) {
          props.openTrackerItem(props.url, props.effectiveDirectory, trackerItemEvent(event));
        } else {
          const target = URL.parse(props.url.trim());
          if (target?.protocol === "https:" || target?.protocol === "http:") void openUrl(target.href);
        }
      }}
    >
      {(() => {
        const name = props.chip.icon;
        return isRegisteredIcon(name) ? <Icon name={name} class={props.fontSize === undefined ? "size-[0.8421875rem]" : `size-[${em(1.1)}px]`} /> : null;
      })()}
      <Text class="min-w-0 shrink truncate leading-[18px]" style={{ writingDirection: "ltr", fontSize: em(1), lineHeight: em(1.5) }}>
        {label()}
      </Text>
    </View>
  );
}
