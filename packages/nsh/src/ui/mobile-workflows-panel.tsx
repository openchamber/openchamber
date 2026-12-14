import { View } from "nsh";

import { ContextPanelHeaderSlotProvider, createContextPanelHeaderSlot } from "./context-panel-header-slot";
import { WorkflowsPanel } from "./workflows-panel";

export type MobileWorkflowsPanelProps = {
  directory: string | null;
  onLeave: () => void;
  workflowPanelProps?: Omit<Parameters<typeof WorkflowsPanel>[0], "directory" | "onLeave">;
  testID?: string;
};

export function MobileWorkflowsPanel(props: MobileWorkflowsPanelProps) {
  const toolbar = createContextPanelHeaderSlot();
  return (
    <View testID={props.testID} class="h-full min-h-0 flex-col">
      <View testID={props.testID ? `${props.testID}-header` : undefined} class="h-10 min-w-0 shrink-0 flex-row items-stretch">
        {toolbar().map((entry) => entry)}
      </View>
      <View testID={props.testID ? `${props.testID}-body` : undefined} class="min-h-0 flex-1">
        <ContextPanelHeaderSlotProvider value={toolbar}>
          <WorkflowsPanel {...props.workflowPanelProps} directory={props.directory} />
        </ContextPanelHeaderSlotProvider>
      </View>
    </View>
  );
}
