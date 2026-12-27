export const AGENT_CONTEXT_TOKENS = 160_000;

const inputWindow = ({ input, context }) => (input && context ? Math.min(input, context) : input || context || 0);

const runsForAgent = ({ kind, poolId, lead } = {}) => kind === 'operator-child' || kind === 'workflow-agent' || Boolean(poolId) || Boolean(lead);

export const agentCompaction = (settings, { session, model }) => {
  if (settings.buffer !== undefined || !runsForAgent(session?.metadata?.openchamber)) return settings;
  const window = inputWindow(model.limit);
  return window > AGENT_CONTEXT_TOKENS ? { ...settings, buffer: window - AGENT_CONTEXT_TOKENS } : settings;
};
