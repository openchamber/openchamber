import { View } from "nsh";
import type { GestureResponderEvent } from "nsh";

type PointerHandler = (event: GestureResponderEvent) => void;

export type IpadSidebarResizeHandleProps = {
  side: "left" | "right";
  isResizing: boolean;
  ariaLabel: string;
  handleProps: {
    onPointerDown?: PointerHandler;
    onPointerMove?: PointerHandler;
    onPointerUp?: PointerHandler;
    onPointerCancel?: PointerHandler;
  };
  testID?: string;
};

export function IpadSidebarResizeHandle(props: IpadSidebarResizeHandleProps) {
  const edge = () => props.side === "left" ? "inset-e-0" : "inset-s-0";
  let pointer: number | undefined;

  return (
    <View
      testID={props.testID}
      role="adjustable"
      accessibilityLabel={props.ariaLabel}
      focusable={false}
      class={`absolute inset-y-0 z-50 w-6 cursor-col-resize ${edge()}`}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(event) => {
        pointer = event.identifier;
        props.handleProps.onPointerDown?.(event);
        return true;
      }}
      onResponderTerminationRequest={() => false}
      onResponderMove={(event) => {
        if (event.identifier === pointer) props.handleProps.onPointerMove?.(event);
      }}
      onResponderEnd={(event) => {
        if (event.identifier !== pointer) return;
        pointer = undefined;
        props.handleProps.onPointerUp?.(event);
      }}
      onResponderTerminate={(event) => {
        if (pointer === undefined) return;
        pointer = undefined;
        props.handleProps.onPointerCancel?.(event);
      }}
    >
      <View
        testID={props.testID ? `${props.testID}-indicator` : undefined}
        style={{ pointerEvents: "none" }}
        class={`absolute inset-y-0 w-[3px] transition-colors duration-150 ${edge()} ${props.isResizing ? "bg-interactive-border" : ""}`}
      />
    </View>
  );
}
