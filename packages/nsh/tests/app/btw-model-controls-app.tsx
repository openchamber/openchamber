import "../../src/host/install";

import { mount, Text, View } from "nsh";

import { toDirectoryKey } from "@/stores/config/directories";
import { createEmptyDirectoryScopedConfig } from "@/stores/config/directorySnapshots";
import { resolveBtwSelection, type BtwSelection } from "@/stores/useBtwStore";
import { useConfigStore } from "@/stores/useConfigStore";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSelectionStore } from "@/sync/selection-store";

import { select } from "../../src/state/bind";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { Button } from "../../src/ui/button";
import { ModelControls } from "../../src/ui/model-controls";
import { modelControlsSeed } from "../../src/ui/model-controls.states";
import { fixtureCatalog } from "../../harness/model-catalog";

bridgeI18n();
const PROJECT = "/work/app";
const catalog = { ...modelControlsSeed, providers: fixtureCatalog(modelControlsSeed.providers) };
useConfigStore.setState(JSON.parse(JSON.stringify({
  ...catalog,
  activeDirectoryKey: toDirectoryKey(PROJECT),
  directoryScoped: { [toDirectoryKey(PROJECT)]: { ...createEmptyDirectoryScopedConfig(), ...catalog } },
})));
useDirectoryStore.setState({ currentDirectory: PROJECT, hasPersistedDirectory: true });
useUIStore.setState({ favoriteAgents: ["plan"], isMobile: false, isModelSelectorOpen: false });

const FORK = "ses_fork";
const agents = select(useSelectionStore, (state) => state.sessionAgentSelections);
const models = select(useSelectionStore, (state) => state.sessionModelSelections);
const configAgent = select(useConfigStore, (state) => state.currentAgentName);
const configModel = select(useConfigStore, (state) => state.currentModelId);
const variants = select(useSelectionStore, (state) => state.agentModelVariantSelections);
// The btw composer's selection, resolved as ComposerHost resolves it: the fork's own picks (its
// effort read under its agent and model, tracked through the variant map), else Plan with the
// composer's model and effort.
const selection = (): BtwSelection => {
  variants();
  const savedAgent = agents().get(FORK) ?? null;
  const savedModel = models().get(FORK) ?? null;
  const savedVariant = savedAgent && savedModel
    ? useSelectionStore.getState().getAgentModelVariantForSession(FORK, savedAgent, savedModel.providerId, savedModel.modelId)
    : undefined;
  return resolveBtwSelection({
    agents: useConfigStore.getState().agents,
    savedAgent,
    savedModel,
    savedVariant,
    composerModel: { providerId: "openai", modelId: "gpt-5.5" },
    composerVariant: "high",
  });
};

mount(() => (
  <View class="flex-1 items-start gap-3 bg-background p-4">
    <View style={{ width: 560 }}>
      <ModelControls testID="btw" sessionId={FORK} selection={selection()} rememberVariantPicks={false} />
    </View>
    <Text testID="fork">{`fork ${agents().get(FORK) ?? "-"} ${models().get(FORK)?.modelId ?? "-"}`}</Text>
    <Button
      testID="pin-model"
      label="The fork has an agent and model of its own"
      onPress={() => {
        useSelectionStore.getState().saveSessionAgentSelection(FORK, "plan");
        useSelectionStore.getState().saveSessionModelSelection(FORK, "openai", "gpt-5.5");
      }}
    />
    <Text testID="effort">{`effort ${selection().variant ?? "-"}`}</Text>
    <Text testID="config">{`config ${configAgent() ?? "-"} ${configModel() ?? "-"}`}</Text>
  </View>
));
