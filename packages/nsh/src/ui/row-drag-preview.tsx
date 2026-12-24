import { View } from "nsh";
import type { JSX } from "nsh";

export type RowDragPreviewProps = {
  copy: JSX.Element;
  tinted?: boolean;
  testID?: string;
};

export function RowDragPreview(props: RowDragPreviewProps) {
  return (
    <View
      testID={props.testID}
      accessibilityElementsHidden
      focusable={false}
      class="pointer-events-none relative h-full cursor-grabbing overflow-hidden rounded-[7px] bg-oc-shell"
    >
      <View>{props.copy}</View>
      {props.tinted === false ? null : (
        <View
          testID={props.testID === undefined ? undefined : `${props.testID}-tint`}
          class="pointer-events-none absolute inset-0 rounded-[7px] bg-oc-tile"
        />
      )}
    </View>
  );
}
