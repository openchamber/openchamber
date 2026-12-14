import { host, platform, signal, View } from "nsh";

import { McpGrid } from "../../src/ui/mcp-grid";
import { mcpGridCases, mcpGridColumns, mcpGridStates } from "../../src/ui/mcp-grid.states";
import type { McpGridState } from "../../src/ui/mcp-grid.states";
import { probe } from "../probe";

function FixtureGrid({ state }: { state: McpGridState }) {
  const servers = signal(state.servers);
  const statuses = signal(state.statuses);
  const { id, directory } = state;
  return (
    <McpGrid
      testID={id}
      settingsDirectory={directory}
      servers={servers()}
      mcpStatus={statuses()}
      configsLoaded={state.configsLoaded}
      initialQuery={state.query}
      projectSelector={state.pickedProject ? {
        projectChoices: [{ id: "workspace", path: directory, label: "Workspace" }],
        target: { machine: null, directory, directories: [directory] },
        onSelectTarget: (_area, _machine, next) => probe(`${id}:project:${next}`)(),
      } : undefined}
      isBlocked={(resource) => state.blocked?.some((name) => resource === `mcp:${name}`) ?? false}
      loadMcpConfigs={async (options) => {
        probe(`${id}:load:${options?.directory}`)();
        return !state.configFailed;
      }}
      setMcpDraft={(draft) => {
        probe(`${id}:draft:${JSON.stringify(draft)}`)();
      }}
      setSelectedMcp={(name) => probe(`${id}:select:${name}`)()}
      refreshStatus={async (options) => probe(`${id}:refresh:${options?.directory}:${options?.silent}`)()}
      getErrorForDirectory={(owner) => owner === directory ? state.refreshError ?? null : null}
      deleteMcp={async (name, owner) => {
        probe(`${id}:delete:${name}:${owner}`)();
        if (state.deleteOutcome === "pending") return new Promise<never>(() => {});
        if (state.deleteOutcome === "failed") return { ok: false };
        servers.set(servers().filter((server) => server.name !== name));
        statuses.set(Object.fromEntries(Object.entries(statuses()).filter(([key]) => key !== name)));
        return { ok: true, reloadFailed: state.deleteOutcome === "reload-failed" };
      }}
    />
  );
}

export function McpGridFixture() {
  const selected = mcpGridStates.find(({ id }) => id === host.params.case);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start flex-row items-start bg-background text-foreground">
      {mcpGridColumns(mcpGridCases(selected?.id)).map((column) => (
        <View class="items-start">
          {column.map((state) => (
            <View testID={`${state.id}-frame`} style={{ width: state.width, height: selected ? Math.max(state.height, 580) : state.height, direction: state.direction }}>
              <FixtureGrid state={state} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
