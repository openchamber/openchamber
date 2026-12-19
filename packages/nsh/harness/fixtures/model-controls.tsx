import { View } from "nsh";

import { createEmptyDirectoryScopedConfig } from "@/stores/config/directorySnapshots";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { ModelControls } from "../../src/ui/model-controls";
import { MODEL_CONTROLS_FRAME, modelControlsSeed, modelControlsStates } from "../../src/ui/model-controls.states";
import { probe } from "../probe";
import { fixtureCatalog } from "../model-catalog";

const UNLOADED = { isReady: false, isLoaded: false, isUnavailable: false };

export function ModelControlsFixture() {
  useConfigStore.setState(JSON.parse(JSON.stringify({ ...modelControlsSeed, providers: fixtureCatalog(modelControlsSeed.providers) })));
  const active = useConfigStore.getState();
  useConfigStore.setState({
    directoryScoped: {
      ...active.directoryScoped,
      [active.activeDirectoryKey]: { ...createEmptyDirectoryScopedConfig(active.providers, active.agents), providersLoaded: true, agentsLoaded: true },
    },
  });
  useUIStore.setState({ favoriteAgents: ["plan"], isMobile: false, isModelSelectorOpen: false });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased" style={{ minHeight: MODEL_CONTROLS_FRAME.height }}>
      {modelControlsStates.map(({ id, width, direction, props, columnDirectory, modelMissing, agentMissing }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <ModelControls
            testID={id}
            {...props}
            catalogDirectory={columnDirectory}
            modelsReadiness={columnDirectory ? UNLOADED : undefined}
            agentsReadiness={columnDirectory ? UNLOADED : undefined}
            modelUnavailable={modelMissing ? "missing" : null}
            agentUnavailable={agentMissing === true}
            onSelectAgent={(name) => probe(`${id}:agent:${name}`)()}
            onSelectVariant={(variant) => probe(`${id}:variant:${variant ?? "default"}`)()}
            onSelectModel={(providerId, modelId) => probe(`${id}:model:${providerId}/${modelId}`)()}
          />
        </View>
      ))}
    </View>
  );
}
