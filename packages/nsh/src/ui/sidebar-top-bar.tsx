import { effect, signal, untracked, View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import type { Ref } from "../state/hooks/fiber";

export type SidebarTopBarProps = {
  actionsSlotRef: Ref<ViewRef>;
  children?: JSX.Element;
  rootFontSize?: number;
  headerHeight?: number;
  titlebarStartInset?: number;
  titlebarControlsWidth?: number;
  dragEnabled?: boolean;
  testID?: string;
};

export function SidebarTopBar(props: SidebarTopBarProps) {
  const actionsSlot = signal<ViewRef | null>(null);
  effect(() => {
    const node = actionsSlot();
    const ref = props.actionsSlotRef;
    if (!node || !ref) return;
    if ("current" in ref) {
      ref.current = node;
      return () => { ref.current = null; };
    }
    const detach = untracked(() => ref(node));
    return detach ?? (() => { ref(null); });
  });

  const dragEnabled = () => props.dragEnabled ?? true;
  const rem = () => props.rootFontSize ?? 16;
  const controlsInset = () => {
    const width = props.titlebarControlsWidth;
    return (width === undefined ? 5.5 * rem() : Math.round(width)) + 0.5 * rem();
  };
  const id = (part: string) => props.testID === undefined ? undefined : `${props.testID}-${part}`;
  return (
    <View testID={props.testID} class="flex-row shrink-0" style={{ height: props.headerHeight ?? 56 }}>
      <View
        testID={id("start-inset")}
        accessibilityElementsHidden
        desktop={{ windowDrag: dragEnabled() }}
        class="shrink-0"
        style={{ width: props.titlebarStartInset ?? 0.75 * rem() }}
      />
      <View
        testID={id("controls-inset")}
        accessibilityElementsHidden
        desktop={{ windowDrag: false }}
        class="shrink-0"
        style={{ width: controlsInset() }}
      />
      <View testID={id("trailing")} desktop={{ windowDrag: dragEnabled() }} class="flex-row min-w-0 flex-1 items-center justify-end">
        <View
          testID={id("actions")}
          ref={(node) => { actionsSlot.set(node); }}
          desktop={{ windowDrag: false }}
          class="flex-row items-center"
        >
          {props.children}
        </View>
      </View>
    </View>
  );
}
