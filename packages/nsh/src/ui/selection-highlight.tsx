import { View } from "nsh";

import type { TextSelectionRect } from "./text-selection-menu";

export function SelectionHighlight(props: { rects: readonly TextSelectionRect[] | null; testID?: string }) {
  return (
    <If when={props.rects?.length ? props.rects : null}>{(rects) => (
      <View testID={props.testID} class="pointer-events-none absolute inset-0 z-[5]">
        {rects().map((rect, index) => (
          <View
            testID={props.testID ? `${props.testID}-${index}` : undefined}
            class="absolute bg-interactive-selection/35"
            style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
          />
        ))}
      </View>
    )}</If>
  );
}
