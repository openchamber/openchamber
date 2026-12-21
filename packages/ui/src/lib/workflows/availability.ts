type WorkflowFlags = { agentWorkflowFeatureAvailable: boolean; agentWorkflowToolEnabled: boolean };

export const selectWorkflowsShown = (state: WorkflowFlags): boolean => (
  state.agentWorkflowFeatureAvailable && state.agentWorkflowToolEnabled
);

export const selectWorkflowsSurfaceAvailable = (state: Pick<WorkflowFlags, 'agentWorkflowFeatureAvailable'>): boolean => state.agentWorkflowFeatureAvailable;
