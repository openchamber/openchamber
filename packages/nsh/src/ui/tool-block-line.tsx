import { context, View } from "nsh";
import type { JSX, ViewProps } from "nsh";

export const BlockLineToggleContext = context<(() => void) | null>(null);

export type BlockLineProps = {
  onToggle?: () => void;
  topOffset?: number;
  bottomOffset?: number;
  stripTestID?: string;
  strokeTestID?: string;
};

export function BlockLine(props: BlockLineProps) {
  const toggleDisclosure = BlockLineToggleContext();
  return (
    <View
      testID={props.stripTestID}
      accessibilityElementsHidden
      focusable={false}
      class="absolute cursor-pointer"
      style={{ start: -6, top: props.topOffset ?? 0, bottom: props.bottomOffset ?? 0, width: 12 }}
      onPress={() => (props.onToggle ?? toggleDisclosure)?.()}
    >
      <View
        testID={props.strokeTestID}
        class="pointer-events-none absolute inset-y-0 w-px bg-tools-border"
        style={{ start: 6 }}
      />
    </View>
  );
}

export type BlockBodyProps = {
  onToggle: () => void;
  style?: ViewProps["style"];
  children: JSX.Element;
  testID?: string;
  stripTestID?: string;
  strokeTestID?: string;
};

export function BlockBody(props: BlockBodyProps) {
  return (
    <View testID={props.testID} class="relative ms-2 ps-3 pt-1 pb-2" style={props.style}>
      <BlockLine onToggle={props.onToggle} stripTestID={props.stripTestID} strokeTestID={props.strokeTestID} />
      {props.children}
    </View>
  );
}
