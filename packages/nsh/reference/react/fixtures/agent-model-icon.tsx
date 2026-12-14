import { useLayoutEffect } from "react";

import { AgentModelIcon } from "@/components/chat/message/body/AgentModelIcon";
import type { Agent } from "@/lib/opencode/model";
import { useConfigStore } from "@/stores/useConfigStore";

import { agentModelIconStates, localizedAgent } from "../../../src/ui/agent-model-icon.states";
import { LogoProviders } from "./openchamber-logo";
import { Tag } from "./tag";

const planAgent: Agent = {
  id: "plan",
  name: "plan",
  displayName: "plan",
  mode: "primary",
  hidden: false,
  request: { settings: {}, headers: {}, body: {} },
  permissions: [],
};
const configuredAgent: Agent = {
  ...planAgent,
  id: localizedAgent.agentName,
  name: localizedAgent.agentName,
  displayName: localizedAgent.agentName,
  mode: "subagent",
  color: localizedAgent.agentColor,
};

export function AgentModelIconFixture() {
  useLayoutEffect(() => {
    const { agents } = useConfigStore.getState();
    useConfigStore.setState({ agents: [planAgent, configuredAgent] });
    return () => useConfigStore.setState({ agents });
  }, []);

  return (
    <LogoProviders>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {agentModelIconStates.map(({ id, width, direction, props: { agentName } }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ display: "flex", width }}>
            <Tag id={id}>
              <AgentModelIcon agentName={agentName} />
            </Tag>
          </div>
        ))}
      </div>
    </LogoProviders>
  );
}
