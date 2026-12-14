import { Text, View } from "nsh";
import type { JSX } from "nsh";
import { cx } from "./class-names";
import { TooltipContent } from "./tooltip";

export type ArtifactMetaBarProps = {
  items: ReadonlyArray<string>;
  lead?: string;
  status?: string;
  hint?: string;
  actions?: JSX.Element | (() => JSX.Element);
  class?: string;
  testID?: string;
};

export function ArtifactMetaBar(props: ArtifactMetaBarProps) {
  return () => {
    const { items, lead, status, hint, actions, class: className } = props;
    const shown = items.filter((item) => item.length > 0);
    if (shown.length === 0 && !lead && !status && !actions) return null;
    return (
      <View
        testID={props.testID}
        class={cx("flex min-h-7 items-center gap-2 border-b border-edge-muted bg-surface-subtle px-3 py-1", className)}
      >
        <Text class="min-w-0 flex-1 truncate text-[12.5px] leading-[18px] text-muted-foreground">
          {lead ? <Text class="text-foreground">{lead}</Text> : null}{lead && shown.length > 0 ? ' · ' : ''}{shown.join(' · ')}
        </Text>
        {status ? <Text
                class="max-w-[60%] shrink-0 truncate text-[12.5px] leading-[18px] text-muted-foreground"
                tooltip={hint ? <TooltipContent><Text>{hint}</Text></TooltipContent> : undefined}
              >
                {status}
              </Text> : null}
        {actions ? <View class="flex shrink-0 items-center gap-1">{() => (typeof actions === "function" ? actions() : actions)}</View> : null}
      </View>
    );
  };
}
