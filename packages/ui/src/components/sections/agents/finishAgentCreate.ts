import { useAgentsStore } from '@/stores/useAgentsStore';

type AgentsState = ReturnType<typeof useAgentsStore.getState>;

export const finishAgentCreate = (
  draft: AgentsState['agentDraft'],
  draftSelection: AgentsState['selectedAgentName'],
  agentName: string,
) => {
  const state = useAgentsStore.getState();
  if (state.agentDraft !== draft) return;
  state.setAgentDraft(null);
  if (state.selectedAgentName === draftSelection) state.setSelectedAgent(agentName);
};
