import { View } from "nsh";
import type { JSX } from "nsh";

import { ContextPanelHeaderSlotProvider, createContextPanelHeaderSlot } from "./context-panel-header-slot";

export function MobileWorkspacePanel(props: { children?: JSX.Element; testID?: string }) {
  const toolbar = createContextPanelHeaderSlot();
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  return (
    <View testID={props.testID} class="h-full min-h-0 flex-col">
      <View testID={id("header")} class="h-10 min-w-0 shrink-0 flex-row items-stretch">{toolbar().map((entry) => entry)}</View>
      <View testID={id("body")} class="min-h-0 flex-1">
        <ContextPanelHeaderSlotProvider value={toolbar}>{props.children}</ContextPanelHeaderSlotProvider>
      </View>
    </View>
  );
}
