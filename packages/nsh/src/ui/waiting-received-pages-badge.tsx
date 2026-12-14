import { Text, View } from "nsh";
import { cx } from "./class-names";

export type WaitingReceivedPagesBadgeProps = {
  count: number;
  class?: string;
  testID?: string;
};

export function WaitingReceivedPagesBadge(props: WaitingReceivedPagesBadgeProps) {
  return () => {
    const { count, class: className } = props;
    return (
      <View
        testID={props.testID}
        accessibilityElementsHidden
        class={cx("absolute flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-status-warning px-0.5 text-[0.5625rem] font-medium leading-none text-status-warning-foreground tabular-nums", className)}
      >
        <Text>{count > 99 ? '99+' : count}</Text>
      </View>
    );
  };
}
