import { Image, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./collapsible";
import { icons } from "./icons";

export type IntegrationCatalogStatusTone = "success" | "warning" | "neutral";

export type IntegrationCatalogCardProps = {
  settingsItem?: string;
  logo: JSX.Element;
  name: string;
  description: string;
  keepDescriptionWhenNarrow?: boolean;
  containerWidth?: number;
  badges?: JSX.Element;
  status: string;
  statusTone: IntegrationCatalogStatusTone;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: JSX.Element;
  accessibilityLabel?: string;
  testID?: string;
};

const DESCRIPTION_BREAKPOINT = 448;

const STATUS_TONE_CLASS = {
  success: "bg-status-success/15 text-status-success",
  warning: "bg-status-warning/15 text-status-warning",
  neutral: "bg-tile-inset text-muted-foreground",
} satisfies Record<IntegrationCatalogStatusTone, string>;

export function IntegrationCatalogCard(props: IntegrationCatalogCardProps) {
  const wide = signal(false);
  const showDescription = () => props.keepDescriptionWhenNarrow
    || (props.containerWidth === undefined ? wide() : props.containerWidth >= DESCRIPTION_BREAKPOINT);
  const part = (suffix: string) => props.testID ? `${props.testID}-${suffix}` : undefined;

  return (
    <Collapsible open={props.open} onOpenChange={props.onOpenChange} class="w-full min-w-0">
      <View
        testID={props.testID}
        nativeID={props.settingsItem}
        class="min-w-0 overflow-hidden rounded-xl bg-oc-tile"
        onLayout={({ bounds }) => wide.set(bounds.size.width >= DESCRIPTION_BREAKPOINT)}
      >
        <CollapsibleTrigger
          testID={part("trigger")}
          accessibilityLabel={props.accessibilityLabel ?? [props.name, showDescription() && props.description, props.status].filter(Boolean).join(" ")}
          class="min-w-0 gap-3 px-4 py-3 text-start focus-visible:ring-inset focus-visible:ring-interactive-focus-ring"
        >
          <View testID={part("logo")} class="size-10 shrink-0 items-center justify-center rounded-[10px] bg-tile-inset">
            {props.logo}
          </View>
          <View class="min-w-0 flex-1 flex-col gap-0.5">
            <Text testID={part("name")} class="truncate text-[14px] leading-[20px] font-semibold text-foreground">{props.name}</Text>
            <If when={showDescription()}>
              <Text testID={part("description")} class="truncate py-[3px] -my-[3px] text-[12px] leading-[16.5px] text-muted-foreground">
                {props.description}
              </Text>
            </If>
          </View>
          {props.badges}
          <View
            testID={part("status")}
            accessibilityLiveRegion="polite"
            class={`max-w-36 shrink-0 rounded-full px-2 py-0.5 ${STATUS_TONE_CLASS[props.statusTone]}`}
          >
            <Text class="min-w-0 truncate text-[10px] leading-[15px] font-medium">{props.status}</Text>
          </View>
          <Image
            testID={part("chevron")}
            src={icons["arrow-down-s"]}
            accessibilityElementsHidden
            class={`size-4 shrink-0 tint-current text-muted-foreground transition-transform duration-150 ease-out motion-reduce:transition-none ${props.open ? "rotate-180" : ""}`}
          />
        </CollapsibleTrigger>
        <CollapsibleContent testID={part("panel")} class="px-4 pb-4 pt-3">
          {props.children}
        </CollapsibleContent>
      </View>
    </Collapsible>
  );
}
