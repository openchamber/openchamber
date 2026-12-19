export const catalogFor = (scope: string, efforts = [`${scope}-effort`]) => {
  const provider = `${scope}-provider`;
  const model = `${scope}-model`;
  const agent = `${scope}-agent`;
  return {
    providersLoaded: true,
    agentsLoaded: true,
    currentProviderId: provider,
    currentModelId: model,
    currentAgentName: agent,
    currentVariantSelection: { override: efforts[0], inherited: undefined },
    agents: [{
      id: agent, name: agent, displayName: agent, mode: "primary" as const, hidden: false,
      request: { settings: {}, headers: {}, body: {} }, permissions: [],
    }],
    providers: [{
      id: provider, name: provider, activation: "enabled" as const, package: provider,
      models: [{
        id: model, modelID: model, providerID: provider, name: model,
        capabilities: { tools: true, input: ["text" as const, "image" as const], output: ["text" as const] },
        variants: efforts.map((id) => ({ id })), time: { released: 0 },
        cost: [{ input: 0, output: 0, cache: { read: 0, write: 0 } }],
        status: "active" as const, enabled: true, limit: { context: 0, output: 0 },
      }],
    }],
  };
};
