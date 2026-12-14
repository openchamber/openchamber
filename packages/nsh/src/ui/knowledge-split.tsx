import { Text, View } from "nsh";
import type { JSX } from "nsh";
import { ScrollableOverlay } from "./scrollable-overlay";

export type KnowledgeSplitProps = {
  list: JSX.Element;
  detail: JSX.Element | null;
  emptyLabel: string;
  testID?: string;
};

const LIST_WIDTH_PX = 380;

export function KnowledgeSplit(props: KnowledgeSplitProps) {
  return (
    <View testID={props.testID} class="h-full min-h-0 flex-row">
      <ScrollableOverlay
        frameTestID={props.testID && `${props.testID}-list`}
        testID={props.testID && `${props.testID}-scroll`}
        outerClass={`h-full min-w-[${LIST_WIDTH_PX}px] max-w-[${LIST_WIDTH_PX}px] shrink-0 border-e border-oc-edge`}
        contentClass="p-3"
        disableHorizontal
      >
        {props.list}
      </ScrollableOverlay>
      <View testID={props.testID && `${props.testID}-detail`} class="h-full min-w-0 flex-1 overflow-hidden p-3">
        {props.detail ?? (
          <View testID={props.testID && `${props.testID}-hint`} class="h-full items-center justify-center px-6">
            <Text class="max-w-full text-center text-[12.5px] leading-[18px] text-muted-foreground antialiased">
              {props.emptyLabel}
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}
