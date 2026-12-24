import { host, signal, View } from "nsh";
import { opencodeClient } from "@/lib/opencode/client";
import { useMcpStore } from "@/stores/useMcpStore";
import { useUIStore } from "@/stores/useUIStore";

import { Button } from "../../src/ui/button";
import { Toaster } from "../../src/ui/sonner";
import { WorkStatusMcpSection } from "../../src/ui/work-status-mcp-section";
import { WorkStatusSectionList } from "../../src/ui/work-status-section-list";
import { mcpSectionState, mcpServer } from "../../src/ui/work-status-mcp-section.states";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { probe } from "../probe";

export function WorkStatusMcpSectionFixture() {
  bridgeI18n();
  const state = mcpSectionState(String(host.params.state ?? ""));
  const directory = state.selectedDirectory ?? state.preparedChatDirectory ?? null;
  const servers = signal(state.servers);
  useUIStore.setState({ workStatusExpandedSections: { mcp: !state.collapsed } });
  const location = { directory: directory ?? "" };
  const sdk = opencodeClient.getSdkClient();
  opencodeClient.getScopedSdkClient = () => sdk;
  sdk.integration.list = async () => {
    if (state.oauth === "unavailable") throw new Error("offline");
    const browser = { id: "mcp_docs", type: "oauth" as const, label: state.oauth === "multiple" ? "Browser" : "docs" };
    const methods = state.oauth === "multiple" ? [browser, { id: "mcp_docs_device", type: "oauth" as const, label: "Device code" }] : [browser];
    return { location, data: [{ id: "mcp_docs", name: "docs", metadata: { source: "mcp" }, methods, connections: [] }] };
  };
  sdk.integration.oauth.connect = async ({ integrationID }) => {
    probe(`oauth:${integrationID}`)();
    return { location, data: { attemptID: "fixture-attempt", mode: "code", url: "", instructions: "", time: { created: 0, expires: 0 } } };
  };
  sdk.integration.oauth.complete = async () => undefined;
  sdk.integration.oauth.cancel = async () => undefined;
  if (host.params.source === "store" && directory) {
    useMcpStore.setState({
      getStatusForDirectory: (target) => target === directory ? state.servers : {},
      ensureFresh: async (options) => probe(`store-refresh:${options.directory}`)(),
      setEnabled: async (name, enabled, target) => probe(`store-toggle:${name}:${String(enabled)}:${target}`)(),
    });
    const messages = signal(0);
    return (
      <View class="self-start bg-background p-4 text-foreground" style={{ width: 400 }}>
        {host.params.list === "true" ? (
          <>
            <Button testID="new-data" label="New data" onPress={() => messages.set(messages() + 1)} />
            <WorkStatusSectionList
              testID="list"
              sessionId="session"
              directory={directory}
              repositoryEnabled={false}
              layout={{ sectionOrder: ["mcp"], hiddenSections: [], extensionSections: { ids: [], byId: new Map() }, allSectionsHidden: false }}
              sections={{ context: { mcpCount: messages() } }}
            />
          </>
        ) : <WorkStatusMcpSection testID="mcp-section" sessionId="session" directory={directory} />}
      </View>
    );
  }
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
