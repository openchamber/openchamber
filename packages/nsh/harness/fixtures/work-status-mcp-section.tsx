import { host, signal, View } from "nsh";
import { useUIStore } from "@/stores/useUIStore";

import { Toaster } from "../../src/ui/sonner";
import { WorkStatusMcpSection } from "../../src/ui/work-status-mcp-section";
import { mcpSectionState, mcpServer } from "../../src/ui/work-status-mcp-section.states";
import { probe } from "../probe";

export function WorkStatusMcpSectionFixture() {
  const state = mcpSectionState(String(host.params.state ?? ""));
  const directory = state.selectedDirectory ?? state.preparedChatDirectory ?? null;
  const servers = signal(state.servers);
  useUIStore.setState({ workStatusExpandedSections: { mcp: !state.collapsed } });
  return (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground" style={{ width: state.width ?? 400, direction: state.direction ?? "ltr" }}>
      <WorkStatusMcpSection
        testID="mcp-section"
        sessionId={state.selectedDirectory ? "session" : null}
        directory={state.selectedDirectory ?? null}
        resolvedDirectory={directory}
        touch={state.touch}
        mcpStatus={directory ? { directory, servers: servers() } : null}
        ensureFresh={async (options) => probe(`refresh:${options.directory}:${options.maxAgeMs}:${String(options.silent)}`)()}
        setEnabled={async (name, enabled, target) => {
          probe(`toggle:${name}:${String(enabled)}:${target}`)();
          if (state.rejectToggle) throw new Error("Server refused to start");
          servers.set({ ...servers(), [name]: mcpServer(name, { status: enabled ? "connected" : "disabled" }) });
        }}
        connect={async (name, target) => {
          probe(`connect:${name}:${target}`)();
          servers.set({ ...servers(), [name]: mcpServer(name, { status: "connected" }) });
        }}
      />
      <Toaster />
    </View>
  );
}
