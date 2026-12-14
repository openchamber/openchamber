import { View } from "nsh";

import type { McpServerStatus } from "@/lib/opencode/model";
import type { AgentWithExtras } from "@/stores/useAgentsStore";
import { parseRules, type PermissionModel } from "@/components/sections/agents/agentPermissionModel";
import { AgentPermissionsEditor } from "../../src/ui/agent-permissions-editor";
import type { AgentPermissionsEnvelope, PermissionsSaveHandle } from "../../src/ui/agent-permissions-editor";
import { agentPermissionsEditorStates } from "../../src/ui/agent-permissions-editor.states";
import type { AgentPermissionsEditorScenario } from "../../src/ui/agent-permissions-editor.states";
import { probe } from "../probe";

const fixtureAgent = (name: string): AgentWithExtras => {
  // SAFETY: the editor reads only the agent's name; the other fields of an
  // OpenCode agent do not change what it draws.
  const agent = { name } as AgentWithExtras;
  return agent;
};

const fetcherFor = (scenario: AgentPermissionsEditorScenario) => (): Promise<AgentPermissionsEnvelope | null> => {
  const envelope = scenario.envelope;
  if (envelope === "pending") return new Promise(() => undefined);
  return Promise.resolve(envelope);
};

const statusMap = (statuses: McpServerStatus[]): Partial<Record<string, McpServerStatus>> =>
  Object.fromEntries(statuses.map((status) => [status.name, status]));

export function AgentPermissionsEditorFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {agentPermissionsEditorStates.map(({ id, width, direction, scenario }) => {
        const requested = probe(`${id}:requestSave`);
        const registered = probe(`${id}:registerSave`);
        let handle: PermissionsSaveHandle | null = null;
        const requestSave = () => {
          requested();
          void handle?.save().then((result) => probe(`${id}:saved:${result.ok}:${result.ok ? result.changed : ""}`)());
        };
        return (
          <View testID={`${id}-frame`} style={{ width, direction }}>
            <AgentPermissionsEditor
              testID={id}
              agent={fixtureAgent(scenario.agentName)}
              settingsDirectory={scenario.directory}
              fetchAgentPermissions={fetcherFor(scenario)}
              updateAgent={(_name, config) => {
                probe(`${id}:updateAgent:${JSON.stringify(config.permissions)}`)();
                return Promise.resolve({ ok: true });
              }}
              loadMcpConfigs={() => Promise.resolve(true)}
              mcpServers={scenario.mcpServers.map((name) => ({ name }))}
              mcpStatus={statusMap(scenario.mcpStatus)}
              registerSave={(next, mounted) => {
                if (mounted) registered();
                handle = mounted ? next : null;
              }}
              takeKeptChange={(): PermissionModel | null => (scenario.kept ? parseRules(scenario.kept) : null)}
              requestSave={requestSave}
            />
          </View>
        );
      })}
    </View>
  );
}
