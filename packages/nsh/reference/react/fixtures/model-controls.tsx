import { useLayoutEffect, useState } from "react";

import { ChatColumnSessionContext } from "@/components/chat/chatColumnSession";
import { ModelControls } from "@/components/chat/ModelControls";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIProvider } from "@/contexts/RuntimeAPIProvider";
import { opencodeClient } from "@/lib/opencode/client";
import { createEmptyDirectoryScopedConfig } from "@/stores/config/directorySnapshots";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api";
import { MODEL_CONTROLS_FRAME, modelControlsSeed, modelControlsStates } from "../../../src/ui/model-controls.states";
import { LogoProviders } from "./openchamber-logo";

function tagParts() {
  for (const { id } of modelControlsStates) {
    const root = document.querySelector(`[data-testid="${id}"]`);
    if (!root) continue;
    root.querySelector(".model-controls__model-trigger")?.setAttribute("data-testid", `${id}-model-trigger`);
    root.querySelector(".model-controls__model-label")?.setAttribute("data-testid", `${id}-model-label`);
    root.querySelector(".model-controls__variant-trigger")?.setAttribute("data-testid", `${id}-variant-trigger`);
    root.querySelector(".model-controls__variant-label")?.setAttribute("data-testid", `${id}-variant-label`);
    const agentLabel = root.querySelector(".model-controls__agent-label");
    agentLabel?.setAttribute("data-testid", `${id}-agent-label`);
    agentLabel?.parentElement?.setAttribute("data-testid", `${id}-agent-trigger`);
  }
}

function Tagging() {
  useLayoutEffect(() => {
    const observer = new MutationObserver(tagParts);
    tagParts();
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return null;
}

function seed() {
  useConfigStore.setState(JSON.parse(JSON.stringify(modelControlsSeed)));
  const active = useConfigStore.getState();
  useConfigStore.setState({
    directoryScoped: {
      ...active.directoryScoped,
      [active.activeDirectoryKey]: { ...createEmptyDirectoryScopedConfig(active.providers, active.agents), providersLoaded: true, agentsLoaded: true },
    },
  });
  useUIStore.setState({ favoriteAgents: ["plan"], isMobile: false, isModelSelectorOpen: false });
  return createWebAPIs();
}

export function ModelControlsFixture() {
  const [apis] = useState(seed);
  return (
    <LogoProviders>
      <SyncProvider sdk={opencodeClient.getSdkClient()} directory="">
        <RuntimeAPIProvider apis={apis}>
          <TooltipProvider>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16, minHeight: MODEL_CONTROLS_FRAME.height }}>
              {modelControlsStates.map(({ id, width, direction, props, columnDirectory }) => (
                <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
                  <div data-testid={id} style={{ display: "contents" }}>
                    {columnDirectory ? (
                      <ChatColumnSessionContext.Provider value={{ sessionId: props.sessionId ?? null, directory: columnDirectory }}>
                        <ModelControls {...props} />
                      </ChatColumnSessionContext.Provider>
                    ) : (
                      <ModelControls {...props} />
                    )}
                  </div>
                </div>
              ))}
              <Tagging />
            </div>
          </TooltipProvider>
        </RuntimeAPIProvider>
      </SyncProvider>
    </LogoProviders>
  );
}
