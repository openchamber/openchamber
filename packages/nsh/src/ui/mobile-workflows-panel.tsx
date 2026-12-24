import type { JSX } from "nsh";

import { MobileWorkspacePanel } from "./mobile-workspace-panel";
import { WorkflowsPanel } from "./workflows-panel";

export type MobileWorkflowsPanelProps = {
  directory: string | null;
  onLeave: () => void;
  workflowPanelProps?: Omit<Parameters<typeof WorkflowsPanel>[0], "directory" | "onLeave">;
  renderPanel?: (panel: { directory: () => string | null; onLeave: () => void }) => JSX.Element;
  testID?: string;
};

export function MobileWorkflowsPanel(props: MobileWorkflowsPanelProps) {
  return (
    <MobileWorkspacePanel testID={props.testID}>
      {props.renderPanel
        ? props.renderPanel({ directory: () => props.directory, onLeave: () => props.onLeave() })
        : <WorkflowsPanel {...props.workflowPanelProps} directory={props.directory} />}
    </MobileWorkspacePanel>
  );
}
