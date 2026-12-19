import { computed, untracked, type Accessor } from "nsh";

import { btwModelAvailability, resolveBtwSelection } from "@/stores/useBtwStore";
import { useConfigStore } from "@/stores/useConfigStore";
import { selectAutoReady, useRoutingStore } from "@/stores/useRoutingStore";
import { useSelectionStore } from "@/sync/selection-store";

import { select } from "../../state/bind";
import type { BtwPicks } from "../btw/btw-actions";

const splitPick = (model: { providerId: string; modelId: string } | null) => (model ? `${model.providerId}/${model.modelId}` : null);

// React's effectiveBtwSelection (useComposerSelection): the btw composer's own pick, else Plan (or
// the first primary agent) with the composer's model and effort.
export function createBtwSelection(composerId: Accessor<string | null>) {
  const configAgents = select(useConfigStore, (state) => state.agents);
  const configProviders = select(useConfigStore, (state) => state.providers);
  const currentProviderId = select(useConfigStore, (state) => state.currentProviderId);
  const currentModelId = select(useConfigStore, (state) => state.currentModelId);
  const currentVariant = select(useConfigStore, (state) => state.currentVariant);
  const currentVariantSelection = select(useConfigStore, (state) => state.currentVariantSelection);
  const autoReady = select(useRoutingStore, selectAutoReady);
  const savedModels = select(useSelectionStore, (state) => state.sessionModelSelections);
  const savedAgents = select(useSelectionStore, (state) => state.sessionAgentSelections);
  const savedVariants = select(useSelectionStore, (state) => state.agentModelVariantSelections);
  return computed(() => {
    const id = composerId();
    const savedModel = id ? savedModels().get(id) ?? null : null;
    const savedAgent = id ? savedAgents().get(id) ?? null : null;
    // Tracked, as React's useSelectionStore selector re-renders on it; resolveBtwSelection uses it
    // only beside a saved model, as React's does.
    savedVariants();
    const savedVariant = id && savedAgent && savedModel
      ? untracked(() => useSelectionStore.getState().getAgentModelVariantForSession(id, savedAgent, savedModel.providerId, savedModel.modelId))
      : undefined;
    const providerId = currentProviderId();
    const modelId = currentModelId();
    const variantSelection = currentVariantSelection();
    return resolveBtwSelection({
      agents: configAgents(),
      savedAgent,
      savedModel,
      savedVariant,
      composerModel: providerId && modelId ? { providerId, modelId } : null,
      composerVariant: variantSelection.override === null ? null : variantSelection.override ?? currentVariant(),
      isModelAvailable: btwModelAvailability(configProviders(), autoReady()),
    });
  });
}

export const picksOfBtw = (selection: ReturnType<typeof resolveBtwSelection>): BtwPicks => (
  { agent: selection.agent ?? null, model: splitPick(selection.model), variant: selection.variant ?? null }
);
